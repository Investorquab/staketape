// Read-only: discovers the transistor-token mint interface and per-processor unit prices.
import {
  createPublicClient,
  http,
  parseAbi,
  defineChain,
  toFunctionSelector,
  formatEther,
} from 'viem';

const xl = defineChain({
  id: 196,
  name: 'X Layer',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.xlayer.tech'] } },
});
const pub = createPublicClient({ chain: xl, transport: http() });

for (const sig of [
  'mint(uint256,uint256)',
  'mint(uint8,uint256)',
  'buy(uint256,uint256)',
  'mint(uint256,uint32)',
])
  console.log(sig, toFunctionSelector(sig));

const T101 = '0xbf0b72e195ea4fc40e8d474da1b579601100ae54'; // token used by processor #101's mint
const T265 = '0x3FA393d3081AcCff9E7989619B688235F6d3EE3F';
const probes = [
  ['price', []],
  ['mintPrice', []],
  ['unitPrice', []],
  ['PRICE', []],
  ['MINT_FEE', []],
  ['mintFee', []],
  ['fee', []],
  ['FEE', []],
  ['PROTOCOL_FEE', []],
  ['protocolFee', []],
  ['cpu', []],
  ['cap', []],
  ['totalSupply', []],
  ['price', [0n]],
  ['prices', [0n]],
  ['mintPrice', [0n]],
  ['unitPrice', [0n]],
  ['priceOf', [0n]],
];
for (const T of [T101, T265]) {
  console.log('== token', T);
  for (const [fn, args] of probes) {
    const sig = `function ${fn}(${args.map(() => 'uint256').join(',')}) view returns (uint256)`;
    try {
      const r = await pub.readContract({
        address: T,
        abi: parseAbi([sig]),
        functionName: fn,
        args,
      });
      console.log(`  ${fn}(${args.join(',')}) =`, r, `(${formatEther(r)})`);
    } catch {}
  }
}
