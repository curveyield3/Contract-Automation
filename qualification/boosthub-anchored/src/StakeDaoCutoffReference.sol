// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Owner-published metadata for selecting an official qualification point.
/// @dev This authenticates recent Ethereum block hashes, not Stake DAO's choice of block.
///      A historical witness must link older blocks to a separately authenticated chain anchor.
contract StakeDaoCutoffReference {
    address private constant HISTORY = 0x0000F90827F1C53a10cb7A02335B175320002935;
    uint256 private constant HISTORY_WINDOW = 8191;

    struct Cutoff {
        uint64 blockNumber;
        bytes32 blockHash;
        bytes32 proposalId;
    }

    struct Distribution {
        bytes32 key;
        uint64 releasedAt;
        uint256 expectedGross;
    }

    address public immutable owner;
    mapping(bytes32 series => uint64 index) public latest;
    mapping(bytes32 series => mapping(uint64 index => Cutoff cutoff)) public cutoffs;

    mapping(bytes32 series => mapping(uint64 period => Distribution data)) public distributions;
    mapping(bytes32 series => mapping(bytes32 distributionKey => uint64 period)) public fundingPeriod;

    mapping(bytes32 series => mapping(uint64 period => bool)) public emptyPeriod;

    event EmptyPeriodRecorded(bytes32 indexed series, uint64 indexed period);
    event DistributionRecorded(bytes32 indexed series, uint64 indexed period, bytes32 indexed distributionKey, uint64 releasedAt, uint256 expectedGross);
    event CutoffRecorded(bytes32 indexed series, uint64 indexed index, uint64 blockNumber, bytes32 blockHash, bytes32 proposalId, bool chainChecked);
    error Unauthorized();
    error InvalidCutoff();

    constructor(address owner_) {
        if (owner_ == address(0)) revert Unauthorized();
        owner = owner_;
    }

    /// @notice Append the one official want distribution for a period. Key binds distributor, token, mode and native root/update.
    function recordDistribution(bytes32 series, uint64 period, bytes32 key, uint64 releasedAt, uint256 expectedGross) external {
        if (msg.sender != owner) revert Unauthorized();
        if (series == 0 || period == 0 || key == 0 || releasedAt == 0 || releasedAt > block.timestamp || expectedGross == 0
            || fundingPeriod[series][key] != 0 || distributions[series][period].key != 0 || emptyPeriod[series][period]) revert InvalidCutoff();
        distributions[series][period] = Distribution(key, releasedAt, expectedGross);
        fundingPeriod[series][key] = period;
        emit DistributionRecorded(series, period, key, releasedAt, expectedGross);
    }

    /// @notice Attest an explicitly confirmed no-distribution period; mere lateness is not enough.
    function recordEmptyPeriod(bytes32 series, uint64 period) external {
        if (msg.sender != owner) revert Unauthorized();
        if (series == 0 || period == 0 || cutoffs[series][period + 1].blockNumber == 0
            || emptyPeriod[series][period]) revert InvalidCutoff();
        emptyPeriod[series][period] = true;
        emit EmptyPeriodRecorded(series, period);
    }

    /// @dev series identifies a fixed gauge-vote namespace. Never overwrite an accepted record.
    ///      The guest must also bind the required indices and window end to the funding period.
    function record(bytes32 series, uint64 index, uint64 blockNumber, bytes32 hash, bytes32 proposalId) external {
        if (msg.sender != owner) revert Unauthorized();
        uint64 previous = latest[series];
        if (series == 0 || index != previous + 1 || blockNumber <= cutoffs[series][previous].blockNumber
            || blockNumber >= block.number || hash == 0 || proposalId == 0) revert InvalidCutoff();

        uint256 age = block.number - blockNumber;
        if (age <= 256) {
            if (blockhash(blockNumber) != hash) revert InvalidCutoff();
        } else if (age <= HISTORY_WINDOW) {
            (bool ok, bytes memory result) = HISTORY.staticcall(abi.encode(uint256(blockNumber)));
            if (!ok || result.length != 32 || abi.decode(result, (bytes32)) != hash) revert InvalidCutoff();
        }

        cutoffs[series][index] = Cutoff(blockNumber, hash, proposalId);
        latest[series] = index;
        emit CutoffRecorded(series, index, blockNumber, hash, proposalId, age <= HISTORY_WINDOW);
    }
}
