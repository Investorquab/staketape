/**
 * TAP-12: Sealed Commitments and Verdicts over TapeSend.
 *
 * Pure protocol logic for Staketape's market calls: the 32-byte `ref` layout that marks
 * a commitment / reveal / verdict, the commitment id, the `scv` content members, and the
 * status a commitment has at a given time. The sealing, sending and inbox reading live in
 * the tapesend layer; this module has no I/O and no chain calls.
 *
 * Byte formats follow TAP-12 (CC0). Verified against the spec's worked examples in tests.
 */
import { keccak_256 } from '@noble/hashes/sha3';
import { utf8ToBytes, concatBytes } from '@noble/hashes/utils';
import { bytesToHex, hexToBytes } from './netlist.js';

export const SCV_TAG = Uint8Array.from([0x53, 0x43, 0x56, 0x31]); // "SCV1"
export const REC_COMMITMENT = 0x01;
export const REC_REVEAL = 0x02;
export const REC_VERDICT = 0x03;
export const KIND_PROMISE = 0x01;
export const KIND_FORECAST = 0x02;
/** Grace period after the open time during which a commitment is `due` (TAP-12 §7). */
export const GRACE_SECONDS = 604800n;

export type Kind = 'promise' | 'forecast';
export type Outcome = 'hit' | 'miss' | 'undecidable';
export type Status = 'malformed' | 'sealed' | 'due' | 'unrevealed' | 'revealed' | 'judged';

const kindByte = (k: Kind) => (k === 'promise' ? KIND_PROMISE : KIND_FORECAST);

function u64be(n: bigint): Uint8Array {
  if (n < 0n || n >= 1n << 64n) throw new Error('u64 out of range');
  const out = new Uint8Array(8);
  for (let i = 7; i >= 0; i--) {
    out[i] = Number(n & 0xffn);
    n >>= 8n;
  }
  return out;
}

function u256be(n: bigint): Uint8Array {
  if (n < 0n || n >= 1n << 256n) throw new Error('u256 out of range');
  const out = new Uint8Array(32);
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(n & 0xffn);
    n >>= 8n;
  }
  return out;
}

/** 32-byte `ref` for a commitment (TAP-12 §3.1). */
export function commitmentRef(kind: Kind, openTime: bigint): `0x${string}` {
  const ref = new Uint8Array(32);
  ref.set(SCV_TAG, 0);
  ref[4] = REC_COMMITMENT;
  ref[5] = kindByte(kind);
  ref.set(u64be(openTime), 6);
  // bytes 14..31 stay zero (reserved)
  return bytesToHex(ref) as `0x${string}`;
}

/** 32-byte `ref` for a reveal (0x02) or verdict (0x03): tag ‖ type ‖ first 27 bytes of the commitment id. */
export function referenceRef(
  type: typeof REC_REVEAL | typeof REC_VERDICT,
  commitmentId: string,
): `0x${string}` {
  const id = hexToBytes(commitmentId);
  if (id.length !== 32) throw new Error('commitment id must be 32 bytes');
  const ref = new Uint8Array(32);
  ref.set(SCV_TAG, 0);
  ref[4] = type;
  ref.set(id.subarray(0, 27), 5);
  return bytesToHex(ref) as `0x${string}`;
}

export interface ParsedRef {
  isRecord: boolean;
  type?: number;
  kind?: Kind;
  openTime?: bigint;
  reservedZero?: boolean;
  commitmentPrefix?: `0x${string}`;
}

/** Classify a 32-byte `ref`. Not a record unless bytes 0..3 are the SCV1 tag (TAP-12 §2). */
export function parseRef(ref: string): ParsedRef {
  const b = hexToBytes(ref);
  if (b.length !== 32) return { isRecord: false };
  for (let i = 0; i < 4; i++) if (b[i] !== SCV_TAG[i]) return { isRecord: false };
  const type = b[4];
  if (type === REC_COMMITMENT) {
    const kb = b[5];
    const kind = kb === KIND_PROMISE ? 'promise' : kb === KIND_FORECAST ? 'forecast' : undefined;
    let open = 0n;
    for (let i = 6; i < 14; i++) open = (open << 8n) | BigInt(b[i]!);
    let reservedZero = true;
    for (let i = 14; i < 32; i++) if (b[i] !== 0) reservedZero = false;
    return { isRecord: true, type, kind, openTime: open, reservedZero };
  }
  if (type === REC_REVEAL || type === REC_VERDICT) {
    return {
      isRecord: true,
      type,
      commitmentPrefix: bytesToHex(b.subarray(5, 32)) as `0x${string}`,
    };
  }
  return { isRecord: true, type };
}

