# Staketape security audit

An attack audit of the Staketape contract and web app, done before submission. Each finding
was attacked with a test first, then fixed or documented. The attacks live in
[`packages/contracts/test/attack.test.ts`](packages/contracts/test/attack.test.ts) and run
with the normal test suite.

Scope: `packages/contracts/contracts/Staketape.sol`, the verdict circuit (`packages/core`),
the SDK and the web app (`apps/web`). Out of scope: the TapeOut processor and factory
contracts themselves, which are trusted as described under "Trust assumptions".

## Summary

| #   | Finding                                                   | Severity | Status                                |
| --- | --------------------------------------------------------- | -------- | ------------------------------------- |
| 1   | A caller could wait for the number to move before judging | High     | Fixed in v2                           |
| 2   | Gas starvation could turn a Miss into a refunded Void     | Medium   | Not exploitable in v1, hardened in v2 |
| 3   | A call can read a number its own caller controls          | Medium   | Shown in the app                      |
| 4   | Easy calls can pad a record                               | Low      | Shown in the app                      |
| 5   | Reveal and measurement times in the wrong order           | Low      | Blocked in the app                    |
| 6   | The web app had no security headers                       | Low      | Fixed                                 |
| 7   | Secrets live in the browser                               | Info     | By design, with backups               |

Checked and found sound: commitment binding, reentrancy, reveal front-running, hostile
metric contracts, ETH-refusing callers, arithmetic bounds, and the absence of any admin path.

## Findings

### 1. A caller could wait for the number to move before judging (High, fixed in v2)

`resolve` measures the number at the moment it is called, any time after the claim's
measurement time. Only the caller has a reason to call it, so a caller whose claim is wrong at
the measurement time could simply wait until the number happened to cross the threshold and
judge it then, turning a miss into a hit. The record shows the measurement time, but the
verdict would still read "held".

Fix: v2 adds an immutable `judgeWindow` (3 hours on X Layer). A call judged later than
`at + judgeWindow` can only count as a miss, so waiting never helps. Anyone can judge, so an
honest caller only needs one person, or a bot, to press the button inside the window.
Test: `waiting for the number to move does not turn a miss into a hit`.

### 2. Gas starvation could turn a Miss into a refunded Void (Medium, hardened in v2)

`resolve` reads the metric and evaluates the circuit inside `staticcall` and `try/catch`, and
a failure there records a Void, which refunds the stake. A losing caller could try to send
`resolve` with a gas limit just large enough to finish the transaction but too small for the
inner call, so it fails and the call is voided.

On the v1 deployment this does not work: the real circuit evaluation costs about 585,000 gas,
so after it runs out only about 9,000 gas (1/64) is left, and recording a Void needs roughly
70,000. The transaction reverts instead. That protection depends on the processor's gas
cost, though, so v2 makes it explicit: before the metric call it requires enough gas to
forward the full `METRIC_GAS`, and after a failed evaluation it reverts with `OutOfGas` when
the failure left almost no gas. Tests sweep every gas limit and check the outcome is always
Miss, against both a cheap and a very expensive processor.

### 3. A call can read a number its own caller controls (Medium, shown in the app)

A claim may read any `uint256` view function. If the caller deployed that contract, or the
number is their own balance, they decide the outcome. The contract cannot tell, so the app
does: calls on a custom contract carry a warning, and calls on a balance of the caller's own
address are marked "the caller controls this number". Readers should judge records on known
metrics.

### 4. Easy calls can pad a record (Low, shown in the app)

A caller can seal claims that are already true ("at least 1 processor") to inflate accuracy.
The ranking already discounts short records (Wilson lower bound) and counts unrevealed calls as
failures. The app now also shows the number at the moment the call was sealed, read from X
Layer's history, so a reader can see how far the caller actually predicted.

### 5. Reveal and measurement times in the wrong order (Low, blocked in the app)

The contract allows an open time after the measurement time. Such a call is still sound (the
claim is fixed by its hash), but with the judging window it may become impossible to hit. The
app refuses to seal a call whose reveal opens after its measurement time.

### 6. The web app had no security headers (Low, fixed)

The app signs transactions, so it should not be frameable. `vercel.json` now sends
`Content-Security-Policy` (scripts and connections limited to the app and the X Layer RPC,
`frame-ancestors 'none'`), `X-Content-Type-Options`, `Referrer-Policy` and
`Permissions-Policy`.

### 7. Secrets live in the browser (Info)

The salt that reveals a call is kept in `localStorage`. Losing it means the call cannot be
revealed and the stake burns. The app saves the secret before the transaction is sent and
offers a backup file right after sealing. Leaking it lets someone reveal the claim early to
themselves, not move funds: reveal is only accepted from the open time on, and stakes only
ever return to the caller.

## Checked and sound

- **Commitment binding.** The hash covers chain id, contract address, caller, every claim
  field and a 32-byte salt. A copied hash cannot be revealed by someone else (test:
  `hash binds the caller`), and a claim cannot be changed after sealing.
- **Reveal front-running.** Anyone holding the salt may reveal, by design. A front-runner can
  only publish the same claim for the same caller.
- **Hostile metric contracts.** The metric call is a `staticcall` with a 200,000 gas cap. A
  revert, short return or gas bomb voids the call; none can block or reenter (tests:
  `revert`, `short return`, `gas bomb`).
- **Payments.** Pull payments only, state zeroed before the transfer, so a caller that
  refuses ETH cannot block resolution and reentrancy has nothing to take.
- **Bounds.** Stakes fit `uint96`, thresholds must fit the circuit width, open and measurement
  times are bounded to a year, values too wide for the circuit void the call.
- **No admin.** No owner, no upgrade, no fee switch, no way to move a stake except the
  verdict (test: `has no owner or admin surface`).
- **The circuit.** The constructor checks that the processor is a TapeOut processor, that the
  circuit has the expected shape, and that its netlist hashes to the published one. Anyone can
  recompile it from `packages/core` and compare (the app does this in the browser).

## Trust assumptions

- **TapeOut.** The processor is a TapeOut beacon proxy. Staketape trusts TapeOut's factory to
  list real processors and the processor to evaluate the stored netlist faithfully. Every
  verdict can be re-checked for free with `eval`.
- **Metrics.** A call is only as honest as the number it reads (see finding 3).
- **Burned stakes** go to `0x...dEaD` through `withdrawBurned`, callable by anyone.

## Deployments

- **v2, live:** [`0x051fb2fea9384994f66e9a36778f9a7da64fc996`](https://www.oklink.com/xlayer/address/0x051fb2fea9384994f66e9a36778f9a7da64fc996),
  judging window 3 hours, bound to the same circuit #9. Carries every fix above.
- **v1, retired:** `0xced63278ea4b8c639d243e99d45766b53cd2fd70`, affected by finding 1. Its two
  demo calls stay readable on X Layer and are settled there.
