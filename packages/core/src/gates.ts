/**
 * A tiny NAND-only netlist builder.
 *
 * Everything is built from NAND (the only logic gate TapeOut needs). Signal 0 is
 * constant 0, signal 1 is constant 1, signals 2..2+nIn-1 are the inputs, and every
 * NAND appends one signal (TAP-02 §2). `finish` buffers the chosen output signals so
 * that they are the LAST `nOut` signals in index order, as TAP-02 §4 step 4 requires.
 */
import { encode, bytesToHex, type Element, NAND } from './netlist.js';

export const CONST0 = 0;
export const CONST1 = 1;

export class NandBuilder {
  readonly nIn: number;
  private readonly els: Element[] = [];
  private next: number;

  constructor(nIn: number) {
    this.nIn = nIn;
    this.next = 2 + nIn; // index of the next produced signal
  }

  /** Index of input i (0-based). */
  input(i: number): number {
    if (i < 0 || i >= this.nIn) throw new Error(`input ${i} out of range`);
    return 2 + i;
  }

  /** signal -> the signal it is the NOT of (only for gates built as NAND(x, x)). */
  private readonly notOf = new Map<number, number>();
  /** structural hashing: "min,max" -> existing NAND signal. */
  private readonly memo = new Map<string, number>();

  /**
   * NAND with logic simplification, so circuits only pay for gates they need
   * (every gate burns one transistor token at tape-out):
   * constants fold, NOT(NOT x) = x, NAND(x, NOT x) = 1, and identical gates are reused.
   */
  nand(a: number, b: number): number {
    if (a === CONST0 || b === CONST0) return CONST1;
    if (a === CONST1 && b === CONST1) return CONST0;
    if (a === CONST1) return this.nand(b, b);
    if (b === CONST1) return this.nand(a, a);
    if (a === b) {
      const inner = this.notOf.get(a);
      if (inner !== undefined) return inner;
    } else if (this.notOf.get(a) === b || this.notOf.get(b) === a) {
      return CONST1;
    }
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    const hit = this.memo.get(key);
    if (hit !== undefined) return hit;
    const s = this.raw(a, b);
    this.memo.set(key, s);
    if (a === b) this.notOf.set(s, a);
    return s;
  }

  /** Append a NAND gate unconditionally (no simplification). */
  private raw(a: number, b: number): number {
    this.els.push({ op: NAND, ins: [a, b], cpu: '', cid: 0n, nOut: 1, firstOut: 0 });
    return this.next++;
  }

  not(a: number): number {
    return this.nand(a, a);
  }
  and(a: number, b: number): number {
    return this.not(this.nand(a, b));
  }
  or(a: number, b: number): number {
    return this.nand(this.not(a), this.not(b));
  }
  /** a AND NOT b. */
  andNot(a: number, b: number): number {
    return this.and(a, this.not(b));
  }
  xor(a: number, b: number): number {
    const n = this.nand(a, b);
    return this.nand(this.nand(a, n), this.nand(b, n));
  }
  xnor(a: number, b: number): number {
    return this.not(this.xor(a, b));
  }

  /** AND of many signals (1 when the list is empty). */
  andAll(xs: number[]): number {
    if (xs.length === 0) return CONST1;
    let acc = xs[0]!;
    for (let i = 1; i < xs.length; i++) acc = this.and(acc, xs[i]!);
    return acc;
  }
  /** OR of many signals (0 when the list is empty). */
  orAll(xs: number[]): number {
    if (xs.length === 0) return CONST0;
    let acc = xs[0]!;
    for (let i = 1; i < xs.length; i++) acc = this.or(acc, xs[i]!);
    return acc;
  }

  /**
   * Finish the circuit: buffer each output signal so the last `nOut` signals are the
   * outputs in order. Returns the encoded netlist and its dimensions.
   */
  finish(outputs: number[]): {
    netlist: `0x${string}`;
    nIn: number;
    nOut: number;
    gateCount: number;
  } {
    if (outputs.length < 1) throw new Error('need at least one output');
    // Raw gates on purpose: an output may be a constant or an input, and the buffers must exist.
    const nots = outputs.map((o) => this.raw(o, o)); // append all first-nots
    for (const n of nots) this.raw(n, n); // then all second-nots: last nOut signals == outputs in order
    const bytes = encode(this.els);
    return {
      netlist: bytesToHex(bytes) as `0x${string}`,
      nIn: this.nIn,
      nOut: outputs.length,
      gateCount: this.els.length,
    };
  }

  get gateCount(): number {
    return this.els.length;
  }
}
