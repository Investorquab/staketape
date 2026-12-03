import { useEffect, useMemo, useState } from 'react';
import { isAddress, type Address } from 'viem';
import {
  DEPLOYMENT,
  encodeRule,
  formatUnits,
  hashClaim,
  judge,
  metricBuilders,
  newSalt,
  parseUnits,
  PRESETS,
  readMetric,
  TOKEN_SYMBOLS,
  type Metric,
  type Op,
} from '@staketape/sdk';
import { commitCall, errorText } from '../lib/actions';
import { exportSecrets, saveSecret } from '../lib/secrets';
import { pub } from '../lib/wallet';
import { useWallet } from '../components/parts';

const OPS: { op: Op; word: string }[] = [
  { op: '>=', word: 'at least' },
  { op: '>', word: 'more than' },
  { op: '<=', word: 'at most' },
  { op: '<', word: 'less than' },
];

const toLocalInput = (t: number) => {
  const d = new Date(t * 1000);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
const fromLocalInput = (s: string) => Math.floor(new Date(s).getTime() / 1000);

export function NewCall() {
  const { wallet, address, connect } = useWallet();
  const [kind, setKind] = useState<string>(PRESETS[0]!.id);
  const [who, setWho] = useState('');
  const [op, setOp] = useState<Op>('>=');
  const [target, setTarget] = useState('');
  const now = Math.floor(Date.now() / 1000);
  const [openAt, setOpenAt] = useState(toLocalInput(now + 15 * 60));
  const [measureAt, setMeasureAt] = useState(toLocalInput(now + 24 * 3600));
  const [stake, setStake] = useState('0.0002');
  const [current, setCurrent] = useState<bigint | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [done, setDone] = useState<{ id: number; tx: string } | null>(null);

  const metric: Metric | null = useMemo(() => {
    const p = PRESETS.find((x) => x.id === kind);
    if (p) return p;
    if (!isAddress(who)) return null;
    if (kind === 'okb-balance') return metricBuilders.okbBalance(who as Address);
    const sym = kind.replace('balance-', '').toUpperCase() as (typeof TOKEN_SYMBOLS)[number];
    return metricBuilders.tokenBalance(sym, who as Address);
  }, [kind, who]);

  useEffect(() => {
    setCurrent(null);
    if (!metric) return;
    let live = true;
    readMetric(pub, metric.target, metric.data)
      .then((v) => live && setCurrent(v))
      .catch(() => live && setCurrent(null));
    return () => {
      live = false;
    };
  }, [metric]);

  // Validate everything into one plan, or one clear problem.
  const plan = useMemo(() => {
    if (!metric) return { error: 'Enter the address whose balance you are calling.' };
    let raw: bigint;
    try {
      raw = parseUnits(target, metric.decimals);
    } catch (e) {
      return { error: target ? `Target: ${(e as Error).message}.` : 'Enter a target number.' };
    }
    let rule;
    try {
      rule = encodeRule(op, raw, DEPLOYMENT.width);
    } catch (e) {
      return { error: (e as Error).message };
    }
    const open = fromLocalInput(openAt);
    const at = fromLocalInput(measureAt);
    const t = Math.floor(Date.now() / 1000);
    if (!(open > t + 60)) return { error: 'The open time must be at least a minute from now.' };
    if (!(at > t + 60)) return { error: 'The measurement time must be in the future.' };
    if (open > at)
      return {
        error: 'The reveal must open before the measurement time, or the call cannot be judged.',
      };
    if (at > t + 365 * 86400 || open > t + 365 * 86400)
      return { error: 'Keep both times within a year.' };
    let stakeWei: bigint;
    try {
      stakeWei = parseUnits(stake || '0', 18);
    } catch {
      return { error: 'Enter the stake as a number of OKB.' };
    }
    const nowVerdict = current === null ? null : judge(rule, current, DEPLOYMENT.width);
    return { metric, rule, open, at, stakeWei, nowVerdict };
  }, [metric, target, op, openAt, measureAt, stake, current]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if ('error' in plan) return;
    setMsg(null);
    setBusy(true);
    try {
      const w = wallet;
      const me = address;
      if (!w || !me) {
        await connect();
        setBusy(false);
        setMsg('Wallet connected. Check the details and press "Seal call" again.');
        return;
      }
      const claim = {
        target: plan.metric.target,
        data: plan.metric.data,
        shift: plan.rule.shift,
        atMost: plan.rule.atMost,
        threshold: plan.rule.threshold,
        at: BigInt(plan.at),
      };
      const salt = newSalt();
      const commitHash = hashClaim(DEPLOYMENT.chainId, DEPLOYMENT.staketape, me, claim, salt);
      // Save the secret BEFORE sending, so a crash mid-transaction cannot lose it.
      const secret = {
        commitHash,
        caller: me,
        claim,
        salt,
        metricId: plan.metric.id,
        savedAt: Date.now(),
      };
      saveSecret(secret);
      const r = await commitCall(w, commitHash, BigInt(plan.open), plan.stakeWei);
      saveSecret({ ...secret, id: r.id });
      setDone(r);
    } catch (err) {
      setMsg(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (done)
    return (
      <article className="narrow">
        <h1>Call #{done.id} is sealed.</h1>
        <p className="lede">
          Your claim is on X Layer as a hash. Nobody can read it, and you can't change it.
        </p>
        <p className="warning">
          This browser holds the secret that reveals it. If you lose it, you can't reveal the call
          and the stake burns. Download a backup now.
        </p>
        <p className="hero-actions">
          <button
            className="button primary"
            onClick={() => exportSecrets(`staketape-call-${done.id}.json`)}
          >
            Download backup
          </button>
          <a className="button" href={`#/call/${done.id}`}>
            View call #{done.id}
          </a>
        </p>
      </article>
    );

  const ready = !('error' in plan);
  return (
    <article className="narrow">
      <h1>Make a call</h1>
      <p className="lede">
        Pick a number that lives on X Layer, say where it will be, and put OKB behind it. The claim
        stays sealed until the open time.
      </p>
      <form className="form panel" onSubmit={submit}>
        <label>
          What are you calling?
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
            <option value="okb-balance">OKB balance of an address</option>
            {TOKEN_SYMBOLS.map((s) => (
              <option key={s} value={`balance-${s.toLowerCase()}`}>
                {s} balance of an address
              </option>
            ))}
          </select>
        </label>
        {!PRESETS.some((p) => p.id === kind) && (
          <label>
            Address
            <input
              className="mono"
              value={who}
              onChange={(e) => setWho(e.target.value.trim())}
              placeholder="0x…"
              spellCheck={false}
            />
          </label>
        )}
        {address &&
          metric &&
          metric.data.toLowerCase().includes(address.slice(2).toLowerCase()) && (
            <p className="warning">
              This is your own balance, which you can move yourself. The call will be marked as one
              you control.
            </p>
          )}
        {metric && (
          <p className="hint">
            Right now:{' '}
            {current === null
              ? 'reading…'
              : `${formatUnits(current, metric.decimals)} ${metric.unit}`}
          </p>
        )}
        <fieldset className="rule">
          <legend>It will be</legend>
          <select value={op} onChange={(e) => setOp(e.target.value as Op)} aria-label="Comparison">
            {OPS.map((o) => (
              <option key={o.op} value={o.op}>
                {o.word}
              </option>
            ))}
          </select>
          <input
            inputMode="decimal"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="number"
            aria-label="Target"
          />
          <span>{metric?.unit}</span>
        </fieldset>
        <label>
          Measured at
          <input
            type="datetime-local"
            value={measureAt}
            onChange={(e) => setMeasureAt(e.target.value)}
          />
          {DEPLOYMENT.judgeWindow > 0n && (
            <span className="hint">
              Pick a time you can be around: the call must be judged within{' '}
              {Number(DEPLOYMENT.judgeWindow) / 3600} hours of it. Anyone can press Judge.
            </span>
          )}
        </label>
        <label>
          Reveal opens at
          <input type="datetime-local" value={openAt} onChange={(e) => setOpenAt(e.target.value)} />
          <span className="hint">
            Until then the claim is hidden. You then have {Number(DEPLOYMENT.grace) / 3600} hours to
            reveal it.
          </span>
        </label>
        <label>
          Stake in OKB
          <input inputMode="decimal" value={stake} onChange={(e) => setStake(e.target.value)} />
          <span className="hint">
            Comes back if the call holds. Burns if it fails or you never reveal.
          </span>
        </label>

        {ready && plan.rule.shift > 0 && (
          <p className="hint">
            Large numbers are compared in steps of{' '}
            {formatUnits(1n << BigInt(plan.rule.shift), plan.metric.decimals)} {plan.metric.unit}.
            The exact rule is {plan.rule.effective.op === '>=' ? 'at least' : 'below'}{' '}
            {formatUnits(plan.rule.effective.bound, plan.metric.decimals)} {plan.metric.unit}.
          </p>
        )}
        {ready && plan.nowVerdict && (
          <p className="hint">
            If it were measured now, this call would{' '}
            {plan.nowVerdict === 'hit' ? 'hold' : plan.nowVerdict === 'miss' ? 'fail' : 'be void'}.
          </p>
        )}
        {!ready && <p className={target ? 'problem' : 'hint'}>{plan.error}</p>}
        <button className="button primary" disabled={!ready || busy}>
          {busy ? 'Waiting for your wallet…' : address ? 'Seal call' : 'Connect wallet to seal'}
        </button>
        {msg && (
          <p className="note" role="status">
            {msg}
          </p>
        )}
      </form>
    </article>
  );
}
