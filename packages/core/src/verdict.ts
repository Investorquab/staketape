/**
 * Verdict circuits: compile a plain-language rule ("the measured value OP threshold")
 * into a NAND-only TapeOut circuit whose single output bit is 1 when the claim holds.
 *
 * The measured value is the circuit's input: `width` bits, unsigned, least-significant
 * bit first (the same packing the processor's `eval` uses). The threshold is a constant
 * baked into the circuit, so a verdict circuit is specific to (op, threshold, width) and
 * anyone can reproduce a verdict by calling `eval(circuitId, packValue(measured))`.
 */
import { NandBuilder, CONST0, CONST1 } from './gates.js';
import { pack } from './netlist.js';

export type CompareOp = '>' | '>=' | '<' | '<=' | '==';
export const COMPARE_OPS: CompareOp[] = ['>', '>=', '<', '<=', '=='];

export interface VerdictCircuit {
  netlist: `0x${string}`;
  nIn: number;
  nOut: 1;
  gateCount: number;
  op: CompareOp;
  threshold: bigint;
  width: number;
}

/** The plain-language rule a verdict circuit encodes. */
export function describeRule(op: CompareOp, threshold: bigint): string {
  const word = {
    '>': 'greater than',
    '>=': 'at least',
    '<': 'less than',
    '<=': 'at most',
    '==': 'exactly',
  }[op];
  return `measured value is ${word} ${threshold.toString()}`;
}

/** Reference semantics the circuit must match, in plain TypeScript. */
export function evaluateRule(op: CompareOp, value: bigint, threshold: bigint): boolean {
  switch (op) {
    case '>':
      return value > threshold;
    case '>=':
      return value >= threshold;
    case '<':
      return value < threshold;
    case '<=':
      return value <= threshold;
    case '==':
      return value === threshold;
  }
}

/** Pack an unsigned value to `width` bits, LSB-first, as the processor expects for `eval`. */
export function packValue(value: bigint, width: number): Uint8Array {
  if (value < 0n) throw new Error('value must be unsigned');
  if (value >= 1n << BigInt(width)) throw new Error('value does not fit in width bits');
  const bits: number[] = [];
  for (let i = 0; i < width; i++) bits.push(Number((value >> BigInt(i)) & 1n));
  return pack(bits);
}

/**
 * The general verdict circuit: `a >= b` for two unsigned `width`-bit inputs.
 * Inputs 0..width-1 are `a`, inputs width..2*width-1 are `b`, both LSB first; one output.
 *
 * One tape-out of this circuit judges every claim of that width: the threshold is an input,
 * not a constant. `value <= t` is the same circuit with the inputs swapped (`t >= value`),
 * and `>` / `<` are `>= t+1` / `<= t-1`.
 */
export function compileGe(width: number): {
  netlist: `0x${string}`;
  nIn: number;
  nOut: 1;
  gateCount: number;
  width: number;
} {
  if (width < 1 || width > 128) throw new Error('width must be 1..128');
  // a >= b  <=>  a + ~b + 1 carries out of the top bit (no borrow in a - b).
  // Ripple carry, LSB first, carry-in 1: c' = (x AND y) OR (c AND (x XOR y)), y = NOT b_i.
  // In NAND: t = x⊼y, xor = (x⊼t)⊼(y⊼t), c' = t⊼(c⊼xor)  → 7 gates per bit with the NOT.
  const b = new NandBuilder(2 * width);
  let c = CONST1;
  for (let i = 0; i < width; i++) {
    const x = b.input(i);
    const y = b.not(b.input(width + i));
    const t = b.nand(x, y);
    const xor = b.nand(b.nand(x, t), b.nand(y, t));
    c = b.nand(t, b.nand(c, xor));
  }
  const fin = b.finish([c]);
  return { netlist: fin.netlist, nIn: fin.nIn, nOut: 1, gateCount: fin.gateCount, width };
}

/** Pack the two operands of a `compileGe` circuit: `a` then `b`, each `width` bits LSB first. */
export function packPair(a: bigint, b: bigint, width: number): Uint8Array {
  const lim = 1n << BigInt(width);
  if (a < 0n || b < 0n || a >= lim || b >= lim) throw new Error('operand does not fit width');
  const bits: number[] = [];
  for (let i = 0; i < width; i++) bits.push(Number((a >> BigInt(i)) & 1n));
  for (let i = 0; i < width; i++) bits.push(Number((b >> BigInt(i)) & 1n));
  return pack(bits);
}

/**
 * Compile an unsigned comparator `value OP threshold` into a verdict circuit.
 * Built by scanning bits from the most significant down, tracking "still equal so far"
 * and "greater so far" — O(width) gates.
 */
export function compileVerdict(op: CompareOp, threshold: bigint, width: number): VerdictCircuit {
  if (width < 1 || width > 256) throw new Error('width must be 1..256');
  if (threshold < 0n || threshold >= 1n << BigInt(width))
    throw new Error('threshold does not fit in width bits');

  const b = new NandBuilder(width);
  const x = (i: number) => b.input(i); // input bit i, LSB first
  const tbit = (i: number) => ((threshold >> BigInt(i)) & 1n) === 1n;

  let stillEqual = CONST1;
  let gt = CONST0;
  for (let i = width - 1; i >= 0; i--) {
    const ti = tbit(i) ? CONST1 : CONST0;
    const bitGt = b.andNot(x(i), ti); // x_i = 1, t_i = 0
    const bitLt = b.andNot(ti, x(i)); // t_i = 1, x_i = 0
    gt = b.or(gt, b.and(stillEqual, bitGt));
    const neq = b.or(bitGt, bitLt);
    stillEqual = b.and(stillEqual, b.not(neq));
  }
  const eq = stillEqual;

  let out: number;
  switch (op) {
    case '>':
      out = gt;
      break;
    case '>=':
      out = b.or(gt, eq);
      break;
    case '<':
      out = b.not(b.or(gt, eq));
      break;
    case '<=':
      out = b.not(gt);
      break;
    case '==':
      out = eq;
      break;
  }

  const fin = b.finish([out]);
  return {
    netlist: fin.netlist,
    nIn: fin.nIn,
    nOut: 1,
    gateCount: fin.gateCount,
    op,
    threshold,
    width,
  };
}
