// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.28;

interface IBoostHub {
    struct PoolView {
        address asset;
        address gauge;
        bool active;
        uint256 totalStaked;
        address depositor;
        bytes4 checkpointSelector;
    }

    struct SystemView {
        uint256 deployedAt;
        uint256 configChangeDelay;
        address vlBoost;
        address rewardDistributor;
        uint256 vlsdtDelegated;
        uint256 poolCount;
    }
    function deposit(uint256 pid, uint256 amount) external;
    function withdraw(uint256 pid, uint256 amount) external;
    function poolInfo(uint256 pid) external view returns (PoolView memory);
    function systemInfo() external view returns (SystemView memory);
}
