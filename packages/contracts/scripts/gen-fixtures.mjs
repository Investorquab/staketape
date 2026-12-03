// Writes test/fixtures/ge32.json: the 32-bit `a >= b` verdict circuit the contract is bound to.
import { writeFileSync } from 'node:fs';
import { compileGe } from '@staketape/core';

const c = compileGe(32);
const out = { width: 32, nIn: c.nIn, gateCount: c.gateCount, netlist: c.netlist };
writeFileSync(new URL('../test/fixtures/ge32.json', import.meta.url), JSON.stringify(out) + '\n');
console.log(`ge32: ${c.gateCount} gates, ${(c.netlist.length - 2) / 2} bytes`);
