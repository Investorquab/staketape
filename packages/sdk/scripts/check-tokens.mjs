// Read-only: confirms candidate token contracts on X Layer by reading symbol/decimals/totalSupply.
import { createPublicClient, http, parseAbi, defineChain } from 'viem';
const xl = defineChain({
  id: 196,
  name: 'X Layer',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.xlayer.tech'] } },
});
const pub = createPublicClient({ chain: xl, transport: http() });
const abi = parseAbi([
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function totalSupply() view returns (uint256)',
]);
const mc = parseAbi([
  'function getEthBalance(address) view returns (uint256)',
  'function getBlockNumber() view returns (uint256)',
]);
for (const a of process.argv.slice(2)) {
  try {
    const [s, d, t] = await Promise.all(
      ['symbol', 'decimals', 'totalSupply'].map((f) =>
        pub.readContract({ address: a, abi, functionName: f }),
      ),
    );
    console.log(a, s, d, t);
  } catch (e) {
    console.log(a, 'ERR', e.shortMessage);
  }
}
console.log(
  'multicall3 getEthBalance(WOKB-ish):',
  await pub.readContract({
    address: '0xcA11bde05977b3631167028862bE2a173976CA11',
    abi: mc,
    functionName: 'getEthBalance',
    args: ['0xe538905cf8410324e03A5A23C1c177a474D59b2b'],
  }),
);
