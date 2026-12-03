# Staketape

**Un-deletable, stake-backed track records for market calls — on X Layer, with TapeOut.**

Analysts, signal-sellers and trading agents **seal a market call on-chain before the outcome is known**, reveal it at expiry, and a public TapeOut **circuit decides hit or miss**. The result is a track record that **can't be edited, deleted, or cherry-picked** — because every sealed call is visible in the author's public outbox, and anyone can rebuild and re-verify the whole record from the chain without trusting a server. Optionally, an author **stakes** behind a call: the circuit's verdict returns the stake on a hit or slashes it to backers on a miss.

> Status: in active development for the X Layer TapeOut Accelerate (Build X Series). This README grows with the build; see `packages/core` for the verified netlist evaluator.

## Why on-chain (the reason to exist)

A server-based "verified track record" can be edited by its operator or can collude with the seller. Staketape can't: it uses TapeOut's **TapeSend** sealed commitments (an author cannot hide a losing call without it showing as `unrevealed`), a **TapeCode** circuit for the verdict (deterministic, free to re-run with `eval`, immutable), and optionally **DeWEB** to serve profiles with every byte verified against the chain.

## Monorepo layout

```
packages/core      netlist evaluator (TAP-02), record logic, verdict compiler  [built]
apps/web           Next.js app: profiles, leaderboard, seal/reveal/stake, proof pages  [wip]
apps/indexer       reads the TapeSend hub, rebuilds records, serves the read API  [wip]
contracts          StakeVault escrow (settled by the verdict circuit)  [wip]
private/           git-ignored: plans, evidence, spikes
```

## Develop

```bash
pnpm install
pnpm check   # prettier + typecheck + tests + build
```

## License

MIT — see [LICENSE](./LICENSE).
