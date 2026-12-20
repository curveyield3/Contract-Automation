# @version 0.3.10
"""
@title Liquidity Gauge v4
@author StakeDAO Protocol
@license MIT
"""

# Original idea and credit:
# Curve Finance's veCRV
# https://github.com/curvefi/curve-dao-contracts/blob/master/contracts/gauges/LiquidityGaugeV4.vy
# Mostly forked from Curve, except that now there is no direct link between the gauge controller
# and the gauges. In this implementation, SDT rewards are like any other token rewards.

from vyper.interfaces import ERC20

implements: ERC20

interface WantOwedLedger:
    def publicWindowDigest(coveredFrom: uint256, coveredThrough: uint256) -> bytes32: view
    def stageBatch(allocation: Bytes[16384], gross: uint256, fee: uint256, feeReceiver: address, approvalBounty: uint256, approvalCaller: address): nonpayable
    def applyBatch(allocation: Bytes[16384]) -> (uint256, address, uint256, address, uint256): nonpayable
    def cancelLastApproval(): nonpayable
    def nextLedgerPeriod() -> (uint256, uint256, uint256, uint256): view
    def fundingInfo(key: bytes32) -> (uint256, uint256): view
    def distributionTerms(index: uint256) -> (bytes32, uint256, bool): view
    def consume(wallet: address) -> uint256: nonpayable

interface BoostHub:
    def deposit(pid: uint256, amount: uint256): nonpayable
    def withdraw(pid: uint256, amount: uint256): nonpayable
    def harvestToDepositor(pid: uint256, merkl: bool, proof: Bytes[8192]) -> (DynArray[address, 1], DynArray[uint256, 1]): nonpayable
    def pendingGaugeReward(pid: uint256, token: address) -> uint256: view
    def rewardDistributor() -> address: view

interface IndexedDistributor:
    def update(token: address) -> uint256: view

interface CumulativeDistributor:
    def root() -> bytes32: view

interface SP1Verifier:
    def verifyProof(programVKey: bytes32, publicValues: Bytes[128], proofBytes: Bytes[1024]): view

interface ERC20Extended:
    def symbol() -> String[26]: view
    def decimals() -> uint256: view


event Deposit:
    provider: indexed(address)
    value: uint256

event Withdraw:
    provider: indexed(address)
    value: uint256

event Harvested:
    gross_want: uint256
    distribution: uint256
    funding_digest: bytes32

event ClaimBounty:
    caller: indexed(address)
    distribution: indexed(uint256)
    amount: uint256

event LedgerApprovalBounty:
    caller: indexed(address)
    distribution: indexed(uint256)
    receipts: uint256

event ClaimBountySettings:
    bps: uint256
    raw_cap: uint256

event LedgerUpdated:
    public_proof: bool
    commitment: bytes32

event HarvestSettings:
    standard_bps: uint256
    want_bps: uint256
    minimum_token: address
    minimum: uint256

event WantClaimed:
    wallet: indexed(address)
    value: uint256

event CommitOwnership:
    admin: address

event ApplyOwnership:
    admin: address

event Transfer:
    _from: indexed(address)
    _to: indexed(address)
    _value: uint256

event Approval:
    _owner: indexed(address)
    _spender: indexed(address)
    _value: uint256

event RewardDataUpdate:
    _token: indexed(address)
    _amount: uint256

struct Reward:
    token: address
    distributor: address
    period_finish: uint256
    rate: uint256
    last_update: uint256
    integral: uint256


MAX_REWARDS: constant(uint256) = 8
STREAM_DURATION: constant(uint256) = 259200
# Official standalone Ethereum SP1 v6.0.0 Groth16 verifier, not a mutable gateway.
SP1_VERIFIER: constant(address) = 0xb69f2584CBcFf99a58C4e7002E8b89Af54a6f4e2
EXECUTION_HISTORY: constant(address) = 0x0000F90827F1C53a10cb7A02335B175320002935
EXECUTION_HISTORY_WINDOW: constant(uint256) = 8191

SDT: public(address)

staking_token: public(address)
decimal_staking_token: public(uint256)

balanceOf: public(HashMap[address, uint256])
totalSupply: public(uint256)
allowance: public(HashMap[address, HashMap[address, uint256]])

