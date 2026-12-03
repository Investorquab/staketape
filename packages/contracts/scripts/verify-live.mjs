// Read-only: checks the live deployment in deployments/xlayer.json against the published circuit.
import { readFileSync } from 'node:fs';
import { createPublicClient, http, parseAbi, keccak256, defineChain, bytesToHex } from 'viem';
import { compileGe, packPair } from '@staketape/core';

const d = JSON.parse(readFileSync(new URL('../deployments/xlayer.json', import.meta.url), 'utf8'));
const xl = defineChain({
  id: 196,
  name: 'X Layer',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.xlayer.tech'] } },
});
const pub = createPublicClient({ chain: xl, transport: http() });
const st = parseAbi([
  'function processor() view returns (address)',
  'function circuitId() view returns (uint256)',
  'function width() view returns (uint32)',
  'function netlistHash() view returns (bytes32)',
  'function grace() view returns (uint64)',
  'function callCount() view returns (uint256)',
]);
const pr = parseAbi([
  'function eval(uint256, bytes) view returns (bytes)',
  'function netlist(uint256) view returns (bytes)',
]);
const r = (fn) => pub.readContract({ address: d.staketape, abi: st, functionName: fn });
const [proc, cid, width, nh, grace, n] = await Promise.all(
  ['processor', 'circuitId', 'width', 'netlistHash', 'grace', 'callCount'].map(r),
);
const local = compileGe(32);
const onchain = await pub.readContract({
  address: proc,
  abi: pr,
  functionName: 'netlist',
  args: [cid],
});
console.log(
  'Staketape',
  d.staketape,
  `processor ${proc} circuit #${cid} width ${width} grace ${grace}s calls ${n}`,
);
console.log(
  'netlist: recompiled locally === on-chain:',
  keccak256(onchain) === keccak256(local.netlist),
  '| contract hash matches:',
  nh === keccak256(local.netlist),
);
let ok = 0;
const pairs = [
  [0n, 0n],
  [1n, 0n],
  [0n, 1n],
  [5000n, 4999n],
  [4999n, 5000n],
  [2n ** 32n - 1n, 2n ** 32n - 1n],
  [123456789n, 987654321n],
];
for (const [a, b] of pairs) {
  const out = await pub.readContract({
    address: proc,
    abi: pr,
    functionName: 'eval',
    args: [cid, bytesToHex(packPair(a, b, 32))],
  });
  const got = (parseInt(out.slice(2, 4), 16) & 1) === 1;
  if (got === a >= b) ok++;
  else console.log('MISMATCH', a, b, got);
}
console.log(`live eval: ${ok}/${pairs.length} pairs correct (a >= b)`);
