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
