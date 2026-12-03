/**
 * TapeOut circuit netlist decoding, well-formedness and one-beat evaluation.
 *
 * A faithful TypeScript port of the TAP-02 reference implementation
 * ("Circuit Netlist Format and Evaluation Semantics", CC0 text, MIT reference code).
 * The deployed X Layer processor contracts evaluate netlists exactly as specified here;
 * `eval`/`step` on chain and this evaluator agree bit for bit (see test/netlist.test.ts,
 * which checks the official TAP-02 vectors, and the on-chain cross-check in apps).
 */

export const NAND = 0x00;
export const LATCH = 0x01;
export const REF = 0x02;

const MAX_SIGNALS = 1 << 24;
const MAX_PINS = 1 << 16;
const MAX_GATES = 2 ** 32 - 1;

export class IllFormed extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IllFormed';
  }
}

export interface Element {
  op: number;
  /** NAND: [a, b]; LATCH: [d]; REF: input signal indices. */
  ins: number[];
  /** REF only: 20-byte processor address, lowercase `0x` hex. */
  cpu: string;
  /** REF only: circuit id (u64). */
  cid: bigint;
  nOut: number;
  /** Index of the first signal this element produces. */
  firstOut: number;
}

export interface Circuit {
  nIn: number;
  nOut: number;
  elements: Element[];
  nSignals: number;
  /** (cpu:cid) -> resolved sub-circuit, for REF. */
  subs: Map<string, Circuit>;
  nState: number;
  nGates: number;
  /** For each element, the base offset of its state block. */
  stateBase: number[];
}

export type Resolver = (cpu: string, cid: bigint) => Circuit | null;

const subKey = (cpu: string, cid: bigint) => `${cpu.toLowerCase()}:${cid.toString()}`;

/** Strip an optional `0x` prefix and decode hex to bytes. */
export function hexToBytes(hex: string): Uint8Array {
  const s = hex.startsWith('0x') || hex.startsWith('0X') ? hex.slice(2) : hex;
  if (s.length % 2 !== 0) throw new IllFormed('odd-length hex');
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) {
    const byte = Number.parseInt(s.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(byte)) throw new IllFormed('invalid hex');
    out[i] = byte;
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  let s = '0x';
  for (const b of bytes) s += b.toString(16).padStart(2, '0');
  return s;
}

/** Decode the record stream (TAP-02 §2). Does not check well-formedness beyond record framing. */
export function decode(data: Uint8Array, nIn: number): Element[] {
  let p = 0;
  let nxt = 2 + nIn;
  const els: Element[] = [];

  const take = (k: number): Uint8Array => {
    if (p + k > data.length) throw new IllFormed(`truncated record at byte ${p}`);
    const b = data.subarray(p, p + k);
    p += k;
    return b;
  };
  const u24 = (): number => {
    const b = take(3);
    return (b[0]! << 16) | (b[1]! << 8) | b[2]!;
  };

  while (p < data.length) {
    const op = take(1)[0]!;
    let e: Element;
    if (op === NAND) {
      e = { op: NAND, ins: [u24(), u24()], cpu: '', cid: 0n, nOut: 1, firstOut: 0 };
    } else if (op === LATCH) {
      e = { op: LATCH, ins: [u24()], cpu: '', cid: 0n, nOut: 1, firstOut: 0 };
    } else if (op === REF) {
      const cpu = bytesToHex(take(20));
      const cidBytes = take(8);
      let cid = 0n;
      for (const b of cidBytes) cid = (cid << 8n) | BigInt(b);
      const ni = take(1)[0]!;
      const no = take(1)[0]!;
      const ins: number[] = [];
      for (let i = 0; i < ni; i++) ins.push(u24());
      e = { op: REF, ins, cpu, cid, nOut: no, firstOut: 0 };
    } else {
      throw new IllFormed(`unknown opcode 0x${op.toString(16).padStart(2, '0')} at byte ${p - 1}`);
    }
    e.firstOut = nxt;
    nxt += e.nOut;
    els.push(e);
  }
  return els;
}

