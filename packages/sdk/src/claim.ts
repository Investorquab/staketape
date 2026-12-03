import { encodeAbiParameters, keccak256, toHex, type Address, type Hex } from 'viem';

/** What a call claims. Mirrors `Staketape.Claim`. */
export interface Claim {
  target: Address;
  data: Hex;
  shift: number;
  atMost: boolean;
  threshold: bigint;
  at: bigint;
}

export type Op = '>=' | '>' | '<=' | '<';

/**
 * Commitment hash, computed locally so the claim never leaves the browser before reveal.
 * Must equal `Staketape.hashClaim(caller, claim, salt)`.
 */
export function hashClaim(
  chainId: number | bigint,
  staketape: Address,
  caller: Address,
  c: Claim,
  salt: Hex,
): Hex {
  return keccak256(
    encodeAbiParameters(
      [
        { type: 'uint256' },
        { type: 'address' },
        { type: 'address' },
        { type: 'address' },
        { type: 'bytes32' },
        { type: 'uint8' },
        { type: 'bool' },
        { type: 'uint256' },
        { type: 'uint64' },
        { type: 'bytes32' },
      ],
      [
        BigInt(chainId),
        staketape,
        caller,
        c.target,
        keccak256(c.data),
        c.shift,
        c.atMost,
        c.threshold,
        c.at,
        salt,
      ],
    ),
  );
}

/** A fresh 32-byte random salt. Losing it means the call cannot be revealed. */
export function newSalt(): Hex {
  const b = new Uint8Array(32);
  globalThis.crypto.getRandomValues(b);
  return toHex(b);
}

const bitLength = (n: bigint) => (n === 0n ? 0 : n.toString(2).length);

export interface EncodedRule {
  atMost: boolean;
  threshold: bigint;
  shift: number;
  /** The exact raw-unit rule the circuit will enforce (may round by < 1 part in 2^24). */
  effective: { op: '>=' | '<'; bound: bigint };
}

/**
 * Turn "raw value OP target" into circuit parameters for a `width`-bit `a >= b` circuit.
 * Large values are right-shifted so the threshold keeps 24 bits of precision and the
 * measured value has 2^(width-24) headroom before the call would be void.
 */
export function encodeRule(op: Op, target: bigint, width = 32): EncodedRule {
  if (target < 0n) throw new Error('target must be >= 0');
  // > t  is  >= t+1 ;  < t  is  <= t-1
  const atMost = op === '<=' || op === '<';
  const t = op === '>' ? target + 1n : op === '<' ? target - 1n : target;
  if (t < 0n) throw new Error('"< 0" can never hold');
  const shift = Math.max(0, bitLength(t) - 24);
  const unit = 1n << BigInt(shift);
  let threshold: bigint;
  let effective: EncodedRule['effective'];
  if (!atMost) {
    threshold = (t + unit - 1n) / unit; // ceil: never weaker than asked
    effective = { op: '>=', bound: threshold * unit };
  } else {
    threshold = t / unit; // floor
    effective = { op: '<', bound: (threshold + 1n) * unit };
  }
  if (threshold >> BigInt(width) !== 0n) throw new Error('target too large for the circuit');
  return { atMost, threshold, shift, effective };
}

/** What the circuit will decide for a raw measured value (mirrors Staketape.resolve). */
export function judge(c: Pick<Claim, 'shift' | 'atMost' | 'threshold'>, raw: bigint, width = 32) {
  const v = raw >> BigInt(c.shift);
  if (v >> BigInt(width) !== 0n) return 'void' as const;
  const hit = c.atMost ? c.threshold >= v : v >= c.threshold;
  return hit ? ('hit' as const) : ('miss' as const);
}