/**
 * Commitment id = the TAP-10 message id (TAP-12 §3.3):
 * keccak256("TAP-10/msg/v2" ‖ uint256(chainId) ‖ hub(20) ‖ to(32) ‖ uint256(inboxIndex)).
 */
export function commitmentId(
  chainId: number | bigint,
  hub: string,
  toEndpoint: string,
  inboxIndex: number | bigint,
): `0x${string}` {
  const hubBytes = hexToBytes(hub);
  if (hubBytes.length !== 20) throw new Error('hub must be 20 bytes');
  const to = hexToBytes(toEndpoint);
  if (to.length !== 32) throw new Error('endpoint must be 32 bytes');
  const pre = concatBytes(
    utf8ToBytes('TAP-10/msg/v2'),
    u256be(BigInt(chainId)),
    hubBytes,
    to,
    u256be(BigInt(inboxIndex)),
  );
  return bytesToHex(keccak_256(pre)) as `0x${string}`;
}

// ---- scv content members (TAP-12 §3.4, §4.3, §5.3) ----

export interface Claim {
  metric: string;
  subject: string;
  op: '>' | '>=' | '<' | '<=' | '==';
  value: string;
  at?: number;
}
export interface Slot {
  chainId: number;
  processor: `0x${string}`;
  id: string;
}
export interface Source {
  name: string;
  value: string;
  at: number;
  url?: string;
}

export function commitmentScv(args: {
  kind: Kind;
  open: number;
  claim?: Claim;
  slot?: Slot;
  nonce?: string;
}): Record<string, unknown> {
  return {
    v: 1,
    type: 'commitment',
    kind: args.kind,
    open: args.open,
    ...(args.claim ? { claim: args.claim } : {}),
    ...(args.slot ? { slot: args.slot } : {}),
    ...(args.nonce ? { nonce: args.nonce } : {}),
  };
}

export interface CommitmentRefObj {
  chainId: number;
  to: `0x${string}`;
  inboxIndex: number;
}

export function revealScv(
  commitment: CommitmentRefObj,
  key: `0x${string}`,
): Record<string, unknown> {
  return { v: 1, type: 'reveal', commitment, key };
}

export function verdictScv(args: {
  commitment: CommitmentRefObj;
  outcome: Outcome;
  sources?: Source[];
  key?: `0x${string}`;
  reason?: string;
}): Record<string, unknown> {
  if (
    (args.outcome === 'hit' || args.outcome === 'miss') &&
    (!args.sources || args.sources.length === 0)
  )
    throw new Error('hit/miss verdict requires sources');
  return {
    v: 1,
    type: 'verdict',
    commitment: args.commitment,
    outcome: args.outcome,
    ...(args.sources ? { sources: args.sources } : {}),
    ...(args.key ? { key: args.key } : {}),
    ...(args.reason ? { reason: args.reason } : {}),
  };
}

/** Derive a commitment's status (TAP-12 §7). `now`, `openTime` in seconds. */
export function deriveStatus(args: {
  malformed: boolean;
  openTime: bigint;
  now: bigint;
  hasVerifiedReveal: boolean;
  hasDesignatedVerdict: boolean;
}): Status {
  if (args.malformed) return 'malformed';
  if (args.hasVerifiedReveal) return args.hasDesignatedVerdict ? 'judged' : 'revealed';
  if (args.now < args.openTime) return 'sealed';
  if (args.now < args.openTime + GRACE_SECONDS) return 'due';
  return 'unrevealed';
}
