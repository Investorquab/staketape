// Launch Staketape on X Layer mainnet: mint transistors → tape out the verdict circuit →
// deploy Staketape bound to it. Resumable: finished steps are read back from the output file.
//
//   node scripts/launch.mjs            dry run: checks, prices, balance; sends nothing
//   node scripts/launch.mjs --yes      sends the transactions
//
// The deploy key is read from the JSON file at STAKETAPE_KEY_FILE ({ "privateKey": "0x..." }),
// which must live outside the repository. It is never printed.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  formatEther,
  http,
  keccak256,
  parseAbi,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const SEND = process.argv.includes('--yes');
const xlayer = defineChain({
  id: 196,
  name: 'X Layer',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: [process.env.XLAYER_RPC ?? 'https://rpc.xlayer.tech'] } },
  blockExplorers: { default: { name: 'OKLink', url: 'https://www.oklink.com/xlayer' } },
});
const FACTORY = '0x1f09DAeFA827f02CBb40967cc91b259763760761';
const PROC = process.env.PROC ?? '0x73153e5fd2Acac604D49d6ca9fea27b750718F22'; // processor #101
const GRACE = BigInt(process.env.GRACE ?? 2 * 86400);
const JUDGE_WINDOW = BigInt(process.env.JUDGE_WINDOW ?? 3 * 3600);
const VERSION = 2; // v2: judging window and gas checks (see AUDIT.md)
const NAND = 0n;
const OUT = new URL('../deployments/xlayer.json', import.meta.url);

const procAbi = parseAbi([
  'function TAPEOUT_FEE() view returns (uint256)',
  'function transistors() view returns (address)',
  'function tapeout(bytes netlist, uint32 nIn, uint32 nOut) payable returns (uint256)',
  'function netlist(uint256) view returns (bytes)',
  'function ownerOf(uint256) view returns (address)',
]);
const tokAbi = parseAbi([
  'function mintPrice() view returns (uint256)',
  'function protocolFee() view returns (uint256)',
  'function mint(uint256 kind, uint256 amount) payable',
  'function balanceOf(address, uint256) view returns (uint256)',
]);
const factoryAbi = parseAbi(['function isCPU(address) view returns (bool)']);

const ge = JSON.parse(readFileSync(new URL('../test/fixtures/ge32.json', import.meta.url), 'utf8'));
const art = JSON.parse(
  readFileSync(
    new URL('../artifacts/contracts/Staketape.sol/Staketape.json', import.meta.url),
    'utf8',
  ),
);
const keyFile = process.env.STAKETAPE_KEY_FILE;
if (!keyFile) throw new Error('set STAKETAPE_KEY_FILE to the deploy key file (outside the repo)');
const account = privateKeyToAccount(JSON.parse(readFileSync(keyFile, 'utf8')).privateKey);

const pub = createPublicClient({ chain: xlayer, transport: http() });
const wallet = createWalletClient({ chain: xlayer, transport: http(), account });
const state = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
const save = () => {
  mkdirSync(new URL('../deployments/', import.meta.url), { recursive: true });
  writeFileSync(OUT, JSON.stringify(state, null, 2) + '\n');
};
const ok = (m) => console.log('  ✔', m);
const tx = async (label, req) => {
  if (!SEND) return console.log(`  → would send: ${label}`);
  const hash = await wallet.writeContract(req);
  const rc = await pub.waitForTransactionReceipt({ hash });
  if (rc.status !== 'success') throw new Error(`${label} reverted: ${hash}`);
  ok(`${label}: ${hash}`);
  return { hash, rc };
};

console.log(SEND ? '== LAUNCH (sending transactions) ==' : '== DRY RUN (nothing is sent) ==');
if ((await pub.getChainId()) !== 196) throw new Error('RPC is not X Layer mainnet');
if (
  !(await pub.readContract({
    address: FACTORY,
    abi: factoryAbi,
    functionName: 'isCPU',
    args: [PROC],
  }))
)
  throw new Error(`${PROC} is not a TapeOut processor`);
