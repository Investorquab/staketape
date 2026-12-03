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
import ge32 from './fixtures/ge32.json';

const GRACE = 86400n;
const WINDOW = 3600n;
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
  shift: number;
  atMost: boolean;
  threshold: bigint;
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
        { type: 'uint8' },
        { type: 'bool' },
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
        c.shift,
        c.atMost,
        c.threshold,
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
  const cid = await proc.read.nextId();
  await proc.write.tapeout([ge32.netlist as Hex, ge32.nIn, 1]);
  const st = await hre.viem.deployContract('Staketape', [
    factory.address,
    GRACE,
    WINDOW,
    proc.address,
    cid,
    keccak256(ge32.netlist as Hex),
  ]);
  const chainId = await pub.getChainId();
  return { alice: alice!, bob: bob!, pub, proc, factory, metric, st, cid, chainId };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

/** Commit a claim from `alice` and return everything needed to reveal it. */
async function commitClaim(
  ctx: Ctx,
  opts: {
    threshold?: bigint;
    atMost?: boolean;
    shift?: number;
    stake?: bigint;
    openIn?: bigint;
    atIn?: bigint;
    data?: Hex;
  } = {},
) {
  const now = BigInt(await time.latest());
  const claim: Claim = {
    target: ctx.metric.address,
    data: opts.data ?? READ,
    shift: opts.shift ?? 0,
    atMost: opts.atMost ?? false,
    threshold: opts.threshold ?? 5000n,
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
    const other = { ...c.claim, threshold: 4999n };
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

  it('deployment rejects a non-TapeOut processor, a latch circuit, or a different netlist', async () => {
    const ctx = await setup();
    const h = keccak256(ge32.netlist as Hex);
    await ctx.factory.write.setCPU([ctx.proc.address, false]);
    await expectRevert(
      hre.viem.deployContract('Staketape', [
        ctx.factory.address,
        GRACE,
        WINDOW,
        ctx.proc.address,
        ctx.cid,
        h,
      ]),
      'NotACPU',
    );
    await ctx.factory.write.setCPU([ctx.proc.address, true]);
    await expectRevert(
      hre.viem.deployContract('Staketape', [
        ctx.factory.address,
        GRACE,
        WINDOW,
        ctx.proc.address,
        ctx.cid,
        keccak256('0x00'),
      ]),
      'BadCircuit',
    );
    await ctx.proc.write.setState([ctx.cid, 1]);
    await expectRevert(
      hre.viem.deployContract('Staketape', [
        ctx.factory.address,
        GRACE,
        WINDOW,
        ctx.proc.address,
        ctx.cid,
        h,
      ]),
      'BadCircuit',
    );
  });

  it('exposes the verdict circuit for public verification', async () => {
    const ctx = await setup();
    expect(await ctx.st.read.width()).to.equal(32);
    expect(await ctx.st.read.netlistHash()).to.equal(keccak256(ge32.netlist as Hex));
    expect((await ctx.st.read.processor()).toLowerCase()).to.equal(ctx.proc.address.toLowerCase());
  });

  it('rejects a threshold wider than the circuit at reveal', async () => {
    const ctx = await setup();
    const c = await commitClaim(ctx, { threshold: 1n << 32n });
    await time.increaseTo(c.openTime);
    await expectRevert(ctx.st.write.reveal([c.id, c.claim, c.salt]), 'BadThreshold');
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
    const c = await commitClaim(ctx);
    await time.increaseTo(c.openTime);
    await ctx.st.write.reveal([c.id, c.claim, c.salt]);
    await ctx.metric.write.set([1n << 32n]);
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
      shift: 0,
      atMost: false,
      threshold: 5000n,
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

  it('verdicts match the rule (>= and <=, with shift; edges + fuzz)', async () => {
    const ctx = await setup();
    const max = (1n << 32n) - 1n;
    const r32 = () => BigInt(Math.floor(Math.random() * 2 ** 32));
    const cases: { raw: bigint; t: bigint; atMost: boolean; shift: number }[] = [];
    for (const t of [0n, 1n, 5000n, max - 1n, max])
      for (const d of [-1n, 0n, 1n]) {
        const v = t + d;
        if (v < 0n || v > max) continue;
        cases.push({ raw: v, t, atMost: false, shift: 0 }, { raw: v, t, atMost: true, shift: 0 });
      }
    for (let i = 0; i < 12; i++) {
      const t = r32();
      const v = i % 3 === 0 ? t : r32();
      cases.push({ raw: v << 18n, t, atMost: i % 2 === 0, shift: 18 }); // token-amount style
    }
    for (const k of cases) {
      const c = await commitClaim(ctx, { threshold: k.t, atMost: k.atMost, shift: k.shift });
      await time.increaseTo(c.openTime);
      await ctx.st.write.reveal([c.id, c.claim, c.salt]);
      await ctx.metric.write.set([k.raw]);
      await time.increaseTo(c.claim.at);
      await ctx.st.write.resolve([c.id]);
      const v = k.raw >> BigInt(k.shift);
      const want = k.atMost ? v <= k.t : v >= k.t;
      const st = (await ctx.st.read.getCall([c.id])).state;
      expect(st, `${v} ${k.atMost ? '<=' : '>='} ${k.t}`).to.equal(want ? S.Hit : S.Miss);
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