name: public(String[64])
symbol: public(String[32])



# For tracking external rewards
reward_count: public(uint256)
reward_tokens: public(address[MAX_REWARDS])

reward_data: public(HashMap[address, Reward])

# claimant -> default reward receiver
rewards_receiver: public(HashMap[address, address])

# reward token -> claiming address -> integral
reward_integral_for: public(HashMap[address, HashMap[address, uint256]])

# user -> [uint128 claimable amount][uint128 claimed amount]
claim_data: HashMap[address, HashMap[address, uint256]]

admin: public(address)
future_admin: public(address)
claimer: public(address)

initialized: public(bool)
want_ledger: public(address)
boost_hub: public(address)
pid: public(uint256)
program_vkey: public(bytes32)
keeper: public(address)
funding_digest: public(bytes32)
fundedWant: public(HashMap[uint256, uint256])
fundedAt: public(HashMap[uint256, uint256])
fundingBounty: public(HashMap[uint256, uint256])
claim_bounty_bps: public(uint256)
claim_bounty_cap: public(uint256)
claim_bounty_hard_cap: public(immutable(uint256))
standard_bps: uint256
want_bps: uint256
minimum_token: address
minimum_reward: uint256
accounted_ordinary: HashMap[address, uint256]
# Appended. Old initialized proxies have a zero anchor and cannot use this route.
receipt_origin_parent: public(bytes32)
receipt_origin_parent_height: public(uint256)


@external
def __init__(_claim_bounty_hard_cap: uint256):
    """
    @notice Contract constructor
    @dev The contract has an initializer to prevent the take over of the implementation
    """
    assert self.initialized == False #dev: contract is already initialized
    self.initialized = True
    claim_bounty_hard_cap = _claim_bounty_hard_cap

@external
def initialize(_staking_token: address, _admin: address, _SDT: address, _distributor: address, _want_ledger: address, _hub: address, _pid: uint256, _keeper: address, _program_vkey: bytes32):
    """
    @notice Contract initializer
    @param _staking_token Liquidity Pool contract address
    @param _admin Admin who can kill the gauge
    @param _SDT Address of the SDT token
    @param _distributor Address of the contract responsible for distributing SDT tokens to this gauge
    """
    assert self.initialized == False #dev: contract is already initialized
    self.initialized = True

    assert _admin != ZERO_ADDRESS
    assert _SDT != ZERO_ADDRESS
    assert _distributor != ZERO_ADDRESS

    self.admin = _admin
    assert _want_ledger != ZERO_ADDRESS
    assert _staking_token != _SDT
    self.want_ledger = _want_ledger
    assert _hub != ZERO_ADDRESS
    self.boost_hub = _hub
    self.pid = _pid
    # Zero key disables public updates. Only Ethereum can use the pinned verifier.
    if _program_vkey != empty(bytes32):
        assert chain.id == 1 and SP1_VERIFIER.is_contract and EXECUTION_HISTORY.is_contract
        assert block.number != 0
        self.receipt_origin_parent_height = block.number - 1
        self.receipt_origin_parent = blockhash(block.number - 1)
        assert self.receipt_origin_parent != empty(bytes32)
    self.keeper = _keeper
    self.program_vkey = _program_vkey
    self.staking_token = _staking_token
    assert ERC20(_staking_token).approve(_hub, MAX_UINT256)
    self.decimal_staking_token = ERC20Extended(_staking_token).decimals()

    symbol: String[26] = ERC20Extended(_staking_token).symbol()
    self.name = concat("Stake DAO ", symbol, " Gauge")
    self.symbol = concat(symbol, "-gauge")
    self.SDT = _SDT

    # add in all liquidityGauge the SDT reward - the distribution could be null though
    self.reward_data[_SDT].distributor = _distributor
    self.reward_tokens[0] = _SDT
    self.reward_count = 1
    

@view
@external
def decimals() -> uint256:
    """
    @notice Get the number of decimals for this token
    @dev Implemented as a view method to reduce gas costs
    @return uint256 decimal places
    """
    return self.decimal_staking_token