const fee = await pub.readContract({ address: PROC, abi: procAbi, functionName: 'TAPEOUT_FEE' });
const tok = await pub.readContract({ address: PROC, abi: procAbi, functionName: 'transistors' });
const price = await pub.readContract({ address: tok, abi: tokAbi, functionName: 'mintPrice' });
const pfee = await pub.readContract({ address: tok, abi: tokAbi, functionName: 'protocolFee' });
const gates = BigInt(ge.gateCount);
const gasPrice = await pub.getGasPrice();
const fees = { maxFeePerGas: gasPrice * 3n, maxPriorityFeePerGas: gasPrice / 10n + 1n };
const mintCost = price * gates + pfee;
const total = mintCost + fee + gasPrice * 3n * 4_000_000n; // generous gas bound
const bal = await pub.getBalance({ address: account.address });
console.log(`  deployer        ${account.address}`);
console.log(`  balance         ${formatEther(bal)} OKB`);
console.log(
  `  processor       ${PROC}, ${gates} gates of transistors at ${formatEther(price)} + fee ${formatEther(pfee)}`,
);
console.log(
  `  cost (upper)    mint ${formatEther(mintCost)} + tape-out ${formatEther(fee)} + gas ≤ ${formatEther(total - mintCost - fee)} = ${formatEther(total)} OKB`,
);
if (bal < total) {
  console.log(
    `  ✘ need ${formatEther(total - bal)} more OKB on ${account.address} (X Layer network)`,
  );
  process.exit(SEND ? 1 : 0);
}

// 1. transistors
const have = await pub.readContract({
  address: tok,
  abi: tokAbi,
  functionName: 'balanceOf',
  args: [account.address, NAND],
});
if (state.circuitId) ok(`circuit already taped out (#${state.circuitId})`);
else if (have >= gates) ok(`already hold ${have} NAND transistors`);
else
  await tx(`mint ${gates - have} NAND`, {
    address: tok,
    abi: tokAbi,
    functionName: 'mint',
    args: [NAND, gates - have],
    value: price * (gates - have) + pfee,
    ...fees,
  });

// 2. tape out
if (!state.circuitId && SEND) {
  const sim = await pub.simulateContract({
    account,
    address: PROC,
    abi: procAbi,
    functionName: 'tapeout',
    args: [ge.netlist, ge.nIn, 1],
    value: fee,
    ...fees,
  });
  const r = await tx(`tape out verdict circuit (${gates} gates)`, sim.request);
  Object.assign(state, {
    chainId: 196,
    processor: PROC,
    circuitId: sim.result.toString(),
    tapeoutTx: r.hash,
  });
  save();
} else if (!state.circuitId) console.log('  → would send: tape out verdict circuit');
if (state.circuitId) {
  const nl = await pub.readContract({
    address: PROC,
    abi: procAbi,
    functionName: 'netlist',
    args: [BigInt(state.circuitId)],
  });
  if (keccak256(nl) !== keccak256(ge.netlist))
    throw new Error('on-chain netlist differs from ge32');
  ok(`circuit #${state.circuitId} on ${PROC} matches the published netlist`);
}

// 3. deploy Staketape
if (state.staketape && state.version === VERSION)
  ok(`Staketape v${VERSION} already deployed at ${state.staketape}`);
else if (SEND) {
  const args = [FACTORY, GRACE, JUDGE_WINDOW, PROC, BigInt(state.circuitId), keccak256(ge.netlist)];
  const hash = await wallet.deployContract({ abi: art.abi, bytecode: art.bytecode, args, ...fees });
  const rc = await pub.waitForTransactionReceipt({ hash });
  if (rc.status !== 'success' || !rc.contractAddress) throw new Error(`deploy failed: ${hash}`);
  if (state.staketape && !state.version)
    state.v1 = {
      staketape: state.staketape,
      deployTx: state.deployTx,
      deployBlock: state.deployBlock,
    };
  Object.assign(state, {
    version: VERSION,
    judgeWindow: JUDGE_WINDOW.toString(),
    staketape: rc.contractAddress,
    deployTx: hash,
    deployBlock: rc.blockNumber.toString(),
    factory: FACTORY,
    grace: GRACE.toString(),
    width: 32,
    netlistHash: keccak256(ge.netlist),
  });
  save();
  ok(`Staketape deployed: ${rc.contractAddress} (${hash})`);
} else console.log(`  → would send: deploy Staketape v${VERSION}`);

const after = await pub.getBalance({ address: account.address });
console.log(`  spent ${formatEther(bal - after)} OKB; balance now ${formatEther(after)} OKB`);
