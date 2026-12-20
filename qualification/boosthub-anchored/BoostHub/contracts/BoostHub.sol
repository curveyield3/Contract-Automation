// SPDX-License-Identifier: UNLICENSED
// BoostHub implementation revision: v26 (source-only structural organization)
/**
 * @title CurveYield System Component
 * @notice CurveYield is a decentralized NGO building optimized DeFi systems for the good of all.
 *
 * @dev CurveYield integrates specialized AMM infrastructure, tokenized yield strategies, credit
 * markets, and protocol-owned liquidity into a unified, capital-efficient liquidity stack governed
 * by an open, international DAO community.
 *
 * Protocol operations are enhanced by cross-chain bridging and messaging, MEV capture systems,
 * off-chain to on-chain automation, and peer-to-peer data networks.
 *
 * This contract is one component of the CurveYield system.
 *
 * CurveYield uses proven DeFi primitives where possible and adds targeted coordination and
 * capital-efficiency-enhancing contracts where needed. Users and integrators must review
 * CurveYield documentation before use.
 *
 * Learn more:
 * Documentation: https://docs.curveyield.com
 * dApp: https://curveyield.online
 * GitHub: https://github.com/curveyield
 *
 * Decentralized links may have limited or delayed availability during periods of high network activity:
 * https://curveyield.eth.limo
 * https://curveyield.dao
 *
 * Note: curveyield.dao may require a Brave Browser or an Unstoppable Domains browser plugin to use.
 */
pragma solidity 0.8.28;

// ========================================================================
// 01. Imports, interfaces, constants, structs, and storage
// ========================================================================

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {IBoostHub} from "./interfaces/IBoostHub.sol";
import {IStakeDaoGauge} from "./interfaces/IStakeDaoGauge.sol";
import {IvlBoost} from "./interfaces/IvlBoost.sol";
import {BoostHubErrors as Errors} from "./libraries/BoostHubErrors.sol";

interface ISnapshotDelegateRegistry {
    function setDelegate(bytes32 spaceId, address delegate) external;
}

/// @dev Indexed Merkle stash distributor ABI.
interface IMultiMerkleStash {
    function merkleRoot(address token) external view returns (bytes32);
    function isClaimed(address token, uint256 index) external view returns (bool);
    function update(address token) external view returns (uint256);
    function claim(address token, uint256 index, address account, uint256 amount, bytes32[] calldata merkleProof) external;
}

/// @dev Cumulative Universal Rewards Distributor ABI.
interface IStakeDaoUniversalRewardsDistributor {
    function root() external view returns (bytes32);
    function claimed(address account, address reward) external view returns (uint256);
    function recipients(address account) external view returns (address);
    function claim(address account, address reward, uint256 cumulativeClaimable, bytes32[] calldata proof)
        external returns (uint256 amount);
}

interface IBoostHubStakingReceiver {
    function total_staked() external view returns (uint256);
    function lp_token() external view returns (address);
    function boost_hub() external view returns (address);
    function pid() external view returns (uint256);
    function settle_handoff() external;
}