@internal
def _checkpoint_reward(_user: address, token: address, _total_supply: uint256, _user_balance: uint256, _claim: bool, receiver: address):
    """
    @notice Claim pending rewards and checkpoint rewards for a user
    """
    total_supply: uint256 = _total_supply
    user_balance: uint256 = _user_balance

    integral: uint256 = self.reward_data[token].integral
    last_update: uint256 = min(block.timestamp, self.reward_data[token].period_finish)
    duration: uint256 = last_update - self.reward_data[token].last_update
    if duration != 0:
        self.reward_data[token].last_update = last_update
        if total_supply != 0:
            integral += duration * self.reward_data[token].rate * 10**18 / total_supply
            self.reward_data[token].integral = integral

    if _user != ZERO_ADDRESS:
        integral_for: uint256 = self.reward_integral_for[token][_user]
        new_claimable: uint256 = 0

        if integral_for < integral:
            self.reward_integral_for[token][_user] = integral
            new_claimable = user_balance * (integral - integral_for) / 10**18

        claim_data: uint256 = self.claim_data[_user][token]
        total_claimable: uint256 = shift(claim_data, -128) + new_claimable
        if total_claimable > 0:
            total_claimed: uint256 = claim_data % 2**128
            if _claim:
                self.accounted_ordinary[token] -= total_claimable
                response: Bytes[32] = raw_call(
                    token,
                    concat(
                        method_id("transfer(address,uint256)"),
                        convert(receiver, bytes32),
                        convert(total_claimable, bytes32),
                    ),
                    max_outsize=32,
                )
                if len(response) != 0:
                    assert convert(response, bool)
                self.claim_data[_user][token] = total_claimed + total_claimable
            elif new_claimable > 0:
                self.claim_data[_user][token] = total_claimed + shift(total_claimable, 128)
    
@view
@internal
def _earning_supply() -> uint256:
    return self.totalSupply - self.balanceOf[self]

@internal
def _checkpoint_rewards(_user: address, _total_supply: uint256, _claim: bool, _receiver: address):
    """
    @notice Claim pending rewards and checkpoint rewards for a user
    """

    receiver: address = _receiver
    user_balance: uint256 = 0
    user: address = _user
    if user == self:
        user = ZERO_ADDRESS
    if user != ZERO_ADDRESS:
        user_balance = self.balanceOf[user]
        if _claim and _receiver == ZERO_ADDRESS:
            # if receiver is not explicitly declared, check if a default receiver is set
            receiver = self.rewards_receiver[user]
            if receiver == ZERO_ADDRESS:
                # if no default receiver is set, direct claims to the user
                receiver = user

    reward_count: uint256 = self.reward_count
    for i in range(MAX_REWARDS):
        if i == reward_count:
            break
        token: address = self.reward_tokens[i]
        self._checkpoint_reward(user, token, _total_supply, user_balance, _claim, receiver)

@view
@external
def claimed_reward(_addr: address, _token: address) -> uint256:
    """
    @notice Get the number of already-claimed reward tokens for a user
    @param _addr Account to get reward amount for
    @param _token Token to get reward amount for
    @return uint256 Total amount of `_token` already claimed by `_addr`
    """
    return self.claim_data[_addr][_token] % 2**128


@view
@external
def claimable_reward(_user: address, _reward_token: address) -> uint256:
    """
    @notice Get the number of claimable reward tokens for a user
    @param _user Account to get reward amount for
    @param _reward_token Token to get reward amount for
    @return uint256 Claimable reward token amount
    """
    if _user == self:
        return 0
    integral: uint256 = self.reward_data[_reward_token].integral
    total_supply: uint256 = self._earning_supply()
    user_balance: uint256 = self.balanceOf[_user]
    if total_supply != 0:
        last_update: uint256 = min(block.timestamp, self.reward_data[_reward_token].period_finish)
        duration: uint256 = last_update - self.reward_data[_reward_token].last_update
        integral += (duration * self.reward_data[_reward_token].rate * 10**18 / total_supply)

    integral_for: uint256 = self.reward_integral_for[_reward_token][_user]
    new_claimable: uint256 = user_balance * (integral - integral_for) / 10**18

    return shift(self.claim_data[_user][_reward_token], -128) + new_claimable