/** Encode elements back to the canonical byte stream. */
export function encode(els: Element[]): Uint8Array {
  const out: number[] = [];
  const push24 = (n: number) => out.push((n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff);
  for (const e of els) {
    out.push(e.op);
    if (e.op === REF) {
      for (const b of hexToBytes(e.cpu)) out.push(b);
      const cidBytes = new Uint8Array(8);
      let cid = e.cid;
      for (let i = 7; i >= 0; i--) {
        cidBytes[i] = Number(cid & 0xffn);
        cid >>= 8n;
      }
      for (const b of cidBytes) out.push(b);
      out.push(e.ins.length, e.nOut);
    }
    for (const s of e.ins) push24(s);
  }
  return Uint8Array.from(out);
}

/** Decode and fully check well-formedness (TAP-02 §3). `resolve` supplies REF sub-circuits. */
export function load(data: Uint8Array, nIn: number, nOut: number, resolve?: Resolver): Circuit {
  const els = decode(data, nIn);
  const nSig = 2 + nIn + els.reduce((a, e) => a + e.nOut, 0);
  if (nSig > MAX_SIGNALS) throw new IllFormed('more than 2^24 signals');
  if (!(nIn >= 0 && nIn <= MAX_PINS && nOut >= 1 && nOut <= MAX_PINS))
    throw new IllFormed('nIn/nOut out of range');
  if (nSig - 2 - nIn < nOut) throw new IllFormed('too few signals for outputs');

  const c: Circuit = {
    nIn,
    nOut,
    elements: els,
    nSignals: nSig,
    subs: new Map(),
    nState: 0,
    nGates: 0,
    stateBase: [],
  };

  for (const e of els) {
    for (const s of e.ins) {
      const limit = e.op === LATCH ? nSig : e.firstOut;
      if (s >= limit)
        throw new IllFormed(`signal ${s} referenced by element at ${e.firstOut} is not available`);
    }
    c.stateBase.push(c.nState);
    if (e.op === LATCH) {
      c.nState += 1;
    } else if (e.op === REF) {
      if (!resolve) throw new IllFormed('REF without a resolver');
      const sub = resolve(e.cpu, e.cid);
      if (sub === null)
        throw new IllFormed('REF target is not a circuit of a registered processor');
      if (sub.nIn !== e.ins.length || sub.nOut !== e.nOut)
        throw new IllFormed('REF arity does not match the target circuit');
      if (sub.nState > MAX_SIGNALS) throw new IllFormed('REF size');
      c.subs.set(subKey(e.cpu, e.cid), sub);
      c.nState += sub.nState;
      c.nGates += sub.nGates;
    }
  }
  c.nGates += els.filter((e) => e.op !== REF).length;
  if (c.nState > MAX_SIGNALS || c.nGates > MAX_GATES) throw new IllFormed('size overflow');
  return c;
}

/** One beat (TAP-02 §4). Returns [newState, outputs] as bit arrays. */
export function beat(c: Circuit, state: number[], inputs: number[]): [number[], number[]] {
  if (state.length !== c.nState) throw new Error('state length mismatch');
  if (inputs.length !== c.nIn) throw new Error('input length mismatch');
  const a: number[] = [0, 1, ...inputs];
  const newState = state.slice();
  for (let i = 0; i < c.elements.length; i++) {
    const e = c.elements[i]!;
    const base = c.stateBase[i]!;
    if (e.op === NAND) {
      a.push(1 - (a[e.ins[0]!]! & a[e.ins[1]!]!));
    } else if (e.op === LATCH) {
      a.push(state[base]!);
    } else {
      const sub = c.subs.get(subKey(e.cpu, e.cid))!;
      const [ns, outs] = beat(
        sub,
        state.slice(base, base + sub.nState),
        e.ins.map((s) => a[s]!),
      );
      for (let k = 0; k < sub.nState; k++) newState[base + k] = ns[k]!;
      a.push(...outs);
    }
  }
  for (let i = 0; i < c.elements.length; i++) {
    const e = c.elements[i]!;
    if (e.op === LATCH) newState[c.stateBase[i]!] = a[e.ins[0]!]!;
  }
  return [newState, a.slice(a.length - c.nOut)];
}

/** Evaluate a combinational circuit (nState === 0). Throws if the circuit has state. */
export function evalCombinational(c: Circuit, inputs: number[]): number[] {
  if (c.nState !== 0) throw new Error('has latch: use beat/step');
  return beat(c, [], inputs)[1];
}

/** Pack bits LSB-first into bytes (TAP-02 §5). */
export function pack(bits: number[]): Uint8Array {
  const out = new Uint8Array((bits.length + 7) >> 3);
  for (let i = 0; i < bits.length; i++) if (bits[i]) out[i >> 3]! |= 1 << (i & 7);
  return out;
}

/** Unpack n bits LSB-first; missing bytes read as 0, extra ignored (as the deployed evaluator does). */
export function unpack(data: Uint8Array, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(i >> 3 < data.length ? (data[i >> 3]! >> (i & 7)) & 1 : 0);
  return out;
}
