// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

interface IReceiptBalance {
    function balanceOf(address wallet) external view returns (uint256);
}

interface ICutoffReference {
    function emptyPeriod(bytes32 series, uint64 period) external view returns (bool);
    function fundingPeriod(bytes32 series, bytes32 distributionKey) external view returns (uint64);
    function distributions(bytes32 series, uint64 period) external view returns (bytes32 key, uint64 releasedAt, uint256 expectedGross);
    function cutoffs(bytes32 series, uint64 index) external view returns (uint64 blockNumber, bytes32 blockHash, bytes32 proposalId);
}

/// @notice Non-transferable want yield ledger. Wallet IDs never get reassigned.
contract WantOwedLedger {
    error Unauthorized();
    error Invalid();
    error Unbacked();
    error TooEarly();
    error InvalidHistory();
    error MissingCutoff();
    error PendingNotReady();
    error MissingDistribution();
    event Registered(address indexed wallet, uint256 indexed id);
    event Promoted(address indexed wallet, uint256 indexed oldId, uint256 indexed newId);
    event Credited(uint256 indexed distribution, uint256 want);
    event ApprovalCancelled(uint256 indexed distribution, bytes32 allocationHash);
    event UpdateQueued(uint256 indexed distribution, bytes32 allocationHash, uint256 want, uint256 fee, uint64 releaseIndex);

    uint256 public constant PERIOD = 14 days;
    uint256 public constant SUBMISSION_DELAY = 1 hours;
    uint256 public constant EDGE_BUFFER = 10 minutes;
    uint256 public constant MIN_HISTORY = 14 days + 30 minutes;

    uint256 public immutable firstQualifier;
    ICutoffReference public immutable cutoffReference;
    bytes32 public immutable cutoffSeries;

    struct Anchor {
        uint64 blockNumber;
        bytes32 blockHash;
        bytes32 proposalId;
    }

    uint256 private constant OVERFLOW = 10000;
    uint256 private constant END_OVERFLOW = 11111;
    uint256 private constant EXCEPTIONAL = END_OVERFLOW + 1;
    address public immutable admin;
    uint256 public immutable unit;
    uint256 private immutable standardBits;
    uint256 private immutable largeBits;
    uint256 private immutable standardCount;
    uint256 private immutable largeCount;
    uint256 private immutable standardMax;
    uint256 private immutable largeMax;

    address public staking;
    uint256 public nextStandard = 1;
    uint256 public nextLarge = OVERFLOW;
    uint256 public lastDistribution;
    uint256 public totalOwed;
    uint256 public lastApproved;
    uint256 public queuedTotal;
    struct PendingUpdate {
        bytes32 allocationHash;
        uint256 gross;
        uint256 fee;
        address feeReceiver;
        uint256 approvalBounty;
        address approvalCaller;
        uint64 releaseIndex;
        uint64 approvalBlock;
    }
    mapping(uint256 => PendingUpdate) public pending;
    mapping(address => uint256) public idOf;
    mapping(uint256 => uint256) private standard;
    mapping(uint256 => uint256) private large;
    mapping(address => uint256) private exceptional;

    constructor(uint256 precisionRaw, uint8 smallBits, uint8 bigBits, uint64 firstQualifier_, ICutoffReference reference_, bytes32 series_) {
        if (firstQualifier_ < EDGE_BUFFER || address(reference_).code.length == 0 || series_ == 0) revert Invalid();
        firstQualifier = firstQualifier_;
        cutoffReference = reference_;
        cutoffSeries = series_;
        if (precisionRaw == 0 || smallBits == 0 || bigBits <= smallBits || bigBits > 32) revert Invalid();
        admin = msg.sender;
        unit = precisionRaw;
        standardBits = smallBits;
        largeBits = bigBits;
        standardCount = 256 / uint256(smallBits);
        largeCount = 256 / uint256(bigBits);
        standardMax = (1 << smallBits) - 1;
        largeMax = (1 << bigBits) - 1;
    }

    /// @notice Oldest unapproved 14-day epoch, even if earlier epochs have piled up.
    /// @dev Eligibility uses [start, end); witness buffers are outside that range.
    function nextLedgerPeriod() public view returns (uint256 distribution, uint256 start, uint256 end, uint256 submitAfter) {
        uint256 previous = lastApproved;
        distribution = previous + 1;
        start = firstQualifier + previous * PERIOD;
        end = start + PERIOD;
        submitAfter = end + SUBMISSION_DELAY;
    }

    /// @notice Authorize only the single recorded distribution for a still-open funding slot.
    function fundingInfo(bytes32 key) external view returns (uint256 distribution, uint256 expectedGross) {
        distribution = cutoffReference.fundingPeriod(cutoffSeries, key);
        if (distribution == 0 || distribution <= lastApproved) revert MissingDistribution();
        (,uint64 releasedAt,uint256 gross) = cutoffReference.distributions(cutoffSeries, uint64(distribution));
        uint256 start = firstQualifier + (distribution - 1) * PERIOD;
        if (block.timestamp < releasedAt || releasedAt < start || gross == 0 || cutoffReference.emptyPeriod(cutoffSeries,uint64(distribution))) {
            revert MissingDistribution();
        }
        return (distribution, gross);
    }

    function distributionTerms(uint256 index) external view returns (bytes32 key, uint256 expectedGross, bool confirmedEmpty) {
        (key,,expectedGross) = cutoffReference.distributions(cutoffSeries, uint64(index));
        confirmedEmpty = cutoffReference.emptyPeriod(cutoffSeries, uint64(index));
    }

    function _anchor(uint64 ix) private view returns (Anchor memory a) {
        (a.blockNumber, a.blockHash, a.proposalId) = cutoffReference.cutoffs(cutoffSeries, ix);
        if (a.blockNumber == 0 || a.blockHash == 0 || a.proposalId == 0) revert MissingCutoff();
    }

    /// @notice Context the public proof must bind. Range claims are proved by the guest, not assumed here.
    function publicWindowDigest(uint256 coveredFrom, uint256 coveredThrough) external view returns (bytes32) {
        (uint256 distribution, uint256 start, uint256 end, uint256 submitAfter) = nextLedgerPeriod();
        if (block.timestamp < submitAfter) revert TooEarly();
        if (coveredFrom > start - EDGE_BUFFER || coveredThrough < end + EDGE_BUFFER
            || coveredThrough > block.timestamp || coveredThrough - coveredFrom < MIN_HISTORY) revert InvalidHistory();
        Anchor memory opening = _anchor(uint64(distribution));
        Anchor memory closing = _anchor(uint64(distribution + 1));
        return keccak256(abi.encode(cutoffSeries, distribution, start, end, submitAfter, coveredFrom, coveredThrough, opening, closing));
    }

    function bind(address gauge) external {
        if (msg.sender != admin) revert Unauthorized();
        if (staking != address(0) || gauge.code.length == 0 || idOf[gauge] != 0) revert Invalid();
        staking = gauge;
    }

    function register(address[] calldata wallets) external {
        if (msg.sender != admin) revert Unauthorized();
        uint256 id = nextStandard;
        for (uint256 i; i < wallets.length; ++i) {
            address w = wallets[i];
            if (w == address(0) || w == staking || idOf[w] != 0 || id >= OVERFLOW) revert Invalid();
            idOf[w] = id;
            emit Registered(w,id++);
        }
        nextStandard = id;
    }

    function balanceOf(address wallet) external view returns (uint256) {
        uint256 slot = idOf[wallet];
        if (slot == 0) return 0;
        if (slot == EXCEPTIONAL) return exceptional[wallet] * unit;
        (uint256 group, uint256 shift, uint256 mask) = _slot(slot);
        uint256 word = slot < OVERFLOW ? standard[group] : large[group];
        return ((word >> shift) & mask) * unit;
    }

    function _slot(uint256 slot) private view returns (uint256 group, uint256 shift, uint256 mask) {
        if (slot < OVERFLOW) {
            uint256 j = slot - 1;
            return (j / standardCount, (j % standardCount) * standardBits, standardMax);
        }
        uint256 j = slot - OVERFLOW;
        return (j / largeCount, (j % largeCount) * largeBits, largeMax);
    }

    function _writeCredit(address wallet, uint256 units) private {
        uint256 from = idOf[wallet];
        if (from == EXCEPTIONAL) {
            exceptional[wallet] += units;
            return;
        }
        if (from != 0) {
            (uint256 g, uint256 shift, uint256 mask) = _slot(from);
            mapping(uint256 => uint256) storage slots = from < OVERFLOW ? standard : large;
            uint256 word = slots[g];
            units += (word >> shift) & mask;
            if (units <= mask) {
                slots[g] = (word & ~(mask << shift)) | (units << shift);
                return;
            }
            slots[g] = word & ~(mask << shift); // old location is never used for another wallet
        }
        uint256 to;
        if (from == 0 && units <= standardMax && nextStandard < OVERFLOW) {
            to = nextStandard++;
        } else if (units <= largeMax && nextLarge <= END_OVERFLOW) {
            to = nextLarge++;
        } else {
            to = EXCEPTIONAL;
        }
        idOf[wallet] = to;
        if (from == 0) emit Registered(wallet,to);
        else emit Promoted(wallet,from,to);
        if (to == EXCEPTIONAL) {
            exceptional[wallet] = units;
        } else {
            (uint256 group, uint256 shift,) = _slot(to);
            mapping(uint256 => uint256) storage slots = to < OVERFLOW ? standard : large;
            slots[group] |= units << shift;
        }
    }

    /// @notice Reserve an approved reward pot without crediting any wallet yet.
    /// @dev Each packed word is high 160 bits wallet address, low 96 bits proven minimum in raw receipt units.
    function stageBatch(bytes calldata evidence, uint256 gross, uint256 fee, address feeReceiver,
        uint256 approvalBounty, address approvalCaller) external {
        if (msg.sender != staking) revert Unauthorized();
        (uint256 distribution, uint256 totalWeight, uint256[] memory rows) =
            abi.decode(evidence, (uint256, uint256, uint256[]));
        (uint256 due,,,uint256 submitAfter) = nextLedgerPeriod();
        if (distribution != due) revert Invalid();
        if (block.timestamp < submitAfter) revert TooEarly();
        bytes32 hash = keccak256(evidence);
        if (keccak256(abi.encode(distribution, totalWeight, rows)) != hash) revert Invalid();
        uint256 sum;
        uint160 last;
        for (uint256 i; i < rows.length; ++i) {
            uint160 who = uint160(rows[i] >> 96);
            uint256 weight = uint96(rows[i]);
            if (who <= last || address(who) == staking || weight == 0) revert Invalid();
            last = who;
            sum += weight;
        }
        if (sum != totalWeight || (gross == 0 && sum != 0) || fee > gross || approvalBounty > gross - fee
            || (fee != 0 && feeReceiver == address(0)) || (approvalBounty != 0 && approvalCaller == address(0))) revert Invalid();
        uint256 nextQueued = queuedTotal + gross;
        if (totalOwed + nextQueued > IReceiptBalance(staking).balanceOf(staking)) revert Unbacked();
        uint64 releaseIndex = uint64((block.timestamp - firstQualifier) / PERIOD + 2);
        pending[distribution] = PendingUpdate(hash, gross, fee, feeReceiver, approvalBounty, approvalCaller, releaseIndex, uint64(block.number));
        lastApproved = distribution;
        queuedTotal = nextQueued;
        emit UpdateQueued(distribution, hash, gross, fee, releaseIndex);
    }

    /// @notice Compute credits on-chain from the approved evidence; the prover supplies no award amounts.
    function applyBatch(bytes calldata evidence)
        external returns (uint256 fee, address feeReceiver, uint256 approvalBounty, address approvalCaller, uint256 distribution) {
        if (msg.sender != staking) revert Unauthorized();
        distribution = lastDistribution + 1;
        PendingUpdate memory b = pending[distribution];
        if (b.allocationHash == 0 || keccak256(evidence) != b.allocationHash) revert Invalid();
        if (block.timestamp < firstQualifier + (uint256(b.releaseIndex) - 1) * PERIOD) revert PendingNotReady();
        if (_anchor(b.releaseIndex).blockNumber <= b.approvalBlock) revert PendingNotReady();

        // Re-read actual backing before any credits or fee transfer. Includes every queued pot.
        if (totalOwed + queuedTotal > IReceiptBalance(staking).balanceOf(staking)) revert Unbacked();
        (,uint256 totalWeight,uint256[] memory rows) = abi.decode(evidence, (uint256, uint256, uint256[]));
        uint256 raw;
        uint256 net = b.gross - b.fee - b.approvalBounty;
        if (totalWeight != 0 && net != 0) {
            // Exact floor(net * weight / totalWeight), with no full-width multiply.
            // Proof rows are bounded calldata, each weight <= uint96. Remainder times weight fits uint256.
            uint256 q = net / totalWeight;
            uint256 r = net % totalWeight;
            for (uint256 i; i < rows.length; ++i) {
                uint256 weight = uint96(rows[i]);
                uint256 units = (q * weight + r * weight / totalWeight) / unit;
                if (units != 0) {
                    _writeCredit(address(uint160(rows[i] >> 96)), units);
                    raw += units * unit;
                }
            }
        }
        totalOwed += raw;
        queuedTotal -= b.gross;
        lastDistribution = distribution;
        delete pending[distribution];
        emit Credited(distribution,raw);
        return (b.fee,b.feeReceiver,b.approvalBounty,b.approvalCaller,distribution);
    }

    /// @notice Recovery undoes only the newest unapplied approval. No payout or epoch is skipped.
    function cancelLastApproval() external {
        if (msg.sender != staking) revert Unauthorized();
        uint256 id = lastApproved;
        if (id == lastDistribution) revert Invalid();
        PendingUpdate memory batch = pending[id];
        queuedTotal -= batch.gross;
        delete pending[id];
        lastApproved = id - 1;
        emit ApprovalCancelled(id, batch.allocationHash);
    }

    function consume(address wallet) external returns (uint256 amount) {
        if (msg.sender != staking) revert Unauthorized();
        uint256 i = idOf[wallet];
        if (i == 0) return 0;
        if (i == EXCEPTIONAL) {
            amount = exceptional[wallet] * unit;
            if (amount != 0) delete exceptional[wallet];
        } else {
            (uint256 group, uint256 shift, uint256 mask) = _slot(i);
            mapping(uint256 => uint256) storage slots = i < OVERFLOW ? standard : large;
            uint256 word = slots[group];
            amount = ((word >> shift) & mask) * unit;
            if (amount != 0) slots[group] = word & ~(mask << shift);
        }
        if (amount != 0) totalOwed -= amount;
    }
}
