import { keccak256, parseAbi, toHex, type Address, type Hex, type PublicClient } from 'viem';
import { compileGe, packPair } from '@staketape/core';
import { staketapeAbi } from './abi.js';
import { DEPLOYMENT } from './chain.js';
import type { Claim } from './claim.js';

export const STATE = ['None', 'Committed', 'Revealed', 'Hit', 'Miss', 'Forfeited', 'Void'] as const;
export type StateName = (typeof STATE)[number];

export interface CallView {
  id: number;
  caller: Address;
  stake: bigint;
  committedAt: number;
  openTime: number;
  state: StateName;
  commitHash: Hex;
  claim: Claim | null;
  measured: bigint | null;
  measuredAt: number | null;
}

export interface RecordView {
  caller: Address;
  calls: number;
  hits: number;
  misses: number;
  forfeits: number;
  voids: number;
  staked: bigint;
  burned: bigint;
}

/** What can happen next to a call, at time `now` (seconds). */
export type Phase =
  | { kind: 'sealed'; opensAt: number }
  | { kind: 'revealable'; until: number }
  | { kind: 'forfeitable' }
  | { kind: 'measuring'; at: number }
  | { kind: 'resolvable'; until: number | null }
  | { kind: 'late' }
  | { kind: 'final'; outcome: 'Hit' | 'Miss' | 'Forfeited' | 'Void' };

export function phaseOf(
  c: CallView,
  now: number,
  grace = Number(DEPLOYMENT.grace),
  judgeWindow = Number(DEPLOYMENT.judgeWindow),
): Phase {
  if (c.state === 'Hit' || c.state === 'Miss' || c.state === 'Forfeited' || c.state === 'Void')
    return { kind: 'final', outcome: c.state };
  if (c.state === 'Committed') {
    if (now < c.openTime) return { kind: 'sealed', opensAt: c.openTime };
    if (now < c.openTime + grace) return { kind: 'revealable', until: c.openTime + grace };
    return { kind: 'forfeitable' };
  }
  const at = Number(c.claim!.at);
  if (now < at) return { kind: 'measuring', at };
  if (judgeWindow === 0) return { kind: 'resolvable', until: null };
  // After the judging window a verdict can only record a miss.
  return now < at + judgeWindow
    ? { kind: 'resolvable', until: at + judgeWindow }
    : { kind: 'late' };
}

const st = { address: DEPLOYMENT.staketape, abi: staketapeAbi } as const;

/** Read every call with its claim and resolution (3 multicalled reads per call). */
export async function readCalls(pub: PublicClient): Promise<CallView[]> {
  const n = Number(await pub.readContract({ ...st, functionName: 'callCount' }));
  if (n === 0) return [];
  const ids = [...Array(n).keys()].map(BigInt);
  const res = await pub.multicall({
    allowFailure: false,
    contracts: ids.flatMap((id) => [
      { ...st, functionName: 'getCall', args: [id] } as const,
      { ...st, functionName: 'getClaim', args: [id] } as const,
      { ...st, functionName: 'resolutions', args: [id] } as const,
    ]),
  });
  return ids.map((id, i) => {
    const k = res[3 * i] as {
      caller: Address;
      stake: bigint;
      committedAt: bigint;
      openTime: bigint;
      state: number;
      commitHash: Hex;
    };
    const c = res[3 * i + 1] as Claim;
    const [measured, measuredAt] = res[3 * i + 2] as readonly [bigint, bigint];
    const state = STATE[k.state] ?? 'None';
    const revealed = state !== 'Committed' && state !== 'Forfeited' && state !== 'None';
    const resolved = state === 'Hit' || state === 'Miss' || state === 'Void';
    return {
      id: Number(id),
      caller: k.caller,
      stake: k.stake,
      committedAt: Number(k.committedAt),
      openTime: Number(k.openTime),
      state,
      commitHash: k.commitHash,
      claim: revealed
        ? {
            target: c.target,
            data: c.data,
            shift: Number(c.shift),
            atMost: c.atMost,
            threshold: c.threshold,
            at: c.at,
          }
        : null,
      // The contract stores the value after the shift; scale it back to the metric's units
      // (exact to 2^shift, which is the precision the circuit judged at).
      measured: resolved ? measured << BigInt(c.shift) : null,
      measuredAt: resolved ? Number(measuredAt) : null,
    };
  });
}

export async function readRecords(pub: PublicClient, callers: Address[]): Promise<RecordView[]> {
  const uniq = [...new Set(callers.map((a) => a.toLowerCase()))] as Address[];
  if (uniq.length === 0) return [];
  const res = await pub.multicall({
    allowFailure: false,
    contracts: uniq.map((a) => ({ ...st, functionName: 'records', args: [a] }) as const),
  });
  return uniq.map((caller, i) => {
    const r = res[i] as readonly [number, number, number, number, number, bigint, bigint];
    return {
      caller,
      calls: Number(r[0]),
      hits: Number(r[1]),
      misses: Number(r[2]),
      forfeits: Number(r[3]),
      voids: Number(r[4]),
      staked: r[5],
      burned: r[6],
    };
  });
}

