import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import {
  load,
  beat,
  evalCombinational,
  pack,
  unpack,
  bytesToHex,
  hexToBytes,
  IllFormed,
  type Circuit,
  type Resolver,
} from '../src/netlist.js';

const vectors = JSON.parse(
  readFileSync(fileURLToPath(new URL('./fixtures/tap-02-vectors.json', import.meta.url)), 'utf8'),
) as {
  valid: Array<{
    name: string;
    nIn: number;
    nOut: number;
    nState: number;
    netlist: string;
    refs: Array<{ cpu: string; id: number; nIn: number; nOut: number; netlist: string }>;
    truthTable?: Array<{ inputs: string; outputs: string }>;
    beats?: Array<{ state: string; inputs: string; newState: string; outputs: string }>;
  }>;
  illFormed: Array<{
    name: string;
    nIn: number;
    nOut: number;
    netlist: string;
    reason: string;
    refs: Array<{ cpu: string; id: number; nIn: number; nOut: number; netlist: string }>;
  }>;
};

type Ref = { cpu: string; id: number; nIn: number; nOut: number; netlist: string };

/** Build a resolver over a vector's `refs` list, loading sub-circuits lazily (refs may nest). */
function resolverFor(refs: Ref[]): Resolver {
  const cache = new Map<string, Circuit>();
  const resolve: Resolver = (cpu, cid) => {
    const key = `${cpu.toLowerCase()}:${cid.toString()}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const r = refs.find((x) => x.cpu.toLowerCase() === cpu.toLowerCase() && BigInt(x.id) === cid);
    if (!r) return null;
    const c = load(hexToBytes(r.netlist), r.nIn, r.nOut, resolve);
    cache.set(key, c);
    return c;
  };
  return resolve;
}

const hex = (bytes: Uint8Array) => bytesToHex(bytes).slice(2);

describe('TAP-02 valid vectors', () => {
  for (const v of vectors.valid) {
    it(`${v.name}: loads with matching dimensions`, () => {
      const c = load(hexToBytes(v.netlist), v.nIn, v.nOut, resolverFor(v.refs));
      expect(c.nIn).toBe(v.nIn);
      expect(c.nOut).toBe(v.nOut);
      expect(c.nState).toBe(v.nState);
    });

    if (v.truthTable) {
      it(`${v.name}: truth table matches (${v.truthTable.length} rows)`, () => {
        const c = load(hexToBytes(v.netlist), v.nIn, v.nOut, resolverFor(v.refs));
        for (const row of v.truthTable!) {
          const inputs = unpack(hexToBytes('0x' + row.inputs), v.nIn);
          const outputs = evalCombinational(c, inputs);
          expect(hex(pack(outputs))).toBe(row.outputs.toLowerCase());
        }
      });
    }

    if (v.beats) {
      it(`${v.name}: beat sequence matches (${v.beats.length} beats)`, () => {
        const c = load(hexToBytes(v.netlist), v.nIn, v.nOut, resolverFor(v.refs));
        for (const b of v.beats!) {
          const state = unpack(hexToBytes('0x' + b.state), c.nState);
          const inputs = unpack(hexToBytes('0x' + b.inputs), v.nIn);
          const [newState, outputs] = beat(c, state, inputs);
          expect(hex(pack(newState))).toBe(b.newState.toLowerCase());
          expect(hex(pack(outputs))).toBe(b.outputs.toLowerCase());
        }
      });
    }
  }
});

describe('TAP-02 ill-formed vectors are rejected', () => {
  for (const v of vectors.illFormed) {
    it(`${v.name}: throws IllFormed`, () => {
      expect(() => load(hexToBytes(v.netlist), v.nIn, v.nOut, resolverFor(v.refs))).toThrow(
        IllFormed,
      );
    });
  }
});