@external
def set_rewards_receiver(_receiver: address):
    """
    @notice Set the default reward receiver for the caller.
    @dev When set to ZERO_ADDRESS, rewards are sent to the caller
    @param _receiver Receiver address for any rewards claimed via `claim_rewards`
    """
    self.rewards_receiver[msg.sender] = _receiver


@internal
def _mint_receipt(receiver: address, amount: uint256):
    self.totalSupply += amount
    self.balanceOf[receiver] += amount
    log Transfer(ZERO_ADDRESS, receiver, amount)

@external
@nonreentrant('lock')
def claim_rewards(_addr: address = msg.sender, _receiver: address = ZERO_ADDRESS):
    """
    @notice Claim available reward tokens for `_addr`
    @param _addr Address to claim for
    @param _receiver Address to transfer rewards to - if set to
                     ZERO_ADDRESS, uses the default reward receiver
                     for the caller
    """
    if _receiver != ZERO_ADDRESS:
        assert _addr == msg.sender  # dev: cannot redirect when claiming for another user
    self._checkpoint_rewards(_addr, self._earning_supply(), True, _receiver)
    amount: uint256 = WantOwedLedger(self.want_ledger).consume(_addr)
    if amount != 0:
        self.balanceOf[self] -= amount
        self.balanceOf[_addr] += amount
        log Transfer(self, _addr, amount)
        log WantClaimed(_addr, amount)


@external
@nonreentrant('lock')
def claim_rewards_for(_addr: address, _receiver: address):
    """
    @notice Claim available reward tokens for `_addr`
    @param _addr Address to claim for
    @param _receiver Address to transfer rewards to - if set to
                     ZERO_ADDRESS, uses the default reward receiver
                     for the caller
    """
    assert self.claimer == msg.sender  # dev: only the claim contract can claim for other 
    if _receiver != _addr:
        assert _receiver == self.claimer # dev: if the receiver is not the user it needs to be the claimer
    self._checkpoint_rewards(_addr, self._earning_supply(), True, _receiver)


@external
@nonreentrant('lock')
def deposit(_value: uint256, _addr: address = msg.sender, _claim_rewards: bool = False):
    """
    @notice Deposit `_value` LP tokens
    @dev Depositting also claims pending reward tokens
    @param _value Number of tokens to deposit
    @param _addr Address to deposit for
    """
    total_supply: uint256 = self.totalSupply

    if _value != 0:
        is_rewards: bool = self.reward_count != 0
        if is_rewards:
            self._checkpoint_rewards(_addr, total_supply - self.balanceOf[self], _claim_rewards, ZERO_ADDRESS)

        total_supply += _value
        new_balance: uint256 = self.balanceOf[_addr] + _value
        self.balanceOf[_addr] = new_balance
        self.totalSupply = total_supply


        assert ERC20(self.staking_token).transferFrom(msg.sender, self, _value)
        BoostHub(self.boost_hub).deposit(self.pid, _value)

    log Deposit(_addr, _value)
    log Transfer(ZERO_ADDRESS, _addr, _value)


@external
@nonreentrant('lock')
def withdraw(_value: uint256, _claim_rewards: bool = False):
    """
    @notice Withdraw `_value` LP tokens
    @dev Withdrawing also claims pending reward tokens
    @param _value Number of tokens to withdraw
    """
    total_supply: uint256 = self.totalSupply

    if _value != 0:
        is_rewards: bool = self.reward_count != 0
        if is_rewards:
            self._checkpoint_rewards(msg.sender, total_supply - self.balanceOf[self], _claim_rewards, ZERO_ADDRESS)

        total_supply -= _value
        new_balance: uint256 = self.balanceOf[msg.sender] - _value
        self.balanceOf[msg.sender] = new_balance
        self.totalSupply = total_supply


        BoostHub(self.boost_hub).withdraw(self.pid, _value)
        assert ERC20(self.staking_token).transfer(msg.sender, _value)

    log Withdraw(msg.sender, _value)
    log Transfer(msg.sender, ZERO_ADDRESS, _value)


