import { describe, it, expect } from 'vitest';
import {
  compileVerdict,
  evaluateRule,
  packValue,
  COMPARE_OPS,
  type CompareOp,
} from '../src/verdict.js';
import { load, evalCombinational, unpack } from '../src/netlist.js';

/** Deterministic xorshift so the stress test is reproducible. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 0x100000000;
  };
}

function randBits(rand: () => number, width: number): bigint {
  let v = 0n;
  for (let i = 0; i < width; i++) if (rand() < 0.5) v |= 1n << BigInt(i);
  return v;
}

describe('verdict circuit matches its rule', () => {
  for (const width of [1, 4, 8, 16, 32]) {
    for (const op of COMPARE_OPS) {
      it(`${op} at width ${width}: circuit output equals the rule (random thresholds & values)`, () => {
        const rand = rng(0x5eed + width * 31 + op.charCodeAt(0));
        const cases = width <= 4 ? 1 << width : 300;
        for (let k = 0; k < cases; k++) {
          const threshold = randBits(rand, width);
          const value = randBits(rand, width);
          const vc = compileVerdict(op, threshold, width);
          const c = load(
            // hex string back to bytes via the evaluator's loader
            Uint8Array.from(Buffer.from(vc.netlist.slice(2), 'hex')),
            vc.nIn,
            vc.nOut,
          );
          const inputBits = unpack(packValue(value, width), width);
          const out = evalCombinational(c, inputBits)[0];
          const expected = evaluateRule(op, value, threshold) ? 1 : 0;
          expect(out, `${value} ${op} ${threshold} @w${width}`).toBe(expected);
        }
      });
    }
  }

  it('exhaustively verifies > at width 6 (all 4096 value/threshold pairs)', () => {
    const op: CompareOp = '>';
    const width = 6;
    for (let t = 0; t < 1 << width; t++) {
      const vc = compileVerdict(op, BigInt(t), width);
      const c = load(Uint8Array.from(Buffer.from(vc.netlist.slice(2), 'hex')), vc.nIn, vc.nOut);
      for (let v = 0; v < 1 << width; v++) {
        const out = evalCombinational(c, unpack(packValue(BigInt(v), width), width))[0];
        expect(out).toBe(v > t ? 1 : 0);
      }
    }
  });
});

describe('verdict circuit cost (each gate burns one transistor at tape-out)', () => {
  it('a 16-bit comparator stays under 100 gates after simplification', () => {
    for (const op of COMPARE_OPS)
      expect(compileVerdict(op, 12345n, 16).gateCount).toBeLessThan(100);
  });
});
