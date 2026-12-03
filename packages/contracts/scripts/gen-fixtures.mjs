// Compiles the verdict circuits the contract tests tape out on the mock processor.
import { writeFileSync } from 'node:fs';
import { compileVerdict } from '@staketape/core';

const rules = [
  ['>=', 5000n, 16],
  ['<', 100n, 8],
  ['==', 42n, 8],
  ['>', 0n, 1],
];
const out = rules.map(([op, t, w]) => {
  const c = compileVerdict(op, t, w);
  return { op, threshold: t.toString(), width: w, netlist: c.netlist, nIn: c.nIn, gateCount: c.gateCount };
});
writeFileSync(new URL('../test/fixtures/circuits.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log(out.map((c) => `${c.op}${c.threshold}/${c.width}: ${c.gateCount} gates`).join('\n'));