@internal
def _transfer(_from: address, _to: address, _value: uint256):
    total_supply: uint256 = self._earning_supply()

    if _value != 0:
        is_rewards: bool = self.reward_count != 0
        if is_rewards:
            self._checkpoint_rewards(_from, total_supply, False, ZERO_ADDRESS)
        new_balance: uint256 = self.balanceOf[_from] - _value
        self.balanceOf[_from] = new_balance

        if is_rewards:
            self._checkpoint_rewards(_to, total_supply, False, ZERO_ADDRESS)
        new_balance = self.balanceOf[_to] + _value
        self.balanceOf[_to] = new_balance

    log Transfer(_from, _to, _value)


@external
@nonreentrant('lock')
def transfer(_to : address, _value : uint256) -> bool:
    """
    @notice Transfer token for a specified address
    @dev Transferring claims pending reward tokens for the sender and receiver
    @param _to The address to transfer to.
    @param _value The amount to be transferred.
    """
    self._transfer(msg.sender, _to, _value)

    return True


@external
@nonreentrant('lock')
def transferFrom(_from : address, _to : address, _value : uint256) -> bool:
    """
     @notice Transfer tokens from one address to another.
     @dev Transferring claims pending reward tokens for the sender and receiver
     @param _from address The address which you want to send tokens from
     @param _to address The address which you want to transfer to
     @param _value uint256 the amount of tokens to be transferred
    """
    _allowance: uint256 = self.allowance[_from][msg.sender]
    if _allowance != MAX_UINT256:
        self.allowance[_from][msg.sender] = _allowance - _value

    self._transfer(_from, _to, _value)

    return True


@external
def approve(_spender : address, _value : uint256) -> bool:
    """
    @notice Approve the passed address to transfer the specified amount of
            tokens on behalf of msg.sender
    @dev Beware that changing an allowance via this method brings the risk
         that someone may use both the old and new allowance by unfortunate
         transaction ordering. This may be mitigated with the use of
         {incraseAllowance} and {decreaseAllowance}.
         https://github.com/ethereum/EIPs/issues/20#issuecomment-263524729
    @param _spender The address which will transfer the funds
    @param _value The amount of tokens that may be transferred
    @return bool success
    """
    self.allowance[msg.sender][_spender] = _value
    log Approval(msg.sender, _spender, _value)

    return True


@external
def increaseAllowance(_spender: address, _added_value: uint256) -> bool:
    """
    @notice Increase the allowance granted to `_spender` by the caller
    @dev This is alternative to {approve} that can be used as a mitigation for
         the potential race condition
    @param _spender The address which will transfer the funds
    @param _added_value The amount of to increase the allowance
    @return bool success
    """
    allowance: uint256 = self.allowance[msg.sender][_spender] + _added_value
    self.allowance[msg.sender][_spender] = allowance

    log Approval(msg.sender, _spender, allowance)

    return True


@external
def decreaseAllowance(_spender: address, _subtracted_value: uint256) -> bool:
    """
    @notice Decrease the allowance granted to `_spender` by the caller
    @dev This is alternative to {approve} that can be used as a mitigation for
         the potential race condition
    @param _spender The address which will transfer the funds
    @param _subtracted_value The amount of to decrease the allowance
    @return bool success
    """
    allowance: uint256 = self.allowance[msg.sender][_spender] - _subtracted_value
    self.allowance[msg.sender][_spender] = allowance

    log Approval(msg.sender, _spender, allowance)

    return True

@external
def add_reward(_reward_token: address, _distributor: address):
    """
    @notice Set the active reward contract
    """
    assert msg.sender == self.admin  # dev: only owner
    assert _reward_token != ZERO_ADDRESS
    assert _reward_token != self.staking_token

    reward_count: uint256 = self.reward_count
    assert reward_count < MAX_REWARDS
    assert self.reward_data[_reward_token].distributor == ZERO_ADDRESS

    self.reward_data[_reward_token].distributor = _distributor
    self.reward_tokens[reward_count] = _reward_token
    self.reward_count = reward_count + 1

@external
def set_reward_distributor(_reward_token: address, _distributor: address):
    current_distributor: address = self.reward_data[_reward_token].distributor

    assert msg.sender == current_distributor or msg.sender == self.admin
    assert current_distributor != ZERO_ADDRESS
    assert _distributor != ZERO_ADDRESS

    self.reward_data[_reward_token].distributor = _distributor

