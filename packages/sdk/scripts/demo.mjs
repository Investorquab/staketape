// Demo calls from the deploy wallet.
//   node scripts/demo.mjs post      seal the two demo calls (secrets kept in DEMO_SECRETS)
//   node scripts/demo.mjs advance   reveal / judge / collect whatever is due
//   node scripts/demo.mjs v1        judge and collect the calls left on the v1 contract
// Key: STAKETAPE_KEY_FILE. Secrets: DEMO_SECRETS (both outside the repo).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import {
  createPublicClient,
  createWalletClient,
  decodeEventLog,
  http,
  parseEther,
  formatEther,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  xlayer,
  DEPLOYMENT,
  staketapeAbi,
  PRESETS,
  encodeRule,
  hashClaim,
  newSalt,
  readCalls,
  phaseOf,
  parseUnits,
} from '../dist/index.js';
import deployment from '../src/deployment.json' with { type: 'json' };

const mode = process.argv[2];
const SECRETS = process.env.DEMO_SECRETS;
const account = privateKeyToAccount(
  JSON.parse(readFileSync(process.env.STAKETAPE_KEY_FILE, 'utf8')).privateKey,
);
const pub = createPublicClient({ chain: xlayer, transport: http() });
const wallet = createWalletClient({ chain: xlayer, transport: http(), account });
const st = { address: DEPLOYMENT.staketape, abi: staketapeAbi };
const load = () => (existsSync(SECRETS) ? JSON.parse(readFileSync(SECRETS, 'utf8')) : []);
const save = (s) =>
  writeFileSync(
    SECRETS,
    JSON.stringify(s, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2),
    { mode: 0o600 },
  );
const fees = async () => {
  const g = await pub.getGasPrice();
  return { maxFeePerGas: g * 3n, maxPriorityFeePerGas: g / 10n + 1n };
};
const send = async (label, req) => {
  const hash = await wallet.writeContract({ ...st, ...(await fees()), ...req });
  const rc = await pub.waitForTransactionReceipt({ hash });
  if (rc.status !== 'success') throw new Error(`${label} failed ${hash}`);
  console.log(`  ✔ ${label}: ${hash}`);
  return rc;
};

