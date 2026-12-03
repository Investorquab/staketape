// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice The read-only part of a TapeOut processor contract (TAP-02 §6).
interface ITapeOutProcessor {
    function eval(uint256 id, bytes calldata inputs) external view returns (bytes memory);

    function netlist(uint256 id) external view returns (bytes memory);

    function circuitInfo(uint256 id)
        external
        view
        returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount);
}

/// @notice The TapeOut processor factory, used to accept only genuine processors.
interface ITapeOutFactory {
    function isCPU(address cpu) external view returns (bool);
}

/**
 * @title Staketape
 * @notice Staked, sealed market calls with trustless verdicts.
 *
 * A caller commits to a hidden claim and locks a stake. At the open time the claim is
 * revealed. At the claim's measurement time anyone can resolve it: the contract reads a
 * number from any contract on this chain (a `uint256` view call) and feeds it, with the
 * claim's threshold, to ONE fixed TapeOut verdict circuit: an immutable NAND netlist that
 * computes `a >= b`. The circuit is chosen at deployment and its netlist hash is checked
 * on-chain, so anyone can recompile it and confirm the rule. Nobody, including this
 * contract's deployer, decides an outcome.
 *
 * The verdict must be triggered within `judgeWindow` of the measurement time. A call judged
 * later can only count as a miss, so nobody gains by waiting for the number to move.
 *
 * - Hit: the stake becomes withdrawable again.
 * - Miss: the stake is burned.
 * - Not revealed within the grace period: forfeited, the stake is burned.
 * - Undecidable (the metric call fails, the value does not fit the circuit, or the circuit
 *   cannot be evaluated): void, the stake becomes withdrawable again.
 *
 * Every outcome is counted in the caller's public, permanent track record.
 * There is no owner, no admin, no upgrade path and no fee.
 */