@external
def set_claimer(_claimer: address):
    assert msg.sender == self.admin
    assert _claimer != ZERO_ADDRESS

    self.claimer = _claimer

@internal
def _fund(_reward_token: address) -> uint256:
    held: uint256 = ERC20(_reward_token).balanceOf(self)
    _amount: uint256 = held - self.accounted_ordinary[_reward_token]
    if _amount == 0:
        return 0
    self._checkpoint_reward(ZERO_ADDRESS, _reward_token, self._earning_supply(), 0, False, ZERO_ADDRESS)
    fee: uint256 = _amount * self.standard_bps / 10000
    if fee != 0:
        response: Bytes[32] = raw_call(
            _reward_token,
            concat(method_id("transfer(address,uint256)"), convert(self.admin, bytes32), convert(fee, bytes32)),
            max_outsize=32,
        )
        if len(response) != 0:
            assert convert(response, bool)
    self.accounted_ordinary[_reward_token] = held - fee
    net: uint256 = _amount - fee
    period_finish: uint256 = self.reward_data[_reward_token].period_finish
    if block.timestamp >= period_finish:
        self.reward_data[_reward_token].rate = net / STREAM_DURATION
    else:
        remaining: uint256 = period_finish - block.timestamp
        leftover: uint256 = remaining * self.reward_data[_reward_token].rate
        self.reward_data[_reward_token].rate = (net + leftover) / STREAM_DURATION

    self.reward_data[_reward_token].last_update = block.timestamp
    self.reward_data[_reward_token].period_finish = block.timestamp + STREAM_DURATION

    log RewardDataUpdate(_reward_token, net)
    return _amount

@external
@nonreentrant("lock")
def deposit_reward_token(_reward_token: address, _amount: uint256):
    assert msg.sender == self.reward_data[_reward_token].distributor

    response: Bytes[32] = raw_call(
        _reward_token,
        concat(
            method_id("transferFrom(address,address,uint256)"),
            convert(msg.sender, bytes32),
            convert(self, bytes32),
            convert(_amount, bytes32),
        ),
        max_outsize=32,
    )
    if len(response) != 0:
        assert convert(response, bool)
    self._fund(_reward_token)

@external
def commit_transfer_ownership(addr: address):
    """
    @notice Transfer ownership of Gauge to `addr`
    @param addr Address to have ownership transferred to
    """
    assert msg.sender == self.admin  # dev: admin only
    assert addr != ZERO_ADDRESS  # dev: future admin cannot be the 0 address

    self.future_admin = addr
    log CommitOwnership(addr)


@external
def accept_transfer_ownership():
    """
    @notice Accept a pending ownership transfer
    """
    _admin: address = self.future_admin
    assert msg.sender == _admin  # dev: future admin only

    self.admin = _admin
    log ApplyOwnership(_admin)
@view
@external
def lp_token() -> address:
    return self.staking_token

@view
@external
def total_staked() -> uint256:
    return self.totalSupply

@view
@external
def fee_receiver() -> address:
    return self.admin

@external
@nonreentrant("lock")
def set_harvest_settings(standard_bps: uint256, want_bps: uint256, minimum_token: address, minimum: uint256):
    assert msg.sender == self.admin
    assert standard_bps <= 1000 and want_bps <= 2500
    if minimum != 0:
        assert self.reward_data[minimum_token].distributor != ZERO_ADDRESS
    self.standard_bps = standard_bps
    self.want_bps = want_bps
    self.minimum_token = minimum_token
    self.minimum_reward = minimum
    log HarvestSettings(standard_bps, want_bps, minimum_token, minimum)

@internal
def _start_streams(gated: bool):
    count: uint256 = self.reward_count
    minimum: uint256 = self.minimum_reward
    reference: address = self.minimum_token
    qualified: bool = False
    for i in range(MAX_REWARDS):
        if i == count:
            break
        token: address = self.reward_tokens[i]
        gross: uint256 = self._fund(token)
        if gross != 0:
            if minimum == 0 or (token == reference and gross >= minimum):
                qualified = True
    assert not gated or qualified

@external
@nonreentrant("lock")
def settle_handoff():
    assert msg.sender == self.boost_hub
    self._start_streams(False)

