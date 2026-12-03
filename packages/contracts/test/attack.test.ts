// Attack audit regressions (see AUDIT.md). Each test is an attack that must fail.
import { expect } from 'chai';
import hre from 'hardhat';
import { time } from '@nomicfoundation/hardhat-network-helpers';
import {
  encodeAbiParameters,
  encodeFunctionData,
  keccak256,
  parseAbi,
  parseEther,
  type Address,
  type Hex,
} from 'viem';
import ge32 from './fixtures/ge32.json';

const READ = encodeFunctionData({
  abi: parseAbi(['function read() view returns (uint256)']),
  functionName: 'read',
});
const WINDOW = 3600n;
const HIT = 3;
const MISS = 4;

async function setup() {
  const [alice] = await hre.viem.getWalletClients();
  const pub = await hre.viem.getPublicClient();
  const proc = await hre.viem.deployContract('MockProcessor');
  const factory = await hre.viem.deployContract('MockFactory');
  await factory.write.setCPU([proc.address, true]);
  const metric = await hre.viem.deployContract('MockMetric');
  const cid = await proc.read.nextId();
  await proc.write.tapeout([ge32.netlist as Hex, ge32.nIn, 1]);
  const st = await hre.viem.deployContract('Staketape', [
    factory.address,
    86400n,
    WINDOW,
    proc.address,
    cid,
    keccak256(ge32.netlist as Hex),
  ]);
  return { alice: alice!, pub, proc, metric, st, chainId: await pub.getChainId() };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

/** Alice calls "value >= 5000"; at measurement time the value is `at`. */
async function revealedCall(ctx: Ctx, valueAtMeasurement: bigint) {
  const now = BigInt(await time.latest());
  const claim = {
    target: ctx.metric.address as Address,
    data: READ as Hex,
    shift: 0,
    atMost: false,
    threshold: 5000n,
    at: now + 3600n,
  };
  const s = `0x${'11'.repeat(32)}` as Hex;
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
        BigInt(ctx.chainId),
        ctx.st.address,
        ctx.alice.account.address,
        claim.target,
        keccak256(claim.data),
        claim.shift,
        claim.atMost,
        claim.threshold,
        claim.at,
        s,
      ],
    ),
  );
  await ctx.st.write.commit([h, now + 60n], { value: parseEther('0.001') });
  await time.increaseTo(now + 60n);
  await ctx.st.write.reveal([0n, claim, s]);
  await ctx.metric.write.set([valueAtMeasurement]);
  await time.increaseTo(claim.at);
  return claim;
}

/** Every gas limit (in steps) at which resolve() would succeed, with the state it would record. */
async function outcomesByGas(ctx: Ctx, from: bigint, to: bigint, step: bigint) {
  const seen = new Set<number>();
  for (let g = from; g <= to; g += step) {
    try {
      const r = await ctx.pub.simulateContract({
        address: ctx.st.address,
        abi: ctx.st.abi,
        functionName: 'resolve',
        args: [0n],
        gas: g,
        account: ctx.alice.account.address,
      });
      seen.add(Number(r.result));
    } catch {
      /* this gas limit fails outright */
    }
  }
  return seen;
}

describe('attack audit', function () {
  this.timeout(600_000);
  it('a losing caller cannot buy a refund by starving the circuit of gas', async () => {
    const ctx = await setup();
    await ctx.proc.write.setBurn([60_000n]); // an expensive circuit evaluation (about 6M gas)
    await revealedCall(ctx, 4999n);
    const seen = await outcomesByGas(ctx, 500_000n, 12_000_000n, 500_000n);
    expect([...seen]).to.deep.equal([MISS]); // never Void, at any gas limit
  });

  it('a losing caller cannot buy a refund by starving the metric of gas', async () => {
    const ctx = await setup();
    await revealedCall(ctx, 4999n);
    const seen = await outcomesByGas(ctx, 60_000n, 1_000_000n, 20_000n);
    expect([...seen]).to.deep.equal([MISS]);
  });

  it('waiting for the number to move does not turn a miss into a hit', async () => {
    const ctx = await setup();
    const claim = await revealedCall(ctx, 4999n);
    // Wrong at the measurement time; the caller waits until the number looks right.
    await time.increaseTo(claim.at + WINDOW);
    await ctx.metric.write.set([5000n]);
    await ctx.st.write.resolve([0n]);
    expect((await ctx.st.read.getCall([0n])).state).to.equal(MISS);
  });

  it('a call judged inside the window keeps its hit', async () => {
    const ctx = await setup();
    const claim = await revealedCall(ctx, 5000n);
    await time.increaseTo(claim.at + WINDOW - 2n);
    await ctx.st.write.resolve([0n]);
    expect((await ctx.st.read.getCall([0n])).state).to.equal(HIT);
  });
});
