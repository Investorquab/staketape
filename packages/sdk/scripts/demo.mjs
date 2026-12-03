// Demo calls from the deploy wallet.
//   node scripts/demo.mjs post      seal the two demo calls (secrets kept in DEMO_SECRETS)
//   node scripts/demo.mjs advance   reveal / judge / collect whatever is due
// Key: STAKETAPE_KEY_FILE. Secrets: DEMO_SECRETS (both outside the repo).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createPublicClient, createWalletClient, decodeEventLog, http, parseEther, formatEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  xlayer, DEPLOYMENT, staketapeAbi, PRESETS, encodeRule, hashClaim, newSalt, readMetric, readCalls, phaseOf,
} from '../dist/index.js';

const mode = process.argv[2];
const SECRETS = process.env.DEMO_SECRETS;
const account = privateKeyToAccount(JSON.parse(readFileSync(process.env.STAKETAPE_KEY_FILE, 'utf8')).privateKey);
const pub = createPublicClient({ chain: xlayer, transport: http() });
const wallet = createWalletClient({ chain: xlayer, transport: http(), account });
const st = { address: DEPLOYMENT.staketape, abi: staketapeAbi };
const load = () => (existsSync(SECRETS) ? JSON.parse(readFileSync(SECRETS, 'utf8')) : []);
const save = (s) => writeFileSync(SECRETS, JSON.stringify(s, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2), { mode: 0o600 });
const fees = async () => { const g = await pub.getGasPrice(); return { maxFeePerGas: g * 3n, maxPriorityFeePerGas: g / 10n + 1n }; };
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
  const calls = PRESETS.find((p) => p.id === 'staketape-calls');
  const plans = [
    { m: procs, rule: encodeRule('>=', await readMetric(pub, procs.target, procs.data)), open: now + 180, at: now + 600 },
    { m: calls, rule: encodeRule('>=', 2n), open: now + 300, at: now + 86400 },
  ];
  for (const p of plans) {
    const claim = { target: p.m.target, data: p.m.data, shift: p.rule.shift, atMost: p.rule.atMost, threshold: p.rule.threshold, at: BigInt(p.at) };
    const salt = newSalt();
    const commitHash = hashClaim(196, DEPLOYMENT.staketape, account.address, claim, salt);
    const entry = { commitHash, claim, salt, label: `${p.m.label} >= ${p.rule.threshold}` };
    secrets.push(entry);
    save(secrets); // before sending
    const rc = await send(`seal "${entry.label}"`, { functionName: 'commit', args: [commitHash, BigInt(p.open)], value: parseEther('0.0002') });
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
    if (ph.kind === 'revealable' && s) {
      const claim = { ...s.claim, threshold: BigInt(s.claim.threshold), at: BigInt(s.claim.at) };
      await send(`reveal #${c.id}`, { functionName: 'reveal', args: [BigInt(c.id), claim, s.salt] });
    } else if (ph.kind === 'resolvable') {
      await send(`judge #${c.id}`, { functionName: 'resolve', args: [BigInt(c.id)], gas: 1_500_000n });
    } else console.log(`  #${c.id}: ${ph.kind}${ph.outcome ? ' ' + ph.outcome : ''}`);
  }
  const owed = await pub.readContract({ ...st, functionName: 'withdrawable', args: [account.address] });
  if (owed > 0n) await send(`collect ${formatEther(owed)} OKB`, { functionName: 'withdraw', args: [] });
} else console.log('usage: demo.mjs post|advance');
console.log('  balance', formatEther(await pub.getBalance({ address: account.address })), 'OKB');
