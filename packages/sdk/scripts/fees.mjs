// Read-only: prints live X Layer costs relevant to Staketape (no keys, no writes).
import { createPublicClient, http, parseAbi, formatEther, defineChain } from 'viem';

const xl = defineChain({
  id: 196,
  name: 'X Layer',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.xlayer.tech'] } },
});
const pub = createPublicClient({ chain: xl, transport: http() });
const OKB_USD = Number(process.env.OKB_USD ?? '80.46');
const usd = (w) => `${formatEther(w)} OKB ≈ $${(Number(formatEther(w)) * OKB_USD).toFixed(4)}`;
const tryRead = async (address, sig, fn, args = []) => {
  try {
    return await pub.readContract({ address, abi: parseAbi([sig]), functionName: fn, args });
  } catch (e) {
    return 'ERR ' + (e.shortMessage ?? e.message).split('\n')[0];
  }
};
const show = (label, r) => console.log(label.padEnd(18), typeof r === 'bigint' ? usd(r) : r);

const P = '0x69f663931209096037474d7c20402232e5c762ca';
const OPENER = '0x536adD8F30f03b69f6fbF29d425A816A0dC50106';
show('opener FEE', await tryRead(OPENER, 'function FEE() view returns (uint256)', 'FEE'));
for (const fn of [
  'TAPEOUT_FEE',
  'tapeoutFee',
  'MINT_FEE',
  'mintFee',
  'mintPrice',
  'price',
  'FEE',
]) {
  show(`#265 ${fn}`, await tryRead(P, `function ${fn}() view returns (uint256)`, fn));
}
for (const fn of ['transistors', 'token', 'TRANSISTOR', 'factory']) {
  show(`#265 ${fn}`, await tryRead(P, `function ${fn}() view returns (address)`, fn));
}
const gp = await pub.getGasPrice();
show('300k-gas tx', gp * 300000n);
show('2M-gas deploy', gp * 2000000n);
