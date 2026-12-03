# Staketape

**Market calls you can't take back.** Seal a call on X Layer with OKB behind it. When it is
due, a TapeOut circuit reads the number from the chain and decides. Right, and the stake comes
back. Wrong or never revealed, and it burns. Every call stays on the caller's public record.

- App: **https://staketapexlayer.vercel.app**
- Built for X Layer TapeOut Accelerate (Build X Series)
- Security audit: [AUDIT.md](AUDIT.md)

## The problem

Anyone selling crypto calls can show a perfect history. Screenshots get cropped, tweets get
deleted, bad calls quietly disappear, and "verified" track records live on a server the seller
controls. Followers have no way to tell skill from survivorship.

## How Staketape works

1. **Seal.** The caller posts a hash of their claim, for example "TapeOut on X Layer will have
   at least 500 processors on 10 December", and locks a stake in OKB. Nobody can read the
   claim, and the caller can't change it.
2. **Reveal.** From the open time the caller has 48 hours to publish the claim. Missing the
   window burns the stake, so hiding a bad call costs as much as losing it.
3. **Judge.** After the measurement time anyone presses "Judge". The contract reads the number
   from X Layer and asks **TapeOut circuit #9**, a 226-gate NAND circuit that computes `a >= b`.
   Its answer is final. No person, including us, decides an outcome.

Every call counts on the record: held, failed, never revealed or void. The board ranks callers
by the lower bound of their accuracy (Wilson score), so one lucky call doesn't top it.

## Who it is for

- **Analysts and signal sellers** who want a record that proves itself, so they can charge for
  their calls.
- **Followers and subscribers** deciding whom to trust with their money.
- **Trading agents.** An AI agent's claims are only worth something with a record nobody can
  edit, including the agent's operator.
- **Platforms** (signal groups, copy-trading, agent marketplaces) that want to show a verified
  record next to a name.

**How we reach them.** Signal sellers already live on X and Telegram, so a Staketape record is
built to be shared: every call and caller has a public link and a status anyone can check
without a wallet. We start with X Layer and OKX communities, where the metrics (token supply,
balances, TapeOut activity) are native, and with agent builders who need a credibility layer.

## Revenue model

1. **Paid early access (main).** A caller can sell their sealed calls before the open time.
   Subscribers get the claim and its salt privately and can check it against the hash on X Layer,
   so they know it is the exact call that will be judged in public later. Staketape takes 10% of
   subscription payments, settled on-chain.
2. **Verified record badge and API** for platforms that want to show Staketape records, priced per
   platform.
3. **Featured calls** on the public board for callers with strong records.

The core protocol stays free and has no fee switch: the contract can't take a cut of stakes,
which is the point of a record nobody controls.

**Why people pay.** A seller with a provable record can charge more than one with screenshots,
and the subscriber pays because the call arrives early with proof that it was not edited after
the fact. The stake makes every call cost something, so the record is worth reading.

## TapeOut on X Layer

| What                    | Where                                                                                                                            |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| TapeOut processor       | `0x73153e5fd2Acac604D49d6ca9fea27b750718F22` (factory processor #101)                                                            |
| Verdict circuit         | Circuit ID **9**, 226 NAND gates, 64 inputs, 1 output                                                                            |
| Tape-out transaction    | [`0x8ad92cb1…`](https://www.oklink.com/xlayer/tx/0x8ad92cb1a83bc3425e7b056100673cf4e4a1dd50cbf10ac59cf94683fb3baaff)             |
| Staketape contract (v2) | [`0x051fb2fea9384994f66e9a36778f9a7da64fc996`](https://www.oklink.com/xlayer/address/0x051fb2fea9384994f66e9a36778f9a7da64fc996) |
| Netlist hash            | `0x5b297f171a29b6fa074e4b964aa2ae4d14725c9b78e21704c2740390084da772`                                                             |

**The circuit.** `packages/core` compiles a 32-bit `a >= b` comparator to NAND gates: a ripple
borrow chain of 7 gates per bit, with constant folding and structural hashing, 226 gates in
total. Staketape's constructor refuses any processor the TapeOut factory does not list, any
circuit of the wrong shape, and any netlist whose hash differs from the published one. Large
numbers such as 18-decimal token balances are scaled by a right shift chosen so the threshold
keeps 24 bits of precision, and "more than" or "less than" rules become `>=` against an
adjusted bound, so one comparator judges every rule.

**Verify it yourself.** The app's [circuit page](https://staketapexlayer.vercel.app/#/circuit)
recompiles the circuit in your browser, compares it byte for byte with the netlist stored on X
Layer and with the hash the contract requires, and lets you ask the live circuit any question.
Every verdict page has "Re-check with the live circuit".

**TapeOut standards.** `packages/core` also implements TAP-12 (sealed commitments and verdicts
over TapeSend) and the TAP-02 netlist format, checked against the specs' worked examples, so
Staketape calls can move to TapeSend envelopes when sending them is affordable.

## What's in the repo

```
packages/core       verdict circuit compiler, TAP-02 netlist evaluator, TAP-12 formats
packages/contracts  Staketape.sol, tests, attack tests, launch and verification scripts
packages/sdk        chain config, claim hashing, metrics, board reads, verification
apps/web            the app (Vite, React), reads X Layer directly, no server
```

There is no backend. The app reads X Layer through its public RPC and sends transactions from
the user's wallet.

## Run it

Requires Node 20+ and pnpm.

```bash
pnpm install
```

```bash
pnpm check
```

`pnpm check` runs formatting, type checks, all tests (circuit, contract, attack and SDK) and
builds. To run the app locally:

```bash
pnpm --filter @staketape/web dev
```

To rehearse the full launch against a fork of X Layer mainnet:

```bash
FORK=1 pnpm --filter @staketape/contracts test
```

## License

MIT. See [LICENSE](LICENSE).