contract Staketape {
    // ---------------------------------------------------------------- types

    /// @notice What a call claims. Hashed with a salt at commit time, published at reveal.
    struct Claim {
        address target; // contract whose view function is the metric
        bytes data; // calldata for that view function; must return a uint256
        uint8 shift; // measured value = returned value >> shift (scales big token amounts)
        bool atMost; // false: value >= threshold; true: value <= threshold
        uint256 threshold; // must fit the circuit's operand width
        uint64 at; // measurement time: resolvable from this timestamp on
    }

    enum State {
        None,
        Committed,
        Revealed,
        Hit,
        Miss,
        Forfeited,
        Void
    }

    struct Call {
        address caller;
        uint96 stake;
        uint64 committedAt;
        uint64 openTime;
        State state;
        bytes32 commitHash;
    }

    struct Resolution {
        uint256 measured;
        uint64 measuredAt;
    }

    struct Record {
        uint32 calls;
        uint32 hits;
        uint32 misses;
        uint32 forfeits;
        uint32 voids;
        uint128 staked;
        uint128 burned;
    }

    // ---------------------------------------------------------------- constants

    address public constant BURN = 0x000000000000000000000000000000000000dEaD;
    /// @dev Gas given to the metric view call, so a hostile target cannot eat the transaction.
    uint256 public constant METRIC_GAS = 200_000;
    /// @dev Latest allowed open time and measurement time, relative to the commit.
    uint64 public constant MAX_HORIZON = 366 days;

    ITapeOutFactory public immutable factory;
    /// @notice After the open time, how long the caller has to reveal.
    uint64 public immutable grace;
    /// @notice After the measurement time, how long a Hit can still be recorded.
    uint64 public immutable judgeWindow;
    /// @notice The verdict circuit: a TapeOut circuit computing `a >= b` on two `width`-bit inputs.
    ITapeOutProcessor public immutable processor;
    uint256 public immutable circuitId;
    uint32 public immutable width;
    /// @notice keccak256 of the circuit's netlist, checked at deployment against the processor.
    bytes32 public immutable netlistHash;

    // ---------------------------------------------------------------- storage

    Call[] internal _calls;
    mapping(uint256 => Claim) internal _claims;
    mapping(uint256 => Resolution) public resolutions;
    mapping(address => Record) public records;
    mapping(address => uint256) public withdrawable;

    // ---------------------------------------------------------------- events

    event Committed(
        uint256 indexed id,
        address indexed caller,
        bytes32 commitHash,
        uint64 openTime,
        uint256 stake
    );
    event Revealed(
        uint256 indexed id,
        address indexed target,
        bytes data,
        uint8 shift,
        bool atMost,
        uint256 threshold,
        uint64 at
    );
    event Resolved(uint256 indexed id, State outcome, uint256 measured, uint64 measuredAt);
    event Forfeited(uint256 indexed id);
    event Withdrawn(address indexed to, uint256 amount);

    // ---------------------------------------------------------------- errors

    error BadOpenTime();
    error StakeTooLarge();
    error UnknownCall();
    error WrongState(State state);
    error NotOpenYet();
    error RevealWindowClosed();
    error RevealWindowOpen();
    error HashMismatch();
    error BadMeasurementTime();
    error NotACPU();
    error BadCircuit();
    error BadThreshold();
    error TooEarly();
    error NothingToWithdraw();
    error TransferFailed();
    error OutOfGas();

    constructor(
        ITapeOutFactory factory_,
        uint64 grace_,
        uint64 judgeWindow_,
        ITapeOutProcessor processor_,
        uint256 circuitId_,
        bytes32 netlistHash_
    ) {
        if (!factory_.isCPU(address(processor_))) revert NotACPU();
        (uint32 nIn, uint32 nOut, uint32 nState, ) = processor_.circuitInfo(circuitId_);
        if (nIn == 0 || nIn % 2 != 0 || nIn > 256 || nOut != 1 || nState != 0) revert BadCircuit();
        if (keccak256(processor_.netlist(circuitId_)) != netlistHash_) revert BadCircuit();
        factory = factory_;
        grace = grace_;
        judgeWindow = judgeWindow_;
        processor = processor_;
        circuitId = circuitId_;
        width = nIn / 2;
        netlistHash = netlistHash_;
    }

    // ---------------------------------------------------------------- views

    /// @notice The commitment hash a client must compute (domain-separated by chain and contract).
    function hashClaim(
        address caller,
        Claim calldata c,
        bytes32 salt
    ) public view returns (bytes32) {
        return
            keccak256(
                abi.encode(
                    block.chainid,
                    address(this),
                    caller,
                    c.target,
                    keccak256(c.data),
                    c.shift,
                    c.atMost,
                    c.threshold,
                    c.at,
                    salt
                )
            );
    }

    function callCount() external view returns (uint256) {
        return _calls.length;
    }

    function getCall(uint256 id) external view returns (Call memory) {
        if (id >= _calls.length) revert UnknownCall();
        return _calls[id];
    }

    /// @notice The revealed claim (all zero before reveal).
    function getClaim(uint256 id) external view returns (Claim memory) {
        return _claims[id];
    }

    // ---------------------------------------------------------------- lifecycle

    /// @notice Lock `msg.value` behind a hidden claim that will be revealed from `openTime` on.
    function commit(bytes32 commitHash, uint64 openTime) external payable returns (uint256 id) {
        if (openTime < block.timestamp || openTime > block.timestamp + MAX_HORIZON)
            revert BadOpenTime();
        if (msg.value > type(uint96).max) revert StakeTooLarge();

        id = _calls.length;
        _calls.push(
            Call({
                caller: msg.sender,
                stake: uint96(msg.value),
                committedAt: uint64(block.timestamp),
                openTime: openTime,
                state: State.Committed,
                commitHash: commitHash
            })
        );
        Record storage r = records[msg.sender];
        r.calls += 1;
        r.staked += uint128(msg.value);
        emit Committed(id, msg.sender, commitHash, openTime, msg.value);
    }

    /// @notice Publish the claim. Anyone holding the salt may reveal (e.g. a bot for the caller).
    function reveal(uint256 id, Claim calldata c, bytes32 salt) external {
        Call storage k = _load(id);
        if (k.state != State.Committed) revert WrongState(k.state);
        if (block.timestamp < k.openTime) revert NotOpenYet();
        if (block.timestamp >= uint256(k.openTime) + grace) revert RevealWindowClosed();
        if (hashClaim(k.caller, c, salt) != k.commitHash) revert HashMismatch();
        // A call predicts the future: it must be measured after it was made.
        if (c.at <= k.committedAt || c.at > uint256(k.committedAt) + MAX_HORIZON)
            revert BadMeasurementTime();
        if (c.threshold >> width != 0) revert BadThreshold();

        k.state = State.Revealed;
        _claims[id] = c;
        emit Revealed(id, c.target, c.data, c.shift, c.atMost, c.threshold, c.at);
    }

    /// @notice Measure and judge a revealed claim. Callable by anyone once `at` has passed.
    function resolve(uint256 id) external returns (State outcome) {
        Call storage k = _load(id);
        if (k.state != State.Revealed) revert WrongState(k.state);
        Claim storage c = _claims[id];
        if (block.timestamp < c.at) revert TooEarly();

        (bool known, uint256 raw) = _measure(c.target, c.data);
        uint256 value = raw >> c.shift;
        outcome = State.Void;
        if (known && value >> width == 0) {
            bytes memory inputs = c.atMost
                ? _pack(c.threshold, value, width) // threshold >= value
                : _pack(value, c.threshold, width); // value >= threshold
            uint256 g = gasleft();
            try processor.eval(circuitId, inputs) returns (bytes memory out) {
                if (out.length > 0) outcome = (uint8(out[0]) & 1) == 1 ? State.Hit : State.Miss;
            } catch {
                // A failure that left almost no gas was caused by the caller's gas limit, not by
                // the circuit: refuse it rather than record a Void.
                if (gasleft() <= g / 63) revert OutOfGas();
            }
        }
        // Too late: whoever waited cannot pick the moment a number happens to look right.
        if (outcome == State.Hit && block.timestamp >= uint256(c.at) + judgeWindow)
            outcome = State.Miss;

        k.state = outcome;
        resolutions[id] = Resolution(value, uint64(block.timestamp));
        Record storage r = records[k.caller];
        if (outcome == State.Hit) {
            r.hits += 1;
            withdrawable[k.caller] += k.stake;
        } else if (outcome == State.Miss) {
            r.misses += 1;
            r.burned += k.stake;
            withdrawable[BURN] += k.stake;
        } else {
            r.voids += 1;
            withdrawable[k.caller] += k.stake;
        }
        emit Resolved(id, outcome, value, uint64(block.timestamp));
    }

    /// @notice Mark a call that was never revealed in time. Callable by anyone; burns the stake.
    function forfeit(uint256 id) external {
        Call storage k = _load(id);
        if (k.state != State.Committed) revert WrongState(k.state);
        if (block.timestamp < uint256(k.openTime) + grace) revert RevealWindowOpen();
        k.state = State.Forfeited;
        Record storage r = records[k.caller];
        r.forfeits += 1;
        r.burned += k.stake;
        withdrawable[BURN] += k.stake;
        emit Forfeited(id);
    }

    /// @notice Pull returned stakes. `withdrawBurned` sends burned stakes to the burn address.
    function withdraw() external {
        _payout(msg.sender);
    }

    function withdrawBurned() external {
        _payout(BURN);
    }

    // ---------------------------------------------------------------- internals

    function _load(uint256 id) internal view returns (Call storage) {
        if (id >= _calls.length) revert UnknownCall();
        return _calls[id];
    }

    function _payout(address to) internal {
        uint256 amount = withdrawable[to];
        if (amount == 0) revert NothingToWithdraw();
        withdrawable[to] = 0;
        (bool ok, ) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit Withdrawn(to, amount);
    }

    /// @dev Read the metric with a gas cap. Unknown when the call fails or returns < 32 bytes.
    function _measure(address target, bytes memory data) internal view returns (bool, uint256) {
        // Forward the full cap, so the caller's gas limit cannot make the metric fail.
        if (gasleft() < (METRIC_GAS * 64) / 63 + 5_000) revert OutOfGas();
        (bool ok, bytes memory ret) = target.staticcall{gas: METRIC_GAS}(data);
        if (!ok || ret.length < 32) return (false, 0);
        return (true, abi.decode(ret, (uint256)));
    }

    /// @dev Circuit inputs: `a` in bits 0..w-1, then `b` in bits w..2w-1, LSB first (TAP-02
    /// packing). Both must already fit in `w` bits.
    function _pack(uint256 a, uint256 b, uint32 w) internal pure returns (bytes memory out) {
        out = new bytes((2 * uint256(w) + 7) / 8);
        for (uint256 i = 0; i < w; i++) {
            if ((a >> i) & 1 == 1) out[i >> 3] |= bytes1(uint8(1 << (i & 7)));
            if ((b >> i) & 1 == 1) out[(w + i) >> 3] |= bytes1(uint8(1 << ((w + i) & 7)));
        }
    }
}
