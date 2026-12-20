// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;
contract Token {
    string public constant symbol = "TEST";
    uint8 public constant decimals = 18;
    uint256 public totalSupply;
    mapping(address=>uint256) public balanceOf;
    mapping(address=>mapping(address=>uint256)) public allowance;
    function mint(address a, uint256 n) external { balanceOf[a]+=n;totalSupply+=n; }
    function approve(address a,uint256 n) external returns(bool){allowance[msg.sender][a]=n;return true;}
    function transfer(address a,uint256 n) external returns(bool){balanceOf[msg.sender]-=n;balanceOf[a]+=n;return true;}
    function transferFrom(address a,address b,uint256 n) external returns(bool){
        if(allowance[a][msg.sender]!=type(uint256).max)allowance[a][msg.sender]-=n;
        balanceOf[a]-=n;balanceOf[b]+=n;return true;
    }
    function adjusted_balance_of(address) external pure returns (uint256) { return 0; }
}
contract InitProxy {
    address immutable implementation;
    constructor(address impl,bytes memory data){
        implementation=impl;
        (bool ok, bytes memory ret)=impl.delegatecall(data);
        if(!ok) assembly ("memory-safe"){ revert(add(ret,32),mload(ret)) }
    }
    fallback() external {
        address impl=implementation;
        assembly {
            calldatacopy(0,0,calldatasize())
            let ok:=delegatecall(gas(),impl,0,calldatasize(),0,0)
            returndatacopy(0,0,returndatasize())
            switch ok case 0 {revert(0,returndatasize())}
            default {return(0,returndatasize())}
        }
    }
}

// Test-only ABI fixture. It rejects every pair except the exact committed public input and witness.
contract MockVerifier {
    bytes32 public key;
    bytes32 public input;
    bytes32 public witnessHash;
    function expect(bytes32 k, bytes32 v, bytes32 h) external { key=k; input=v; witnessHash=h; }
    function verifyProof(bytes32 k, bytes calldata v, bytes calldata proof) external view {
        require(k==key && v.length==32 && abi.decode(v,(bytes32))==input && keccak256(proof)==witnessHash);
    }
}
contract MockDistributors {
    mapping(address=>uint256) public update;
    mapping(address=>bytes32) public merkleRoot;
    mapping(address=>mapping(uint256=>mapping(uint256=>bool))) public done;
    mapping(address=>mapping(address=>uint256)) public claimed;
    mapping(address=>address) public recipients;
    bytes32 public root;
    function isClaimed(address t,uint256 i) external view returns(bool) { return done[t][update[t]][i]; }
    function newIndexed(address t,bytes32 r) external { update[t]++;merkleRoot[t]=r; }
    function newCumulative(bytes32 r) external { root=r; }
    function claim(address t,uint256 i,address who,uint256 a,bytes32[] calldata proof) external {
        require(proof.length==0 && merkleRoot[t]==keccak256(abi.encodePacked(i,who,a)) && !done[t][update[t]][i]);
        done[t][update[t]][i]=true;
        require(Token(t).transfer(who,a));
    }
    function claim(address who,address t,uint256 a,bytes32[] calldata proof) external returns(uint256 actual) {
        require(proof.length==0 && root==keccak256(bytes.concat(keccak256(abi.encode(who,t,a)))) && a>claimed[who][t]);
        actual=a-claimed[who][t];
        claimed[who][t]=a;
        require(Token(t).transfer(who,actual));
    }
}

/// @notice Test-only holder allows simulating a backing shortfall between approval and activation.
contract LedgerBalanceFixture {
    uint256 public held;
    function setHeld(uint256 amount) external { held=amount; }
    function balanceOf(address who) external view returns(uint256) { return who==address(this) ? held : 0; }
    function relay(address target, bytes calldata args) external {
        (bool ok, bytes memory ret)=target.call(args);
        if (!ok) assembly ("memory-safe") { revert(add(ret,32),mload(ret)) }
    }
}

/// @notice Test-only disconnected registry. It does not call Snapshot or any external service.
contract MockDelegateRegistry {
    mapping(address => mapping(bytes32 => address)) public delegate;
    function setDelegate(bytes32 spaceId, address d) external { delegate[msg.sender][spaceId] = d; }
}