contract BoostHub is IBoostHub, Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 private immutable deployedAt;
    bytes4 internal constant ERC1271_MAGICVALUE = 0x1626ba7e;
    bytes4 internal constant ERC1271_INVALID = 0xffffffff;
    bytes32 internal constant SNAPSHOT_DOMAIN_TYPEHASH = keccak256("EIP712Domain(string name,string version)");
    bytes32 internal constant SNAPSHOT_NAME_HASH = keccak256("snapshot");
    bytes32 internal constant SNAPSHOT_VERSION_HASH = keccak256("0.1.4");
    bytes32 internal constant SNAPSHOT_VOTE_UINT32_TYPEHASH =
        keccak256("Vote(string from,string space,uint64 timestamp,string proposal,uint32 choice,string reason,string app,string metadata)");

    struct Pool {
        address asset;
        bool active; // Packed alongside asset to save one storage slot per pool.
        address gauge;
        uint256 retiredTotal; // Sum of remaining withdrawal rights of former depositors.
    }

    address private _pendingOwner;

    Pool[] internal pools;

    address private immutable vlBoost;

    /// @notice The *distributor*, not a separate executor. Chain 1: MultiMerkleStash; chain 252: URD.
    address public rewardDistributor;

    // Tokens held for accrued user rewards, including undistributed rounding dust.
    // Owner-owned assets are never swept into participant rewards.
    // Immutable want tokens are unique across PIDs.
    mapping(address => uint256) private wantPidPlusOne;
    // Only upstream receipt replay markers. No user balances or reward-token registry.
    mapping(bytes32 => uint256) private proofCursor;
    mapping(uint256 => bytes4) private poolCheckpointSelector;

    // The first entry is exposed as the legacy PoolView.depositor without separate storage.
    mapping(address => bool) private gaugeAdded;
    mapping(bytes32 => bool) private approvedSnapshotVoteHash;

    // ========================================================================
    // 02. Events and custom errors
    // ========================================================================

    mapping(uint256 => mapping(address => uint256)) private retiredPrincipal;
    mapping(uint256 => address) private soleDepositor;
    event ApprovedDepositorReplaced(uint256 indexed pid, address indexed previous, address indexed next, uint256 retainedPrincipal);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event PoolAdded(uint256 indexed pid, address indexed asset, address indexed gauge);
    event PoolActiveSet(uint256 indexed pid, bool active);
    event PoolDepositorApproval(uint256 indexed pid, address indexed depositor, bool approved);
    event BoostCheckpointFailed(address indexed account);
    event GaugeCheckpointFailed(uint256 indexed pid, address indexed gauge);
    event PoolCheckpointSelectorSet(uint256 indexed pid, bytes4 selector);
    event GaugeCheckpointed(uint256 indexed pid);
    event BoostCheckpointed(address indexed account);
    event StakeDaoAddressesSet(address indexed vlBoost);
    event StakeDaoRewardDistributorSet(address indexed distributor);
    event MerkleRewardClaimed(
        address indexed token, uint256 indexed updateNumber, uint256 indexed index,
        uint256 amount, uint256 received
    );
    event UrdRewardClaimed(
        address indexed reward, uint256 cumulativeClaimable, uint256 received
    );
    event VotingPowerDelegated(address indexed registry, bytes32 indexed spaceId, string space, address indexed delegate);
    event SnapshotVoteHashApproved(bytes32 indexed hash, bytes32 indexed spaceId);
    error NoPendingChange();
    error MissingDistributorCode(address distributor);
    error InvalidClaimAmount();
    error UnsafeUrdRecipient(address recipient);
    error DuplicateWantToken(address token);
    error WrongProofToken(address token, address want);
    error ZeroSnapshotVoteHash();

    // ========================================================================
    // 03. Constructor and protocol configuration
    // ========================================================================

    constructor(address owner_, address vlBoost_, address rewardDistributor_) Ownable(owner_) {
        if (rewardDistributor_ == address(0)) revert Errors.ZeroAddress();
        if (rewardDistributor_.code.length == 0) revert MissingDistributorCode(rewardDistributor_);
        deployedAt = block.timestamp;
        vlBoost = vlBoost_;
        rewardDistributor = rewardDistributor_;
        emit StakeDaoAddressesSet(vlBoost_);
        emit StakeDaoRewardDistributorSet(rewardDistributor_);
    }

    receive() external payable {}

    // ========================================================================
    // 04. Ownership, timelocks, and fee administration
    // ========================================================================

    /// @notice Set the trusted Stake DAO Merkle/URD distributor.
    function acceptOwnership() external {
        if (msg.sender != _pendingOwner) revert OwnableUnauthorizedAccount(msg.sender);
        _transferOwnership(msg.sender);
    }
    function setRewardDistributor(address distributor) external onlyOwner {
        if (distributor.code.length == 0) revert MissingDistributorCode(distributor);
        rewardDistributor = distributor;
        emit StakeDaoRewardDistributorSet(distributor);
    }

    function transferOwnership(address newOwner) public override onlyOwner nonReentrant {
        _pendingOwner = newOwner;
        emit OwnershipTransferStarted(owner(), newOwner);
    }

    /// @notice Execute every queued ownership, fee and distributor change whose delay expired.


    /// @notice Cancel queued actions, but leave active configuration untouched.


    /// @notice First invocation commits the exact arbitrary calls and starts the 90-day freeze.
    ///         Repeat with IDENTICAL arrays after 90 days to execute the approved batch.
    ///         All calls are atomic. Cancellation is a separate owner operation.




    // ========================================================================
    // 05. Pool registration, allowlists, and activation
    // ========================================================================

    struct PIDConfig {
        uint256 pid;
        address asset;
        address gauge;
        address depositor;
        bool applySettings;
        bytes4 checkpointSelector;
        bool active;
    }

    /// @notice Create, configure or replace the staking receiver of each PID, atomically.
    /// @dev To create, supply both addresses and the next sequential PID. On edits, both are zero.
    ///      An empty depositor keeps the current receiver. Replacements settle gauge rewards only.
    function configurePIDs(PIDConfig[] calldata configs) external onlyOwner nonReentrant {
        for (uint256 i; i < configs.length; ++i) {
            PIDConfig calldata config = configs[i];
            uint256 pid = config.pid;
            if (config.gauge != address(0) || config.asset != address(0)) {
                if (pid != pools.length) revert Errors.InvalidPool();
                _addPool(config.asset, config.gauge);
            }
            Pool storage pool = _pool(pid);
            _configureDepositor(pid, pool, config.depositor);
            if (config.applySettings) {
                if (config.checkpointSelector != bytes4(0)) _setPoolCheckpointSelector(pid, config.checkpointSelector);
                if (pool.active != config.active) {
                    pool.active = config.active;
                    emit PoolActiveSet(pid, config.active);
                }
            }
        }
    }

    function _configureDepositor(uint256 pid, Pool storage pool, address next)
        private
    {
        address previous = soleDepositor[pid];
        if (next == previous || next == address(0)) {
            return;
        }
        IBoostHubStakingReceiver candidate = IBoostHubStakingReceiver(next);
        if (candidate.lp_token() != pool.asset || candidate.boost_hub() != address(this) || candidate.pid() != pid) {
            revert Errors.StrategyNotApproved();
        }
        if (retiredPrincipal[pid][next] != 0) revert Errors.AlreadySet();
        if (previous == address(0)) {
            emit PoolDepositorApproval(pid, next, true);
        } else {
            IStakeDaoGauge(pool.gauge).claim_rewards(address(this), previous);
            IBoostHubStakingReceiver(previous).settle_handoff();
            uint256 gaugeBalance = IStakeDaoGauge(pool.gauge).balanceOf(address(this));
            uint256 principal = gaugeBalance - pool.retiredTotal;
            if (principal != 0) {
                retiredPrincipal[pid][previous] = principal;
                pool.retiredTotal = gaugeBalance;
            }
            emit ApprovedDepositorReplaced(pid, previous, next, principal);
        }
        soleDepositor[pid] = next;
        IStakeDaoGauge(pool.gauge).set_rewards_receiver(next);

    }

    function deposit(uint256 pid, uint256 amount) external virtual override nonReentrant {
        if (amount == 0) revert Errors.ZeroAmount();
        Pool storage pool = _pool(pid);

        if (soleDepositor[pid] != msg.sender) revert Errors.StrategyNotApproved();
        if (!pool.active) revert Errors.PoolInactive();

        IERC20(pool.asset).safeTransferFrom(msg.sender, address(this), amount);
        IStakeDaoGauge(pool.gauge).deposit(amount, address(this));

    }

    function withdraw(uint256 pid, uint256 amount) external virtual override nonReentrant {
        if (amount == 0) revert Errors.ZeroAmount();
        Pool storage pool = _pool(pid);
        IStakeDaoGauge gauge = IStakeDaoGauge(pool.gauge);
        uint256 retired = pool.retiredTotal;
        if (soleDepositor[pid] == msg.sender) {
            gauge.withdraw(amount, false);
            // Never let an active exit consume receipts reserved for retired staking contracts.
            if (retired != 0 && gauge.balanceOf(address(this)) < retired) revert Errors.InsufficientActivePrincipal();
        } else {
            retiredPrincipal[pid][msg.sender] -= amount;
            pool.retiredTotal = retired - amount;
            gauge.withdraw(amount, false);
        }
        IERC20(pool.asset).safeTransfer(msg.sender, amount);
    }

    // ========================================================================
    // 07. Gauge harvesting and reward attribution
    // ========================================================================

    /// @notice Checkpoints vlBoost when configured, then the selected pools' gauges.
    /// @dev A zero vlBoost disables boost integration for chains such as Fraxtal.
    ///      A failed individual checkpoint is reported but does not abort other checkpoints.
    function checkpoint(uint256[] calldata pids) external nonReentrant returns (bool allSucceeded) {
        allSucceeded = true;
        if (vlBoost != address(0)) {
            try IvlBoost(vlBoost).checkpointUser(address(this)) {
                emit BoostCheckpointed(address(this));
            } catch {
                allSucceeded = false;
                emit BoostCheckpointFailed(address(this));
            }
        }
        for (uint256 i; i < pids.length; ++i) {
            uint256 pid = pids[i];
            if (pid >= pools.length) {
                allSucceeded = false;
                emit GaugeCheckpointFailed(pid, address(0));
                continue;
            }
            Pool storage pool = pools[pid];
            bytes4 selector = poolCheckpointSelector[pid];
            if (selector == bytes4(0) || !_checkpointGauge(pool.gauge, selector)) {
                allSucceeded = false;
                emit GaugeCheckpointFailed(pid, pool.gauge);
                continue;
            }
            emit GaugeCheckpointed(pid);
        }
    }



    // ========================================================================
    // 08. Merkle and URD reward claims
    // ========================================================================

    function pendingGaugeReward(uint256 pid, address token) external view returns (uint256) {
        return IStakeDaoGauge(_pool(pid).gauge).claimable_reward(address(this), token);
    }

    /// @notice Gauge pays staking directly; proof returns the proven claim's parallel token and amount arrays.
    function harvestToDepositor(uint256 pid, bool merklClaim, bytes calldata proofData)
        external nonReentrant returns (address[] memory tokens, uint256[] memory amounts)
    {
        Pool storage pool = _pool(pid);
        if (soleDepositor[pid] != msg.sender) revert Errors.StrategyNotApproved();
        IStakeDaoGauge(pool.gauge).claim_rewards(address(this), msg.sender);

        if (proofData.length == 0) return (new address[](0), new uint256[](0));

        uint256 amount = _collectProof(pool.asset, merklClaim, proofData);
        IERC20(pool.asset).safeTransfer(msg.sender, amount);
        tokens = new address[](1);
        amounts = new uint256[](1);
        tokens[0] = pool.asset;
        amounts[0] = amount;
    }

    function _collectProof(address want, bool merklClaim, bytes calldata proofData)
        private returns (uint256 received)
    {
        (address token, uint256 epoch, uint256 index, uint256 amount, bytes32[] memory proof) =
            abi.decode(proofData, (address, uint256, uint256, uint256, bytes32[]));
        if (token != want) revert WrongProofToken(token, want);
        address d = rewardDistributor;
        if (merklClaim) {
            IMultiMerkleStash stash = IMultiMerkleStash(d);
            if (amount == 0 || stash.update(token) != epoch) revert InvalidClaimAmount();
            bytes32 key = keccak256(abi.encode(d, token, epoch, index));
            if (proofCursor[key] != 0) revert InvalidClaimAmount();
            proofCursor[key] = 1;
            if (!stash.isClaimed(token, index)) {
                stash.claim(token, index, address(this), amount, proof);
            } else if (!MerkleProof.verify(proof, stash.merkleRoot(token), keccak256(abi.encodePacked(index, address(this), amount)))) {
                revert InvalidClaimAmount();
            }
            emit MerkleRewardClaimed(token, epoch, index, amount, amount);
            return amount;
        }
        if (epoch != 0 || index != 0) revert InvalidClaimAmount();
        IStakeDaoUniversalRewardsDistributor urd = IStakeDaoUniversalRewardsDistributor(d);
        address recipient = urd.recipients(address(this));
        if (recipient != address(0) && recipient != address(this)) revert UnsafeUrdRecipient(recipient);
        bytes32 cursorKey = keccak256(abi.encode(d, token));
        uint256 previous = proofCursor[cursorKey];
        if (amount <= previous) revert InvalidClaimAmount();
        proofCursor[cursorKey] = amount;
        if (urd.claimed(address(this), token) < amount) {
            urd.claim(address(this), token, amount, proof);
        } else if (!MerkleProof.verify(proof, urd.root(), keccak256(bytes.concat(keccak256(abi.encode(address(this), token, amount)))))) {
            revert InvalidClaimAmount();
        }
        received = amount - previous;
        emit UrdRewardClaimed(token, amount, received);
    }

    function delegateVotingPowerBatch(address registry, string[] calldata spaces, address delegate) external onlyOwner {
        if (spaces.length == 0) revert Errors.LengthMismatch();
        for (uint256 i; i < spaces.length; ++i) {
            _delegateVotingPower(registry, spaces[i], delegate);
        }
    }

    function approveSnapshotVoteUint32(
        string calldata from,
        string calldata space,
        uint64 timestamp,
        string calldata proposal,
        uint32 choice,
        string calldata reason,
        string calldata app,
        string calldata metadata
    ) external onlyOwner returns (bytes32 hash) {
        bytes32 spaceId = _snapshotSpaceId(space);
        bytes32 structHash = keccak256(abi.encode(
            SNAPSHOT_VOTE_UINT32_TYPEHASH,
            keccak256(bytes(from)),
            keccak256(bytes(space)),
            timestamp,
            keccak256(bytes(proposal)),
            choice,
            keccak256(bytes(reason)),
            keccak256(bytes(app)),
            keccak256(bytes(metadata))
        ));
        hash = _snapshotTypedDataHash(structHash);
        _approveSnapshotVoteHash(hash, spaceId);
    }

    function isValidSignature(bytes32 hash, bytes calldata) external view returns (bytes4) {
        return approvedSnapshotVoteHash[hash] ? ERC1271_MAGICVALUE : ERC1271_INVALID;
    }

    // ========================================================================
    // 11. Read-only views
    // ========================================================================

    /// @notice Returns queued ownership, fee and distributor changes.


    function approvedDepositors(uint256 pid) external view returns (address[] memory) {
        _pool(pid);
        address account = soleDepositor[pid];
        address[] memory result = new address[](account == address(0) ? 0 : 1);
        if (account != address(0)) result[0] = account;
        return result;
    }

    function isApprovedDepositor(uint256 pid, address account) public view returns (bool) {
        _pool(pid);
        return account == soleDepositor[pid] && account != address(0);
    }

    /// @notice Returns deployment, integration addresses, delegated boost and pool count.
    function systemInfo() external view override returns (SystemView memory view_) {
        view_.deployedAt = deployedAt;
        view_.vlBoost = vlBoost;
        view_.rewardDistributor = rewardDistributor;
        view_.poolCount = pools.length;
        address registry = vlBoost;
        if (registry == address(0)) return view_;
        try IvlBoost(registry).delegatedIn(address(this)) returns (uint256 delegated) {
            view_.vlsdtDelegated = delegated;
        } catch {
            view_.vlsdtDelegated = 0;
        }
    }

    /// @notice Returns the pool, active depositor, and principal read from staking.
    function poolInfo(uint256 pid) external view override returns (PoolView memory v) {
        Pool storage pool = _pool(pid);
        v.asset = pool.asset;
        v.gauge = pool.gauge;
        v.active = pool.active;
        v.depositor = soleDepositor[pid];
        v.checkpointSelector = poolCheckpointSelector[pid];
        if (v.depositor != address(0)) v.totalStaked = IBoostHubStakingReceiver(v.depositor).total_staked();
    }

    function _transferOwnership(address newOwner) internal override {
        delete _pendingOwner;
        super._transferOwnership(newOwner);
    }



    function _setPoolCheckpointSelector(uint256 pid, bytes4 selector) internal {
        _pool(pid);
        if (selector == bytes4(0)) revert Errors.ZeroSelector();
        poolCheckpointSelector[pid] = selector;
        emit PoolCheckpointSelectorSet(pid, selector);
    }

    function _primaryDepositor(uint256 pid) internal view returns (address) {
        return soleDepositor[pid];
    }

    // ========================================================================
    // 12b. Internal pool registration and reward-token discovery
    // ========================================================================

    function _addPool(address asset, address gauge) internal returns (uint256 pid) {
        if (asset == address(0) || gauge == address(0)) revert Errors.ZeroAddress();
        if (gaugeAdded[gauge]) revert Errors.DuplicateGauge();
        if (wantPidPlusOne[asset] != 0) revert DuplicateWantToken(asset);
        if (IStakeDaoGauge(gauge).staking_token() != asset) revert Errors.InvalidGaugeAsset();
        pid = pools.length;
        pools.push();
        Pool storage pool = pools[pid];
        pool.asset = asset;
        pool.gauge = gauge;
        pool.active = true;
        gaugeAdded[gauge] = true;
        wantPidPlusOne[asset] = pid + 1;
        IERC20(asset).forceApprove(gauge, type(uint256).max);
        emit PoolAdded(pid, asset, gauge);
    }



    function _pool(uint256 pid) internal view returns (Pool storage pool) {
        if (pid >= pools.length) revert Errors.InvalidPool();
        pool = pools[pid];
    }

    // ========================================================================
    function _checkpointGauge(address gauge, bytes4 selector) internal returns (bool) {
        (bool checkpointSuccess, bytes memory checkpointResult) =
            gauge.call(abi.encodeWithSelector(selector, address(this)));
        if (!checkpointSuccess) return false;
        if (selector != IStakeDaoGauge.user_checkpoint.selector) return true;
        if (checkpointResult.length < 32) return false;
        uint256 result;
        assembly ("memory-safe") { result := mload(add(checkpointResult, 32)) }
        return result == 1;
    }

    // ========================================================================
    // 12d. Internal Merkle and URD safety checks
    // ========================================================================





    // ========================================================================
    // 12e. Internal Snapshot and delegation utilities
    // ========================================================================

    function _delegateVotingPower(address registry, string calldata space, address delegate) internal {
        if (registry == address(0) || delegate == address(0)) revert Errors.ZeroAddress();
        bytes32 spaceId = _snapshotSpaceId(space);
        ISnapshotDelegateRegistry(registry).setDelegate(spaceId, delegate);
        emit VotingPowerDelegated(registry, spaceId, space, delegate);
    }

    function _approveSnapshotVoteHash(bytes32 hash, bytes32 spaceId) internal {
        if (hash == bytes32(0)) revert ZeroSnapshotVoteHash();
        approvedSnapshotVoteHash[hash] = true;
        emit SnapshotVoteHashApproved(hash, spaceId);
    }

    function _snapshotDomainSeparator() internal pure returns (bytes32) {
        return keccak256(abi.encode(SNAPSHOT_DOMAIN_TYPEHASH, SNAPSHOT_NAME_HASH, SNAPSHOT_VERSION_HASH));
    }

    function _snapshotTypedDataHash(bytes32 structHash) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked("\x19\x01", _snapshotDomainSeparator(), structHash));
    }

    function _snapshotSpaceId(string memory space) internal pure returns (bytes32 spaceId) {
        bytes memory spaceBytes = bytes(space);
        assembly ("memory-safe") {
            spaceId := mload(add(spaceBytes, 32))
        }
    }
}