@external
@nonreentrant("lock")
def set_claim_bounty(bps: uint256, raw_cap: uint256):
    assert msg.sender == self.admin and bps <= 150 and raw_cap <= claim_bounty_hard_cap
    self.claim_bounty_bps = bps
    self.claim_bounty_cap = raw_cap
    log ClaimBountySettings(bps, raw_cap)

@internal
def _release_escrow(receiver: address, amount: uint256):
    if amount != 0:
        self._checkpoint_rewards(receiver, self._earning_supply(), False, ZERO_ADDRESS)
        self.balanceOf[self] -= amount
        self.balanceOf[receiver] += amount
        log Transfer(self, receiver, amount)

@external
@nonreentrant("lock")
def harvest(merkl: bool, claim_proof: Bytes[8192], acceptedBatch: Bytes[16384]):
    if len(acceptedBatch) != 0:
        paid_fee: uint256 = 0
        fee_receiver: address = ZERO_ADDRESS
        paid_bounty: uint256 = 0
        approval_caller: address = ZERO_ADDRESS
        applied_period: uint256 = 0
        paid_fee, fee_receiver, paid_bounty, approval_caller, applied_period = WantOwedLedger(self.want_ledger).applyBatch(acceptedBatch)
        if self.fundedWant[applied_period] != 0:
            self.fundedWant[applied_period] = 0
            self.fundedAt[applied_period] = 0
            self.fundingBounty[applied_period] = 0
        if fee_receiver == approval_caller:
            self._release_escrow(fee_receiver, paid_fee + paid_bounty)
        else:
            self._release_escrow(fee_receiver, paid_fee)
            self._release_escrow(approval_caller, paid_bounty)
        if paid_bounty != 0:
            log LedgerApprovalBounty(approval_caller, applied_period, paid_bounty)
        if len(claim_proof) == 0:
            return
    proofed: bool = len(claim_proof) != 0
    hub: address = self.boost_hub
    pid: uint256 = self.pid
    want: address = self.staking_token
    want_before: uint256 = 0
    distribution: uint256 = 0
    expected: uint256 = 0
    key: bytes32 = empty(bytes32)
    if proofed:
        source: address = BoostHub(hub).rewardDistributor()
        root_or_update: bytes32 = empty(bytes32)
        if merkl:
            root_or_update = convert(IndexedDistributor(source).update(want), bytes32)
        else:
            root_or_update = CumulativeDistributor(source).root()
        key = keccak256(_abi_encode(source, want, merkl, root_or_update))
        distribution, expected = WantOwedLedger(self.want_ledger).fundingInfo(key)
        assert self.fundedWant[distribution] == 0
        want_before = ERC20(want).balanceOf(self)
    else:
        threshold: uint256 = self.minimum_reward
        if threshold != 0:
            token: address = self.minimum_token
            arrived: uint256 = ERC20(token).balanceOf(self) - self.accounted_ordinary[token]
            if arrived < threshold:
                assert BoostHub(hub).pendingGaugeReward(pid, token) >= threshold - arrived

    tokens: DynArray[address, 1] = []
    amounts: DynArray[uint256, 1] = []
    tokens, amounts = BoostHub(hub).harvestToDepositor(pid, merkl, claim_proof)
    self._start_streams(not proofed)
    if proofed:
        assert len(tokens) == 1 and len(amounts) == 1 and tokens[0] == want
        reported: uint256 = amounts[0]
        assert reported == expected and ERC20(want).balanceOf(self) - want_before == reported
        bounty: uint256 = reported * self.claim_bounty_bps / 10000
        bounty = min(bounty, self.claim_bounty_cap)
        restaked: uint256 = reported - bounty
        BoostHub(hub).deposit(pid, restaked)
        self._mint_receipt(self, restaked)
        self.fundedWant[distribution] = reported
        self.fundedAt[distribution] = block.timestamp
        if bounty != 0:
            self.fundingBounty[distribution] = bounty
            assert ERC20(want).transfer(msg.sender, bounty)
            log ClaimBounty(msg.sender, distribution, bounty)
        next_digest: bytes32 = keccak256(_abi_encode(self.funding_digest, distribution, key, reported, bounty, block.number, block.timestamp))
        self.funding_digest = next_digest
        log Harvested(reported, distribution, next_digest)
    else:
        assert len(tokens) == 0 and len(amounts) == 0
        log Harvested(0, 0, empty(bytes32))