/**
 * Accuracy that cannot be gamed by hiding losers: unrevealed (forfeited) calls count as
 * misses, void calls count for nothing. Returns null until something was judged.
 */
export function accuracy(r: RecordView): number | null {
  const judged = r.hits + r.misses + r.forfeits;
  return judged === 0 ? null : r.hits / judged;
}

/** Rank by accuracy with a small-sample penalty (Wilson lower bound, 90%). */
export function score(r: RecordView): number {
  const n = r.hits + r.misses + r.forfeits;
  if (n === 0) return 0;
  const p = r.hits / n;
  const z = 1.645;
  return (
    (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) /
    (1 + (z * z) / n)
  );
}

const procAbi = parseAbi([
  'function netlist(uint256) view returns (bytes)',
  'function eval(uint256, bytes) view returns (bytes)',
]);

/** Recompile the verdict circuit locally and compare it byte-for-byte with the chain. */
export async function verifyCircuit(pub: PublicClient) {
  const local = compileGe(DEPLOYMENT.width);
  const onchain = await pub.readContract({
    address: DEPLOYMENT.processor,
    abi: procAbi,
    functionName: 'netlist',
    args: [DEPLOYMENT.circuitId],
  });
  const contractHash = await pub.readContract({ ...st, functionName: 'netlistHash' });
  return {
    gates: local.gateCount,
    localHash: keccak256(local.netlist),
    onchainHash: keccak256(onchain),
    contractHash,
    ok:
      keccak256(onchain) === keccak256(local.netlist) && contractHash === keccak256(local.netlist),
  };
}

/** Ask the live TapeOut circuit for a verdict (free eth_call). */
export async function recheck(pub: PublicClient, c: Claim, measured: bigint) {
  const v = measured >> BigInt(c.shift);
  if (v >> BigInt(DEPLOYMENT.width) !== 0n) return 'void' as const;
  const [a, b] = c.atMost ? [c.threshold, v] : [v, c.threshold];
  const out = await pub.readContract({
    address: DEPLOYMENT.processor,
    abi: procAbi,
    functionName: 'eval',
    args: [DEPLOYMENT.circuitId, toHex(packPair(a, b, DEPLOYMENT.width))],
  });
  return (parseInt(out.slice(2, 4), 16) & 1) === 1 ? ('hit' as const) : ('miss' as const);
}

/**
 * The metric's value in the block where the call was sealed, from X Layer's history. Shows how
 * far the caller actually predicted. Null if the node has no history for that block.
 */
/** The first block at or after timestamp `ts` (seconds), searching from the deployment. */
async function blockAt(pub: PublicClient, ts: number): Promise<bigint> {
  let lo = DEPLOYMENT.deployBlock;
  let hi = await pub.getBlockNumber();
  while (lo < hi) {
    const mid = (lo + hi) / 2n;
    const b = await pub.getBlock({ blockNumber: mid });
    if (Number(b.timestamp) < ts) lo = mid + 1n;
    else hi = mid;
  }
  return lo;
}

export async function readSealedValue(pub: PublicClient, c: CallView): Promise<bigint | null> {
  if (!c.claim) return null;
  try {
    // The node caps log queries at 100 blocks, so find the sealing block by its timestamp.
    const block = await blockAt(pub, c.committedAt);
    const r = await pub.call({ to: c.claim.target, data: c.claim.data, blockNumber: block });
    if (!r.data || r.data.length < 66) return null;
    return BigInt(r.data.slice(0, 66));
  } catch {
    return null;
  }
}

/** Transaction hashes that sealed and judged a call, for links to the explorer. */
export async function readCallTxs(
  pub: PublicClient,
  c: CallView,
): Promise<{ sealed: Hex | null; judged: Hex | null }> {
  const find = async (ts: number, eventName: 'Committed' | 'Resolved') => {
    try {
      const from = await blockAt(pub, ts);
      const logs = await pub.getContractEvents({
        ...st,
        eventName,
        args: { id: BigInt(c.id) },
        fromBlock: from,
        toBlock: from + 30n,
      });
      return logs[0]?.transactionHash ?? null;
    } catch {
      return null;
    }
  };
  const [sealed, judged] = await Promise.all([
    find(c.committedAt, 'Committed'),
    c.measuredAt === null ? Promise.resolve(null) : find(c.measuredAt, 'Resolved'),
  ]);
  return { sealed, judged };
}

/** Read a metric right now (what `resolve` would measure). */
export async function readMetric(pub: PublicClient, target: Address, data: Hex) {
  const r = await pub.call({ to: target, data });
  if (!r.data || r.data.length < 66) throw new Error('metric returned no uint256');
  return BigInt(r.data.slice(0, 66));
}
