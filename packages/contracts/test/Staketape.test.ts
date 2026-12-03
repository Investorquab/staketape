import { expect } from 'chai';
import hre from 'hardhat';
import { time } from '@nomicfoundation/hardhat-network-helpers';
import {
  encodeAbiParameters,
  encodeFunctionData,
  keccak256,
  parseAbi,
  parseEther,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem';
import circuits from './fixtures/circuits.json';

const GRACE = 86400n;
const BURN = '0x000000000000000000000000000000000000dEaD';
const metricAbi = parseAbi(['function read() view returns (uint256)']);
const READ = encodeFunctionData({ abi: metricAbi, functionName: 'read' });

enum S {
  None,
  Committed,
  Revealed,
  Hit,
  Miss,
  Forfeited,
  Void,
}

interface Claim {
  target: Address;
  data: Hex;
  processor: Address;
  circuitId: bigint;
  at: bigint;
}

/** Client-side commitment hash; must equal Staketape.hashClaim. */
function hashClaim(chainId: number, st: Address, caller: Address, c: Claim, salt: Hex): Hex {
  return keccak256(
    encodeAbiParameters(
      [
        { type: 'uint256' },
        { type: 'address' },
        { type: 'address' },
        { type: 'address' },
        { type: 'bytes32' },
        { type: 'address' },
        { type: 'uint256' },
        { type: 'uint64' },
        { type: 'bytes32' },
      ],
      [
        BigInt(chainId),
        st,
        caller,
        c.target,
        keccak256(c.data),
        c.processor,
        c.circuitId,
        c.at,
        salt,
      ],
    ),
  );
}

async function expectRevert(p: Promise<unknown>, name: string) {
  try {
    await p;
  } catch (e) {
    expect(String((e as Error).message)).to.include(name);
    return;
  }
  expect.fail(`expected revert ${name}`);
}

const salt = (n: number) => `0x${n.toString(16).padStart(64, '0')}` as Hex;

async function setup() {
  const [alice, bob] = await hre.viem.getWalletClients();
  const pub = await hre.viem.getPublicClient();
  const proc = await hre.viem.deployContract('MockProcessor');
  const factory = await hre.viem.deployContract('MockFactory');
  await factory.write.setCPU([proc.address, true]);
  const metric = await hre.viem.deployContract('MockMetric');
  const st = await hre.viem.deployContract('Staketape', [factory.address, GRACE]);
  const ids: bigint[] = [];
  for (const c of circuits) {
    const next = await proc.read.nextId();
    await proc.write.tapeout([c.netlist as Hex, c.nIn, 1]);
    ids.push(next);
  }
  const chainId = await pub.getChainId();
  return { alice: alice!, bob: bob!, pub, proc, factory, metric, st, ids, chainId };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

/** Commit a claim from `alice` and return everything needed to reveal it. */
async function commitClaim(
  ctx: Ctx,
  opts: { circuit?: number; stake?: bigint; openIn?: bigint; atIn?: bigint; data?: Hex } = {},
) {
  const now = BigInt(await time.latest());
  const claim: Claim = {
    target: ctx.metric.address,
    data: opts.data ?? READ,
    processor: ctx.proc.address,
    circuitId: ctx.ids[opts.circuit ?? 0]!,
    at: now + (opts.atIn ?? 3600n),
  };
  const s = salt(Math.floor(Math.random() * 1e9));
  const h = hashClaim(ctx.chainId, ctx.st.address, ctx.alice.account.address, claim, s);
  const openTime = now + (opts.openIn ?? 60n);
  const id = await ctx.st.read.callCount();
  await ctx.st.write.commit([h, openTime], { value: opts.stake ?? parseEther('0.001') });
  return { id, claim, salt: s, openTime, hash: h };
}

describe('Staketape', () => {
  it('client hash matches the contract hash', async () => {
    const ctx = await setup();
    const c = await commitClaim(ctx);
    const onchain = await ctx.st.read.hashClaim([ctx.alice.account.address, c.claim, c.salt]);
    expect(onchain).to.equal(c.hash);
  });

  it('full lifecycle: commit → reveal → resolve HIT → stake withdrawable', async () => {
    const ctx = await setup();
    const stake = parseEther('0.001');
    const c = await commitClaim(ctx, { stake }); // rule: value >= 5000 (16-bit)
    await expectRevert(ctx.st.write.reveal([c.id, c.claim, c.salt]), 'NotOpenYet');
    await time.increaseTo(c.openTime);
    await ctx.st.write.reveal([c.id, c.claim, c.salt]);
    await expectRevert(ctx.st.write.resolve([c.id]), 'TooEarly');
    await ctx.metric.write.set([5000n]);
    await time.increaseTo(c.claim.at);
    await ctx.st.write.resolve([c.id], { account: ctx.bob.account }); // anyone can resolve
    const call = await ctx.st.read.getCall([c.id]);
    expect(call.state).to.equal(S.Hit);
    const [measured] = await ctx.st.read.resolutions([c.id]);
    expect(measured).to.equal(5000n);
    const rec = await ctx.st.read.records([ctx.alice.account.address]);
    expect(rec[0]).to.equal(1); // calls
    expect(rec[1]).to.equal(1); // hits
    expect(await ctx.st.read.withdrawable([ctx.alice.account.address])).to.equal(stake);
    const before = await ctx.pub.getBalance({ address: ctx.alice.account.address });
    await ctx.st.write.withdraw();
    const after = await ctx.pub.getBalance({ address: ctx.alice.account.address });
    expect(after > before).to.equal(true);
    await expectRevert(ctx.st.write.withdraw(), 'NothingToWithdraw');
  });

  it('MISS burns the stake', async () => {
    const ctx = await setup();
    const stake = parseEther('0.002');
    const c = await commitClaim(ctx, { stake });
    await time.increaseTo(c.openTime);
    await ctx.st.write.reveal([c.id, c.claim, c.salt]);
    await ctx.metric.write.set([4999n]);
    await time.increaseTo(c.claim.at);
    await ctx.st.write.resolve([c.id]);
    expect((await ctx.st.read.getCall([c.id])).state).to.equal(S.Miss);
    expect(await ctx.st.read.withdrawable([ctx.alice.account.address])).to.equal(0n);
    expect(await ctx.st.read.withdrawable([BURN])).to.equal(stake);
    await ctx.st.write.withdrawBurned({ account: ctx.bob.account });
    expect(await ctx.pub.getBalance({ address: BURN })).to.equal(stake);
    const rec = await ctx.st.read.records([ctx.alice.account.address]);
    expect(rec[2]).to.equal(1); // misses
    expect(rec[6]).to.equal(stake); // burned
  });

  it('unrevealed calls are forfeited after the grace period (by anyone)', async () => {
    const ctx = await setup();
    const c = await commitClaim(ctx);
    await time.increaseTo(c.openTime);
    await expectRevert(ctx.st.write.forfeit([c.id]), 'RevealWindowOpen');
    await time.increaseTo(c.openTime + GRACE);
    await expectRevert(ctx.st.write.reveal([c.id, c.claim, c.salt]), 'RevealWindowClosed');
    await ctx.st.write.forfeit([c.id], { account: ctx.bob.account });
    expect((await ctx.st.read.getCall([c.id])).state).to.equal(S.Forfeited);
    expect((await ctx.st.read.records([ctx.alice.account.address]))[3]).to.equal(1);
    await expectRevert(ctx.st.write.forfeit([c.id]), 'WrongState');
  });

  it('a different claim or salt does not open the commitment', async () => {
    const ctx = await setup();
    const c = await commitClaim(ctx);
    await time.increaseTo(c.openTime);
    await expectRevert(ctx.st.write.reveal([c.id, c.claim, salt(1)]), 'HashMismatch');
    const other = { ...c.claim, circuitId: ctx.ids[1]! };
    await expectRevert(ctx.st.write.reveal([c.id, other, c.salt]), 'HashMismatch');
  });

  it('hash binds the caller: a copied commitment cannot be revealed for someone else', async () => {
    const ctx = await setup();
    const c = await commitClaim(ctx);
    // Bob copies Alice's hash into his own call
    const now = BigInt(await time.latest());
    const bobId = await ctx.st.read.callCount();
    await ctx.st.write.commit([c.hash, now + 60n], { account: ctx.bob.account });
    await time.increaseTo(now + 60n);
    await expectRevert(ctx.st.write.reveal([bobId, c.claim, c.salt]), 'HashMismatch');
  });

  it('rejects a processor that is not a genuine TapeOut CPU', async () => {
    const ctx = await setup();
    await ctx.factory.write.setCPU([ctx.proc.address, false]);
    const c = await commitClaim(ctx);
    await time.increaseTo(c.openTime);
    await expectRevert(ctx.st.write.reveal([c.id, c.claim, c.salt]), 'NotACPU');
  });

  it('rejects circuits with latches', async () => {
    const ctx = await setup();
    await ctx.proc.write.setState([ctx.ids[0]!, 1]);
    const c = await commitClaim(ctx);
    await time.increaseTo(c.openTime);
    await expectRevert(ctx.st.write.reveal([c.id, c.claim, c.salt]), 'BadCircuit');
  });

  it('rejects measurement times not after the commit', async () => {
    const ctx = await setup();
    const c = await commitClaim(ctx, { atIn: 0n });
    await time.increaseTo(c.openTime);
    await expectRevert(ctx.st.write.reveal([c.id, c.claim, c.salt]), 'BadMeasurementTime');
  });

  it('rejects open times in the past or too far out', async () => {
    const ctx = await setup();
    const now = BigInt(await time.latest());
    await expectRevert(ctx.st.write.commit([salt(9), now - 10n]), 'BadOpenTime');
    await expectRevert(ctx.st.write.commit([salt(9), now + 400n * 86400n]), 'BadOpenTime');
  });

  for (const [mode, label] of [
    [1, 'reverting'],
    [2, 'short-return'],
    [3, 'gas-burning'],
  ] as const) {
    it(`a ${label} metric voids the call and refunds the stake`, async () => {
      const ctx = await setup();
      const stake = parseEther('0.001');
      const c = await commitClaim(ctx, { stake });
      await time.increaseTo(c.openTime);
      await ctx.st.write.reveal([c.id, c.claim, c.salt]);
      await ctx.metric.write.setMode([mode]);
      await time.increaseTo(c.claim.at);
      await ctx.st.write.resolve([c.id], { gas: 3_000_000n });
      expect((await ctx.st.read.getCall([c.id])).state).to.equal(S.Void);
      expect(await ctx.st.read.withdrawable([ctx.alice.account.address])).to.equal(stake);
    });
  }

  it('a value too wide for the circuit voids the call', async () => {
    const ctx = await setup();
    const c = await commitClaim(ctx, { circuit: 1 }); // 8-bit rule
    await time.increaseTo(c.openTime);
    await ctx.st.write.reveal([c.id, c.claim, c.salt]);
    await ctx.metric.write.set([256n]);
    await time.increaseTo(c.claim.at);
    await ctx.st.write.resolve([c.id]);
    expect((await ctx.st.read.getCall([c.id])).state).to.equal(S.Void);
  });

  it('a caller that refuses ETH cannot block resolution (pull payments)', async () => {
    const ctx = await setup();
    const rc = await hre.viem.deployContract('RefusingCaller');
    const now = BigInt(await time.latest());
    const claim: Claim = {
      target: ctx.metric.address,
      data: READ,
      processor: ctx.proc.address,
      circuitId: ctx.ids[0]!,
      at: now + 3600n,
    };
    const h = hashClaim(ctx.chainId, ctx.st.address, rc.address, claim, salt(7));
    await rc.write.commit([ctx.st.address, h, now + 60n], { value: parseEther('0.001') });
    await time.increaseTo(now + 60n);
    await ctx.st.write.reveal([0n, claim, salt(7)]);
    await ctx.metric.write.set([9999n]);
    await time.increaseTo(claim.at);
    await ctx.st.write.resolve([0n]);
    expect((await ctx.st.read.getCall([0n])).state).to.equal(S.Hit);
    await expectRevert(rc.write.withdrawFrom([ctx.st.address]), 'withdraw failed');
  });

  it('cannot resolve twice or resolve an unknown call', async () => {
    const ctx = await setup();
    const c = await commitClaim(ctx);
    await time.increaseTo(c.openTime);
    await ctx.st.write.reveal([c.id, c.claim, c.salt]);
    await time.increaseTo(c.claim.at);
    await ctx.st.write.resolve([c.id]);
    await expectRevert(ctx.st.write.resolve([c.id]), 'WrongState');
    await expectRevert(ctx.st.write.resolve([99n]), 'UnknownCall');
  });

  it('verdicts match the rule for every fixture circuit (fuzzed values)', async () => {
    const ctx = await setup();
    const cmp = (op: string, v: bigint, t: bigint) =>
      op === '>='
        ? v >= t
        : op === '<'
          ? v < t
          : op === '=='
            ? v === t
            : op === '>'
              ? v > t
              : op === '<='
                ? v <= t
                : false;
    for (let k = 0; k < circuits.length; k++) {
      const fx = circuits[k]!;
      const t = BigInt(fx.threshold);
      const max = (1n << BigInt(fx.width)) - 1n;
      const values = [0n, max, t, t > 0n ? t - 1n : 0n, t < max ? t + 1n : max];
      for (let i = 0; i < 4; i++) values.push(BigInt(Math.floor(Math.random() * Number(max + 1n))));
      for (const v of values) {
        const c = await commitClaim(ctx, { circuit: k });
        await time.increaseTo(c.openTime);
        await ctx.st.write.reveal([c.id, c.claim, c.salt]);
        await ctx.metric.write.set([v]);
        await time.increaseTo(c.claim.at);
        await ctx.st.write.resolve([c.id]);
        const st = (await ctx.st.read.getCall([c.id])).state;
        expect(st, `${fx.op} ${t} @ ${v}`).to.equal(cmp(fx.op, v, t) ? S.Hit : S.Miss);
      }
    }
  });

  it('has no owner or admin surface', async () => {
    const ctx = await setup();
    const abi = (await hre.artifacts.readArtifact('Staketape')).abi as { name?: string }[];
    const names = abi.map((x) => x.name ?? '');
    for (const bad of ['owner', 'transferOwnership', 'pause', 'upgradeTo', 'setGrace', 'sweep'])
      expect(names).to.not.include(bad);
    expect(await ctx.st.read.factory()).to.not.equal(zeroAddress);
  });
});