@external
@nonreentrant("lock")
def updateLedger(publicBool: bool, provedBalances: Bytes[16384], zkProof: Bytes[1024], coveredFrom: uint256, coveredThrough: uint256):
    # Preserve the existing keeper selector. Its old 32-byte public mode is retired.
    assert not publicBool
    self._stageLedger(False, provedBalances, zkProof, coveredFrom, coveredThrough, 0)

@external
@nonreentrant("lock")
def updateLedgerAnchored(provedBalances: Bytes[16384], zkProof: Bytes[1024], coveredFrom: uint256, coveredThrough: uint256, terminalBlock: uint256):
    self._stageLedger(True, provedBalances, zkProof, coveredFrom, coveredThrough, terminalBlock)

@internal
def _stageLedger(publicBool: bool, provedBalances: Bytes[16384], zkProof: Bytes[1024], coveredFrom: uint256, coveredThrough: uint256, terminalBlock: uint256):
    commitment: bytes32 = empty(bytes32)
    ledger: address = self.want_ledger
    distribution: uint256 = 0
    _start: uint256 = 0
    _end: uint256 = 0
    _accept: uint256 = 0
    distribution, _start, _end, _accept = WantOwedLedger(ledger).nextLedgerPeriod()
    gross: uint256 = self.fundedWant[distribution]
    key: bytes32 = empty(bytes32)
    expected: uint256 = 0
    confirmed_empty: bool = False
    key, expected, confirmed_empty = WantOwedLedger(ledger).distributionTerms(distribution)
    fee_receiver: address = self.admin
    fee: uint256 = gross * self.want_bps / 10000
    bounty: uint256 = self.fundingBounty[distribution]
    if publicBool:
        vkey: bytes32 = self.program_vkey
        assert vkey != empty(bytes32) and len(zkProof) != 0
        assert gross != 0 and gross == expected and key != empty(bytes32) and coveredThrough >= self.fundedAt[distribution]
        window_digest: bytes32 = WantOwedLedger(ledger).publicWindowDigest(coveredFrom, coveredThrough)
        commitment = keccak256(_abi_encode(chain.id, self, ledger, self.fundedAt[distribution], window_digest, key, gross, bounty, fee, fee_receiver, keccak256(provedBalances)))
        # The current application semantics cover fresh staking and first funding only.
        assert chain.id == 1 and distribution == 1
        assert self.receipt_origin_parent != empty(bytes32)
        assert terminalBlock > self.receipt_origin_parent_height and terminalBlock < block.number
        assert block.number - terminalBlock <= EXECUTION_HISTORY_WINDOW
        terminal_hash: bytes32 = empty(bytes32)
        if block.number - terminalBlock <= 256:
            terminal_hash = blockhash(terminalBlock)
        else:
            terminal_raw: Bytes[32] = raw_call(EXECUTION_HISTORY, _abi_encode(terminalBlock), max_outsize=32, is_static_call=True)
            assert len(terminal_raw) == 32
            terminal_hash = convert(terminal_raw, bytes32)
        assert terminal_hash != empty(bytes32)
        SP1Verifier(SP1_VERIFIER).verifyProof(vkey, _abi_encode(commitment, terminal_hash, self.receipt_origin_parent, self.receipt_origin_parent_height), zkProof)
    else:
        assert msg.sender == self.keeper and len(zkProof) == 0 and coveredFrom == 0 and coveredThrough == 0
        # A zero-credit empty period can be explicitly closed only when no funded distribution was recorded.
        assert (gross != 0 and gross == expected) or (gross == 0 and confirmed_empty)
    WantOwedLedger(ledger).stageBatch(provedBalances, gross - bounty, fee, fee_receiver, bounty, msg.sender)
    log LedgerUpdated(publicBool, commitment)

@external
@nonreentrant("lock")
def cancelLastLedgerApproval():
    # Unwind newest-first; doesn't move tokens, change claims or forgive an interval.
    assert msg.sender == self.admin
    WantOwedLedger(self.want_ledger).cancelLastApproval()
