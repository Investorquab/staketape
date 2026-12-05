<p align="center">
  <img src="brand/logo-wordmark-dark.png" alt="Staketape" width="520" />
</p>

<h3 align="center">Market calls you can't take back.</h3>

<p align="center">
  <a href="https://staketapexlayer.vercel.app"><b>Live app</b></a> ·
  <a href="https://www.oklink.com/xlayer/address/0x051fb2fea9384994f66e9a36778f9a7da64fc996">Contract on X Layer</a> ·
  <a href="https://staketapexlayer.vercel.app/#/circuit">Verify the circuit</a> ·
  <a href="AUDIT.md">Security audit</a>
</p>

Staketape lets anyone seal a market call on X Layer with OKB behind it. The claim stays hidden
until its open time, so it can't be changed or quietly deleted. When it's due, the contract
reads the number from the chain and **TapeOut circuit #9**, a 226-gate NAND circuit, decides
whether the call held. Right, and the stake comes back. Wrong or never revealed, and it burns.
Every call stays on the caller's public record.

Built for **X Layer TapeOut Accelerate** (Build X Series). Live on X Layer mainnet.

---

## Contents

- [The problem](#the-problem)
- [How it works](#how-it-works)
- [Live proof](#live-proof)
- [TapeOut on X Layer](#tapeout-on-x-layer)
- [Who it is for](#who-it-is-for)
- [Revenue model](#revenue-model)
- [Architecture](#architecture)
- [The contract](#the-contract)
- [The verdict circuit](#the-verdict-circuit)
- [Security](#security)
- [Using the SDK](#using-the-sdk)
- [Run it yourself](#run-it-yourself)
- [Repository layout](#repository-layout)
- [Limitations and roadmap](#limitations-and-roadmap)

## The problem

Anyone selling crypto calls can show a perfect history. Screenshots get cropped, tweets get
deleted, losing calls disappear, and "verified" track records live on a server the seller
controls. A follower deciding whom to pay can't tell skill from survivorship.

What a record needs to be worth something:

1. **Committed before the outcome.** The call must exist, unchangeable, before anyone knows the answer.
2. **Complete.** Losing calls can't be hidden.
3. **Judged by nobody.** No seller, platform or oracle operator decides who was right.
4. **Costly to spam.** A call should cost something, so the record is worth reading.

Staketape gives each of these a mechanism on chain.

## How it works

```
 SEAL                      REVEAL                         JUDGE
 hash(claim, salt)  ──►    claim + salt published   ──►   contract reads the number
 + OKB stake               checked against the hash       TapeOut circuit #9 answers a >= b
 claim hidden              48 hours from open time        Held: stake back. Failed: burned.
```

1. **Seal.** The caller picks a number that lives on X Layer (a token supply, a balance, the
   number of TapeOut processors), a rule ("at least 482"), a measurement time and a stake. Only
   `keccak256(chain, contract, caller, claim, salt)` goes on chain, with the stake. Nobody can
   read the claim, and the caller can't change it.
2. **Reveal.** From the open time the caller has 48 hours to publish the claim and salt. The
   contract checks them against the hash. A call that is never revealed can be marked as
   forfeited by anyone, and its stake burns, so hiding a bad call costs as much as losing it.
3. **Judge.** After the measurement time, anyone presses Judge. The contract reads the metric
   with a gas-capped `staticcall`, packs the value and the threshold into 64 bits and asks
   TapeOut circuit #9. Output 1: the call held and the stake can be withdrawn. Output 0: the
   call failed and the stake burns. The verdict must be recorded within 3 hours of the
   measurement time; after that a call can only count as failed, so nobody gains by waiting for
   the number to move.

Outcomes and what they do to the record:

| Outcome            | Stake                        | Record            |
| ------------------ | ---------------------------- | ----------------- |
| Held               | Returned to the caller       | +1 held           |
| Failed             | Burned (sent to `0x...dEaD`) | +1 failed         |
| Never revealed     | Burned                       | +1 never revealed |
| Void (unjudgeable) | Returned, counts for nothing | +1 void           |

The board ranks callers by the Wilson lower bound of their accuracy, counting never-revealed
calls as failures, so a single lucky call does not top it.

## Live proof

Everything below is on X Layer mainnet and readable without a wallet. The board at
[staketapexlayer.vercel.app/#/board](https://staketapexlayer.vercel.app/#/board) is the real
contract, open to everyone; the two addresses tagged "demo" belong to the Staketape team, who
made these calls with real OKB to show every outcome.

| Call | Claim                                             | Caller        | Outcome                      | Evidence                                                                                                                                                                                                                                                                                                                                     |
| ---- | ------------------------------------------------- | ------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #2   | USDT supply on X Layer at least 3,000,000         | team          | Held                         | [judged](https://www.oklink.com/xlayer/tx/0x07fc08a96b5679aa77fdbb19e54d0a882360725a28c647204d338abeb0c4acb0)                                                                                                                                                                                                                                |
| #3   | WOKB supply at most 250,000 (wrong on purpose)    | team          | Failed, stake burned         | [judged](https://www.oklink.com/xlayer/tx/0x3269f9fecb964ada356b82afb41ed6437b2d49572fa2228d03705c80717ed765), [burn](https://www.oklink.com/xlayer/tx/0x3f34a5b40ef0380e5dd645131b1ca25857e72e9b9d743968990970fa8d3889b8)                                                                                                                   |
| #4   | Sealed, never revealed on purpose                 | team          | Never revealed, stake burned | [sealed](https://www.oklink.com/xlayer/tx/0xb743eb2c2dfd8ce181f23bda110338e737e3434cef70f990c86681d09908e135), [forfeited](https://www.oklink.com/xlayer/tx/0xbd5a49dae39e4c8f7c0c280033434af2d72be0eb0fb6f1c7089541fe3f4a52e0), [burn](https://www.oklink.com/xlayer/tx/0x3e8dc8c08cfd035826860a4a6c177b23e4cc9a66e33e83f7c5a5b51df830956c) |
| #5   | TapeOut processors at least 480 (479 when sealed) | demo caller B | Held, measured 481           | [judged](https://www.oklink.com/xlayer/tx/0x9b6b36a6a814a5315bf64655bd7f1eaddca3ddc53e0f6d958c666d6581d1879a)                                                                                                                                                                                                                                |
| #6   | USDC supply at least 750,000                      | demo caller B | Held                         | [judged](https://www.oklink.com/xlayer/tx/0xb998a1bdf4eec84deae57f4ec6d5cc23db4a9c4fbd1824179e495daac31b9ebd)                                                                                                                                                                                                                                |
| #7   | WETH supply at least 300                          | demo caller B | Held                         | [judged](https://www.oklink.com/xlayer/tx/0xc50f0cdb2f5012caea4c8090f37f02c5be81b1fa00be440d22fd76cc6d45fe6b)                                                                                                                                                                                                                                |
| #0   | TapeOut processors at least 482                   | team          | Held, measured 485           | [sealed](https://www.oklink.com/xlayer/tx/0xff111ef91c60734204c891f6fdd4c698eeb63fca13ef15fd13b3d3d01d6f47f8), [judged](https://www.oklink.com/xlayer/tx/0x8f5362d54e355a645a4281dbf501964fc493d0d79075a832198fb3a56c679132)                                                                                                                 |
| #1   | WETH supply at most 330                           | team          | Held, measured about 308     | [sealed](https://www.oklink.com/xlayer/tx/0xc6b6f316f1b60737d41f728d27fe3dba84c8552a3aa1205406fd2c03c16a70b8), [judged](https://www.oklink.com/xlayer/tx/0xfec47618dd8327fd1db1a20c5ec50c97890f184f5a152ca560490fb306b538ac)                                                                                                                 |

Every call page in the app shows what the circuit saw, bit by bit, the value of the metric when
the call was sealed, the value when it was judged, links to the sealing and judging
transactions, and a button that asks the live circuit again for free.

## TapeOut on X Layer

| What                    | Value                                                                                                                            |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| TapeOut processor       | `0x73153e5fd2Acac604D49d6ca9fea27b750718F22` (factory processor #101)                                                            |
| Verdict circuit         | Circuit ID **9**: 226 NAND gates, 64 inputs, 1 output, no state                                                                  |
| Tape-out transaction    | [`0x8ad92cb1…aaff`](https://www.oklink.com/xlayer/tx/0x8ad92cb1a83bc3425e7b056100673cf4e4a1dd50cbf10ac59cf94683fb3baaff)         |
| Netlist hash            | `0x5b297f171a29b6fa074e4b964aa2ae4d14725c9b78e21704c2740390084da772`                                                             |
| Staketape contract (v2) | [`0x051fb2fea9384994f66e9a36778f9a7da64fc996`](https://www.oklink.com/xlayer/address/0x051fb2fea9384994f66e9a36778f9a7da64fc996) |
| Deploy transaction      | [`0x6ade49c5…8f49`](https://www.oklink.com/xlayer/tx/0x6ade49c572d7312e0c6e825e6209a324c5614c3ba317ecdaf178cc7809218f49)         |
| TapeOut factory         | `0x1f09DAeFA827f02CBb40967cc91b259763760761`                                                                                     |
| Chain                   | X Layer mainnet, chain ID 196                                                                                                    |

How Staketape uses TapeOut:

- **TapeCode-style circuit design.** We wrote our own compiler (`packages/core`) that turns a
  32-bit `a >= b` rule into NAND gates in the TAP-02 netlist format, then taped it out on
  processor #101.
- **On-chain evaluation.** Every verdict is a call to the processor's `eval`. Nothing about the
  outcome is computed by Staketape's own code.
- **On-chain binding.** The constructor accepts only a processor listed by the TapeOut factory,
  only a circuit with exactly one output and no latches, and only the netlist whose `keccak256`
  matches the published hash. Staketape can never point at another circuit.
- **TAP-12 compatibility.** `packages/core` implements TAP-12 sealed commitments and verdicts
  over TapeSend, checked against the spec's worked examples, so calls can move into TapeSend
  envelopes when sending them is affordable.

## Who it is for

- **Analysts and signal sellers** who want a record that proves itself, so they can charge for
  their calls.
- **Followers and subscribers** deciding whom to trust with their money.
- **Trading agents.** An AI agent's claims are only worth something with a record nobody can
  edit, including the agent's operator.
- **Platforms** (signal groups, copy-trading apps, agent marketplaces) that want to show a
  verified record next to a name.

**How we reach them.** Signal sellers already live on X and Telegram, so a Staketape record is
built to be shared: every call and caller has a public link and a status anyone can check
without a wallet. We start with X Layer and OKX communities, where the metrics (token supplies,
balances, TapeOut activity) are native, and with agent builders who need a credibility layer.

## Revenue model

1. **Paid early access (main).** A caller sells their sealed calls before the open time.
   Subscribers receive the claim and salt privately and check them against the hash on X Layer,
   so they know it is exactly the call that will be judged in public. Staketape takes 10% of
   subscription payments, settled on chain.
2. **Verified record badge and API** for platforms that want to show Staketape records, priced
   per platform.
3. **Featured calls** on the public board for callers with strong records.

The core protocol stays free and has no fee switch. The contract can't take a cut of stakes,
which is the point of a record nobody controls.

**Why people pay.** A seller with a provable record can charge more than one with screenshots.
A subscriber pays because the call arrives early with proof it was not edited after the fact.
The stake makes every call cost something, so the record is worth reading.

Status: the protocol, app and records are live. Paid early access is the next build and is
labelled "Coming next" in the app.

## Architecture

```
            ┌──────────────────────────── X Layer mainnet ────────────────────────────┐
            │                                                                          │
 Browser ───┼──► Staketape.sol ──staticcall──► metric (token supply, balance, ...)     │
 (React,    │        │                                                                 │
  viem,     │        └──eval(9, a‖b)──► TapeOut processor #101 ──► circuit #9 (226 NAND)│
  wallet)   │                                                                          │
            └──────────────────────────────────────────────────────────────────────────┘
```

There is no backend. The app reads X Layer directly through its public RPC (with multicall for
the board), sends transactions from the user's wallet, and keeps each call's secret salt in the
browser with a downloadable backup. The site is static, hosted on Vercel with a strict
Content-Security-Policy.

## The contract

`packages/contracts/contracts/Staketape.sol`, Solidity 0.8.28, no owner, no upgrade, no fee.

| Function                                                     | Who                  | What it does                                                      |
| ------------------------------------------------------------ | -------------------- | ----------------------------------------------------------------- |
| `commit(hash, openTime)` payable                             | caller               | Seals a call and locks `msg.value` as the stake                   |
| `reveal(id, claim, salt)`                                    | anyone with the salt | Publishes the claim between `openTime` and `openTime + grace`     |
| `resolve(id)`                                                | anyone               | Measures and judges, from `claim.at`; late verdicts can only miss |
| `forfeit(id)`                                                | anyone               | Burns the stake of a call not revealed in time                    |
| `withdraw()`                                                 | caller               | Pulls returned stakes                                             |
| `withdrawBurned()`                                           | anyone               | Sends burned stakes to `0x...dEaD`                                |
| `hashClaim`, `getCall`, `getClaim`, `records`, `resolutions` | view                 | Everything the app shows                                          |

A claim is `{ target, data, shift, atMost, threshold, at }`: read `target` with `data`, shift
the `uint256` result right by `shift`, and compare it with `threshold` (`>=` or `<=`) at time
`at`.

Parameters on X Layer: reveal grace 48 hours, judging window 3 hours, metric gas cap 200,000,
furthest horizon 366 days.

## The verdict circuit

One comparator judges every rule.

- **Bit cell.** For each bit, `x = a_i`, `y = NOT b_i`, and a borrow chain
  `c = NAND(t, NAND(c, XOR(x, y)))` with `t = NAND(x, y)`: 7 NAND gates per bit after constant
  folding and structural hashing. 32 bits give 226 gates; the final borrow is `a >= b`.
- **Packing.** Inputs are `a` in bits 0 to 31 and `b` in bits 32 to 63, least significant bit
  first (TAP-02).
- **Any rule, one circuit.** "At most" swaps the operands. "More than" and "less than" become
  `>=` and `<=` against an adjusted bound. Large numbers such as 18-decimal token supplies are
  shifted right so the threshold keeps 24 bits of precision; the app shows the exact effective
  bound.
- **Tested.** Exhaustively at 5 bits and against random 64-bit pairs in `packages/core`, and
  live on X Layer by `packages/contracts/scripts/verify-live.mjs`.

## Security

See [AUDIT.md](AUDIT.md) for the full attack audit. Summary:

- **Fixed before launch of v2:** a caller could wait for the number to move before judging
  (now: late verdicts only miss), and a tight gas limit could starve the metric or circuit to
  void a losing call (now refused).
- **Checked and sound:** commitment binding (hash covers chain, contract and caller), reveal
  front-running, hostile metric contracts, ETH-refusing callers, reentrancy, bounds, no admin.
- **Shown to readers:** calls on numbers the caller controls (their own balance, a custom
  contract) carry a warning, and every call shows the value when it was sealed, so easy calls
  are visible.
- **Trust assumptions:** TapeOut's factory and processor; every verdict can be re-checked free
  with `eval`.
- Not audited by a third party. Stakes are real OKB; use small amounts.

v1 (`0xced63278ea4b8c639d243e99d45766b53cd2fd70`) is retired because of the first finding.

## Using the SDK

`packages/sdk` wraps everything the app does.

```ts
import { createPublicClient, http } from 'viem';
import {
  xlayer,
  readCalls,
  readRecords,
  verifyCircuit,
  PRESETS,
  encodeRule,
  hashClaim,
  newSalt,
} from '@staketape/sdk';

const pub = createPublicClient({ chain: xlayer, transport: http() });

// Every call and record, straight from X Layer.
const calls = await readCalls(pub);
const records = await readRecords(
  pub,
  calls.map((c) => c.caller),
);

// Recompile circuit #9 locally and compare it with the chain.
const { ok } = await verifyCircuit(pub);

// Build a claim: "TapeOut processors will be at least 500".
const metric = PRESETS.find((p) => p.id === 'tapeout-processors')!;
const rule = encodeRule('>=', 500n);
const claim = {
  target: metric.target,
  data: metric.data,
  ...rule,
  at: BigInt(Date.UTC(2026, 11, 20) / 1000),
};
const salt = newSalt();
const hash = hashClaim(
  196,
  '0x051fb2fea9384994f66e9a36778f9a7da64fc996',
  '0xYourAddress',
  claim,
  salt,
);
// commit(hash, openTime) with your stake, keep `salt`, reveal from openTime.
```

Metrics available out of the box: TapeOut processors, Staketape calls, USDT, USDC, WOKB and WETH
supply on X Layer, and the OKB or token balance of any address. Any `uint256` view function
works as a custom metric.

## Run it yourself

Requires Node 20+ and pnpm.

```bash
pnpm install
```

```bash
pnpm check
```

`pnpm check` runs formatting, type checks, all tests (59 circuit, 14 SDK, 23 contract
including 4 attack tests) and builds every package.

Run the app locally:

```bash
pnpm --filter @staketape/web dev
```

Check the live deployment against the published circuit:

```bash
node packages/contracts/scripts/verify-live.mjs
```

Rehearse the whole launch on a fork of X Layer mainnet:

```bash
FORK=1 pnpm --filter @staketape/contracts test
```

Re-render the explainer video on the landing page:

```bash
node apps/web/video/record.mjs
```

## Repository layout

```
packages/core       verdict circuit compiler, TAP-02 netlist evaluator, TAP-12 formats
packages/contracts  Staketape.sol, mocks, tests, attack tests, launch and verification scripts
packages/sdk        chain config, claim hashing, metrics, board reads, verification, demo script
apps/web            the app: landing page, board, call pages, make a call, circuit verifier
apps/web/video      the explainer scene and its frame-by-frame renderer
brand               logo files
AUDIT.md            the attack audit
```

## Limitations and roadmap

- **Metrics are on-chain numbers only.** Prices from oracles are possible as custom metrics,
  but Staketape trusts whatever the target contract returns.
- **One measurement.** A call is judged on the value when it is resolved, within 3 hours of its
  measurement time.
- **Secrets live in the browser.** Losing the salt means the call cannot be revealed; the app
  offers a backup file right after sealing.
- **Next:** paid early access, shareable record cards, TapeSend envelopes for calls (TAP-12),
  and a keeper that judges every call the moment it is due.

## License

MIT. See [LICENSE](LICENSE).
