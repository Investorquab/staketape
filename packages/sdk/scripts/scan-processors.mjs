// Read-only: scans every TapeOut processor on X Layer for its tape-out fee and transistor price,
// and prints the cheapest places to tape out a circuit of GATES gates.
import { createPublicClient, http, parseAbi, defineChain, formatEther } from 'viem';

const xl = defineChain({
  id: 196,
  name: 'X Layer',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.xlayer.tech'] } },
  contracts: { multicall3: { address: '0xcA11bde05977b3631167028862bE2a173976CA11' } },
});
const pub = createPublicClient({ chain: xl, transport: http(), batch: { multicall: true } });
const FACTORY = '0x1f09DAeFA827f02CBb40967cc91b259763760761';
const GATES = BigInt(process.env.GATES ?? '226');
const OKB_USD = Number(process.env.OKB_USD ?? '80.46');
const fAbi = parseAbi([
  'function cpuAt(uint256) view returns (address)',
  'function cpuCount() view returns (uint256)',
]);
const pAbi = parseAbi([
  'function TAPEOUT_FEE() view returns (uint256)',
  'function transistors() view returns (address)',
  'function name() view returns (string)',
]);
const tAbi = parseAbi([
  'function mintPrice() view returns (uint256)',
  'function protocolFee() view returns (uint256)',
]);

const mc = await pub.getCode({ address: '0xcA11bde05977b3631167028862bE2a173976CA11' });
console.log('multicall3 on X Layer:', mc && mc.length > 2 ? 'yes' : 'NO');

let n;
try {
  n = await pub.readContract({ address: FACTORY, abi: fAbi, functionName: 'cpuCount' });
} catch {
  n = 600n; // probe until cpuAt reverts
}
const rows = [];
const CH = 25;
for (let s = 0n; s < n; s += BigInt(CH)) {
  const idx = [];
  for (let i = s; i < s + BigInt(CH) && i < n; i++) idx.push(i);
  const cpus = await Promise.all(
    idx.map((i) =>
      pub
        .readContract({ address: FACTORY, abi: fAbi, functionName: 'cpuAt', args: [i] })
        .catch(() => null),
    ),
  );
  if (cpus.every((c) => c === null)) break;
  const info = await Promise.all(
    cpus.map(async (cpu, k) => {
      if (!cpu) return null;
      try {
        const [fee, tok, name] = await Promise.all([
          pub.readContract({ address: cpu, abi: pAbi, functionName: 'TAPEOUT_FEE' }),
          pub.readContract({ address: cpu, abi: pAbi, functionName: 'transistors' }),
          pub.readContract({ address: cpu, abi: pAbi, functionName: 'name' }).catch(() => '?'),
        ]);
        const [price, pfee] = await Promise.all([
          pub.readContract({ address: tok, abi: tAbi, functionName: 'mintPrice' }),
          pub.readContract({ address: tok, abi: tAbi, functionName: 'protocolFee' }),
        ]);
        const total = fee + pfee + price * GATES;
        return { i: idx[k], cpu, name, fee, price, pfee, total };
      } catch {
        return null;
      }
    }),
  );
  rows.push(...info.filter(Boolean));
}
rows.sort((a, b) => (a.total < b.total ? -1 : 1));
console.log(`scanned ${rows.length} processors; cheapest for ${GATES} gates:`);
for (const r of rows.slice(0, 12))
  console.log(
    `#${r.i} ${r.cpu} "${r.name}" tapeout=${formatEther(r.fee)} unit=${formatEther(r.price)} mintFee=${formatEther(r.pfee)} TOTAL=${formatEther(r.total)} OKB ≈ $${(Number(formatEther(r.total)) * OKB_USD).toFixed(3)}`,
  );