if (mode === 'post') {
  const secrets = load();
  const now = Number((await pub.getBlock()).timestamp);
  const procs = PRESETS.find((p) => p.id === 'tapeout-processors');
  const weth = PRESETS.find((p) => p.id === 'supply-weth');
  // Real predictions: processors grew about 4 a day this week; WETH supply is 308 today.
  const at = Number(process.env.MEASURE_AT ?? Date.UTC(2026, 11, 4, 16, 0) / 1000);
  const P = (id) => PRESETS.find((p) => p.id === id);
  const soon = now + Number(process.env.MEASURE_IN ?? 3000); // short calls, judged the same day
  const open = now + 240;
  const PLANS = {
    // the first two v2 calls: real predictions measured the next day
    tomorrow: [
      { m: procs, rule: encodeRule('>=', 482n), open, at, text: 'at least 482' },
      { m: weth, rule: encodeRule('<=', parseUnits('330', 18)), open, at, text: 'at most 330' },
    ],
    // team wallet: one that should hold, one wrong on purpose, one never revealed on purpose
    'team-today': [
      {
        m: P('supply-usdt'),
        rule: encodeRule('>=', parseUnits('3000000', 6)),
        open,
        at: soon,
        text: 'at least 3,000,000',
      },
      {
        m: P('supply-wokb'),
        rule: encodeRule('<=', parseUnits('250000', 18)),
        open,
        at: soon,
        text: 'at most 250,000',
      },
      {
        m: procs,
        rule: encodeRule('>=', 479n),
        open,
        at: soon,
        text: 'at least 479',
        noReveal: true,
      },
    ],
    // a second caller
    'b-today': [
      { m: procs, rule: encodeRule('>=', 480n), open, at: soon, text: 'at least 480' },
      {
        m: P('supply-usdc'),
        rule: encodeRule('>=', parseUnits('750000', 6)),
        open,
        at: soon,
        text: 'at least 750,000',
      },
      {
        m: weth,
        rule: encodeRule('>=', parseUnits('300', 18)),
        open,
        at: soon,
        text: 'at least 300',
      },
    ],
  };
  const plans = PLANS[process.env.PLAN ?? 'tomorrow'];
  if (!plans) throw new Error(`unknown PLAN; one of ${Object.keys(PLANS).join(', ')}`);
  for (const p of plans) {
    const claim = {
      target: p.m.target,
      data: p.m.data,
      shift: p.rule.shift,
      atMost: p.rule.atMost,
      threshold: p.rule.threshold,
      at: BigInt(p.at),
    };
    const salt = newSalt();
    const commitHash = hashClaim(196, DEPLOYMENT.staketape, account.address, claim, salt);
    const entry = {
      commitHash,
      claim,
      salt,
      label: `${p.m.label} ${p.text}`,
      contract: DEPLOYMENT.staketape,
      caller: account.address,
      noReveal: !!p.noReveal,
    };
    secrets.push(entry);
    save(secrets); // before sending
    const rc = await send(`seal "${entry.label}"`, {
      functionName: 'commit',
      args: [commitHash, BigInt(p.open)],
      value: parseEther('0.0002'),
    });
    for (const l of rc.logs) {
      try {
        const ev = decodeEventLog({ abi: staketapeAbi, data: l.data, topics: l.topics });
        if (ev.eventName === 'Committed') entry.id = Number(ev.args.id);
      } catch {}
    }
    save(secrets);
    console.log(`    call #${entry.id}, opens in ${p.open - now}s, measured in ${p.at - now}s`);
  }
} else if (mode === 'advance') {
  const secrets = load();
  const now = Number((await pub.getBlock()).timestamp);
  for (const c of await readCalls(pub)) {
    if (c.caller.toLowerCase() !== account.address.toLowerCase()) continue;
    const ph = phaseOf(c, now);
    const s = secrets.find((x) => x.commitHash.toLowerCase() === c.commitHash.toLowerCase());
    if (ph.kind === 'revealable' && s?.noReveal)
      console.log(`  #${c.id}: left unrevealed on purpose`);
    else if (ph.kind === 'forfeitable') {
      await send(`forfeit #${c.id}`, { functionName: 'forfeit', args: [BigInt(c.id)] });
    } else if (ph.kind === 'revealable' && s) {
      const claim = { ...s.claim, threshold: BigInt(s.claim.threshold), at: BigInt(s.claim.at) };
      await send(`reveal #${c.id}`, {
        functionName: 'reveal',
        args: [BigInt(c.id), claim, s.salt],
      });
    } else if (ph.kind === 'resolvable') {
      await send(`judge #${c.id}`, {
        functionName: 'resolve',
        args: [BigInt(c.id)],
        gas: 1_500_000n,
      });
    } else console.log(`  #${c.id}: ${ph.kind}${ph.outcome ? ' ' + ph.outcome : ''}`);
  }
  const owed = await pub.readContract({
    ...st,
    functionName: 'withdrawable',
    args: [account.address],
  });
  if (owed > 0n)
    await send(`collect ${formatEther(owed)} OKB`, { functionName: 'withdraw', args: [] });
} else if (mode === 'v1') {
  // v1 has no judging window. Judge whatever is due there and collect.
  const v1 = { address: deployment.v1.staketape, abi: staketapeAbi };
  const n = await pub.readContract({ ...v1, functionName: 'callCount' });
  const now = Number((await pub.getBlock()).timestamp);
  for (let id = 0n; id < n; id++) {
    const k = await pub.readContract({ ...v1, functionName: 'getCall', args: [id] });
    const c = await pub.readContract({ ...v1, functionName: 'getClaim', args: [id] });
    if (k.state === 2 && now >= Number(c.at)) {
      const hash = await wallet.writeContract({
        ...v1,
        ...(await fees()),
        functionName: 'resolve',
        args: [id],
        gas: 1_500_000n,
      });
      await pub.waitForTransactionReceipt({ hash });
      console.log(`  ✔ v1 judge #${id}: ${hash}`);
    } else
      console.log(
        `  v1 #${id}: state ${k.state}${k.state === 2 ? `, measured at ${new Date(Number(c.at) * 1000).toISOString()}` : ''}`,
      );
  }
  const owed = await pub.readContract({
    ...v1,
    functionName: 'withdrawable',
    args: [account.address],
  });
  if (owed > 0n) {
    const hash = await wallet.writeContract({
      ...v1,
      ...(await fees()),
      functionName: 'withdraw',
      args: [],
    });
    await pub.waitForTransactionReceipt({ hash });
    console.log(`  ✔ v1 collect ${formatEther(owed)} OKB: ${hash}`);
  }
} else console.log('usage: demo.mjs post|advance|v1');
console.log('  balance', formatEther(await pub.getBalance({ address: account.address })), 'OKB');
