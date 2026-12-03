/**
 * Dress rehearsal on an X Layer mainnet FORK (spends nothing real):
 * with a wallet holding ~$1 of OKB, mint transistors on a real TapeOut processor, tape out
 * the real 32-bit `a >= b` verdict circuit, deploy Staketape bound to it, and run a call
 * that is judged by the real processor's `eval` on a real on-chain metric.
 * Enable with FORK=1 (needs the X Layer RPC). Override the processor with PROC=0x...
 */
import { expect } from 'chai';
import hre from 'hardhat';
import {
  time,
  reset,
  setBalance,
  impersonateAccount,
} from '@nomicfoundation/hardhat-network-helpers';
import {
  encodeAbiParameters,
  encodeFunctionData,
  formatEther,
  keccak256,
  parseAbi,
  parseEther,
  type Hex,
} from 'viem';
import ge32 from './fixtures/ge32.json';

const RPC = process.env.XLAYER_RPC ?? 'https://rpc.xlayer.tech';
const FACTORY = '0x1f09DAeFA827f02CBb40967cc91b259763760761';
const PROC = (process.env.PROC ?? '0x73153e5fd2Acac604D49d6ca9fea27b750718F22') as Hex; // processor #101 (open mint, 0.000001 OKB/gate)
const DEPLOYER = (process.env.DEPLOYER ?? '0xEF13e991a967dd0CbF79D0B60ab71cd09401442b') as Hex;
const BUDGET = parseEther('0.0124'); // ≈ $1 at 80.46 USD/OKB
const NAND = 0n;
// X Layer runs at ~0.02 gwei; use realistic caps instead of the local node's 1 gwei default.
const GAS = { maxFeePerGas: 60_000_000n, maxPriorityFeePerGas: 1_000_000n };

const procAbi = parseAbi([
  'function TAPEOUT_FEE() view returns (uint256)',
  'function transistors() view returns (address)',
  'function nextId() view returns (uint256)',
  'function tapeout(bytes netlist, uint32 nIn, uint32 nOut) payable returns (uint256)',
  'function netlist(uint256) view returns (bytes)',
  'function ownerOf(uint256) view returns (address)',
]);
const tokAbi = parseAbi([
  'function mintPrice() view returns (uint256)',
  'function protocolFee() view returns (uint256)',
  'function mint(uint256 kind, uint256 amount) payable',
]);
const factoryAbi = parseAbi(['function cpuCount() view returns (uint256)']);

(process.env.FORK ? describe : describe.skip)('Dress rehearsal on an X Layer fork', function () {
  this.timeout(300_000);

  it('$1 covers mint + tape-out + deploy + a judged call', async () => {
    await reset(RPC);
    await impersonateAccount(DEPLOYER);
    await setBalance(DEPLOYER, BUDGET);
    const pub = await hre.viem.getPublicClient();
    const w = await hre.viem.getWalletClient(DEPLOYER);

    // 1. mint exactly the transistors the circuit burns
    const fee = await pub.readContract({
      address: PROC,
      abi: procAbi,
      functionName: 'TAPEOUT_FEE',
    });
    const tok = await pub.readContract({
      address: PROC,
      abi: procAbi,
      functionName: 'transistors',
    });
    const price = await pub.readContract({ address: tok, abi: tokAbi, functionName: 'mintPrice' });
    const pfee = await pub.readContract({ address: tok, abi: tokAbi, functionName: 'protocolFee' });
    const gates = BigInt(ge32.gateCount);
    await pub.waitForTransactionReceipt({
      hash: await w.writeContract({
        address: tok,
        abi: tokAbi,
        functionName: 'mint',
        args: [NAND, gates],
        value: price * gates + pfee,
        ...GAS,
      }),
    });

    // 2. tape out the verdict circuit
    const sim = await pub.simulateContract({
      account: DEPLOYER,
      address: PROC,
      abi: procAbi,
      functionName: 'tapeout',
      args: [ge32.netlist as Hex, ge32.nIn, 1],
      value: fee,
      ...GAS,
    });
    const id = sim.result;
    await pub.waitForTransactionReceipt({ hash: await w.writeContract(sim.request) });
    const owner = await pub.readContract({
      address: PROC,
      abi: procAbi,
      functionName: 'ownerOf',
      args: [id],
    });
    expect(owner.toLowerCase()).to.equal(DEPLOYER.toLowerCase());
    const stored = await pub.readContract({
      address: PROC,
      abi: procAbi,
      functionName: 'netlist',
      args: [id],
    });
    expect(keccak256(stored)).to.equal(keccak256(ge32.netlist as Hex));

    // 3. deploy Staketape bound to it (constructor re-checks isCPU, shape and netlist hash)
    const st = await hre.viem.deployContract(
      'Staketape',
      [FACTORY, 86400n, 3600n, PROC, id, keccak256(ge32.netlist as Hex)],
      { client: { wallet: w }, ...GAS },
    );

    // 4. a real call on a real metric: "TapeOut on X Layer has at least N processors"
    const n = await pub.readContract({
      address: FACTORY,
      abi: factoryAbi,
      functionName: 'cpuCount',
    });
    const now = BigInt(await time.latest());
    const claim = {
      target: FACTORY as Hex,
      data: encodeFunctionData({ abi: factoryAbi, functionName: 'cpuCount' }),
      shift: 0,
      atMost: false,
      threshold: n,
      at: now + 600n,
    };
    const salt = keccak256('0x5a17');
    const h = keccak256(
      encodeAbiParameters(
        [
          { type: 'uint256' },
          { type: 'address' },
          { type: 'address' },
          { type: 'address' },
          { type: 'bytes32' },
          { type: 'uint8' },
          { type: 'bool' },
          { type: 'uint256' },
          { type: 'uint64' },
          { type: 'bytes32' },
        ],
        [
          BigInt(await pub.getChainId()),
          st.address,
          DEPLOYER,
          claim.target,
          keccak256(claim.data),
          0,
          false,
          n,
          claim.at,
          salt,
        ],
      ),
    );
    const stake = parseEther('0.0002');
    await st.write.commit([h, now + 60n], { value: stake, account: DEPLOYER, ...GAS });
    await time.increaseTo(now + 60n);
    await st.write.reveal([0n, claim, salt], { account: DEPLOYER, ...GAS });
    await time.increaseTo(claim.at);
    const tx = await st.write.resolve([0n], { account: DEPLOYER, ...GAS });
    const rc = await pub.waitForTransactionReceipt({ hash: tx });
    expect((await st.read.getCall([0n])).state).to.equal(3); // Hit
    await st.write.withdraw({ account: DEPLOYER, ...GAS });

    const left = await pub.getBalance({ address: DEPLOYER });
    console.log(
      `      processor ${PROC}: tapeout ${formatEther(fee)} + mint ${formatEther(price * gates + pfee)} OKB`,
    );
    console.log(
      `      verdict circuit #${id} (${gates} gates), resolve gas ${rc.gasUsed}, metric cpuCount = ${n}`,
    );
    console.log(
      `      spent ${formatEther(BUDGET - left)} OKB of ${formatEther(BUDGET)} (≈ $${(Number(formatEther(BUDGET - left)) * 80.46).toFixed(3)}); left ${formatEther(left)}`,
    );
    expect(left > 0n).to.equal(true);
  });
});
