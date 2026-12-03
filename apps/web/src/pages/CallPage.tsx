import { useEffect, useState } from 'react';
import {
  DEPLOYMENT,
  explorerAddress,
  formatUnits,
  phaseOf,
  readMetric,
  readCallTxs,
  readSealedValue,
  explorerTx,
  recheck,
  type CallView,
} from '@staketape/sdk';
import { dateTime, relTime, type Board } from '../lib/data';
import { pub } from '../lib/wallet';
import { secretFor } from '../lib/secrets';
import { demoNote } from '../lib/known';
import { errorText, forfeitCall, resolveCall, revealCall } from '../lib/actions';
import {
  Addr,
  describeClaim,
  okb,
  StatusBadge,
  useWallet,
  VerdictStrip,
} from '../components/parts';

export function CallPage({
  id,
  data,
  reload,
}: {
  id: number;
  data: Board | null;
  reload: () => void;
}) {
  const call = data?.calls.find((c) => c.id === id);
  if (!data) return <p className="empty">Reading X Layer…</p>;
  if (!call)
    return (
      <p className="empty">
        There is no call #{id}. <a href="#/board">See all calls.</a>
      </p>
    );
  return <CallDetail call={call} now={data.now} reload={reload} />;
}

function CallDetail({ call, now, reload }: { call: CallView; now: number; reload: () => void }) {
  const { wallet, address, connect } = useWallet();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [check, setCheck] = useState<string | null>(null);
  const phase = phaseOf(call, now);
  const secret = secretFor(call.commitHash);
  const desc = call.claim ? describeClaim(call.claim) : null;
  const [sealedValue, setSealedValue] = useState<bigint | null>(null);
  const [txs, setTxs] = useState<{ sealed: string | null; judged: string | null } | null>(null);
  useEffect(() => {
    let live = true;
    readCallTxs(pub, call).then(
      (t) => live && setTxs(t),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [call]);
  useEffect(() => {
    let live = true;
    readSealedValue(pub, call).then(
      (v) => live && setSealedValue(v),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [call]);
  const fmt = (v: bigint) =>
    desc?.metric ? `${formatUnits(v, desc.metric.decimals)} ${desc.metric.unit}` : v.toString();
  // A balance of the caller's own address is a number the caller can move themselves.
  const selfControlled =
    !!call.claim && call.claim.data.toLowerCase().includes(call.caller.slice(2).toLowerCase());
  const outcome =
    call.state === 'Hit'
      ? 'hit'
      : call.state === 'Miss'
        ? 'miss'
        : call.state === 'Void'
          ? 'void'
          : null;

  const act = async (label: string, fn: () => Promise<unknown>, done: string) => {
    setMsg(null);
    try {
      if (!wallet) await connect();
      setBusy(label);
      await fn();
      setMsg(done);
      reload();
    } catch (e) {
      setMsg(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const runCheck = async () => {
    if (!call.claim) return;
    setCheck('Asking the circuit…');
    try {
      const value = call.measured ?? (await readMetric(pub, call.claim.target, call.claim.data));
      const v = await recheck(pub, call.claim, value);
      const word =
        v === 'hit'
          ? 'holds (output 1)'
          : v === 'miss'
            ? 'fails (output 0)'
            : 'is void (value too large)';
      setCheck(
        `${call.measured === null ? 'Measured right now' : 'With the recorded value'} ${value.toString()}, the live circuit says the claim ${word}.`,
      );
    } catch (e) {
      setCheck(errorText(e));
    }
  };

  return (
    <article className="call">
      <p className="crumbs">
        <a href="#/board">All calls</a>
      </p>
      <h1>
        Call #{call.id}: {desc ? desc.text : 'sealed'}
      </h1>
      <p className="call-status">
        <StatusBadge call={call} now={now} />
      </p>

      {demoNote(call.id) && <p className="note">{demoNote(call.id)}</p>}
      {selfControlled && (
        <p className="warning">
          This call reads a balance of the caller's own address. The caller can move that number
          themselves, so this verdict says little about their judgement.
        </p>
      )}
      {desc && !desc.metric && (
        <p className="warning">
          This call reads a custom contract, not a known metric. Whoever deployed that contract
          controls the number it returns. Check it before trusting this record.
        </p>
      )}

      {call.claim && (
        <section aria-labelledby="verdict-h">
          <h2 id="verdict-h">What the circuit saw</h2>
          <VerdictStrip claim={call.claim} measured={call.measured} outcome={outcome} />
          <p>
            <button className="button" onClick={runCheck}>
              Re-check with the live circuit
            </button>
          </p>
          {check && (
            <p className="note" role="status">
              {check}
            </p>
          )}
        </section>
      )}

      <section aria-labelledby="record-h">
        <h2 id="record-h">On-chain record</h2>
        <dl className="facts">
          <dt>Caller</dt>
          <dd>
            <Addr a={call.caller} you={address} />
          </dd>
          <dt>Stake</dt>
          <dd>{okb(call.stake)}</dd>
          <dt>Sealed</dt>
          <dd>{dateTime(call.committedAt)}</dd>
          {txs?.sealed && (
            <>
              <dt>Sealed in</dt>
              <dd>
                <a className="mono" href={explorerTx(txs.sealed)} target="_blank" rel="noreferrer">
                  {txs.sealed.slice(0, 18)}…
                </a>{' '}
                on OKLink
              </dd>
            </>
          )}
          {txs?.judged && (
            <>
              <dt>Judged in</dt>
              <dd>
                <a className="mono" href={explorerTx(txs.judged)} target="_blank" rel="noreferrer">
                  {txs.judged.slice(0, 18)}…
                </a>{' '}
                on OKLink
              </dd>
            </>
          )}
          <dt>Commitment hash</dt>
          <dd className="mono wrap">{call.commitHash}</dd>
          <dt>Open time</dt>
          <dd>
            {dateTime(call.openTime)} ({relTime(call.openTime, now)})
          </dd>
          {call.claim && (
            <>
              <dt>Measured at</dt>
              <dd>
                {dateTime(Number(call.claim.at))} ({relTime(Number(call.claim.at), now)})
              </dd>
              <dt>Metric contract</dt>
              <dd>
                <a
                  className="mono"
                  href={explorerAddress(call.claim.target)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {call.claim.target}
                </a>
              </dd>
              <dt>Call data</dt>
              <dd className="mono wrap">{call.claim.data}</dd>
            </>
          )}
          {sealedValue !== null && (
            <>
              <dt>Value when sealed</dt>
              <dd>{fmt(sealedValue)}</dd>
            </>
          )}
          {call.measured !== null && call.measuredAt !== null && (
            <>
              <dt>Measured value</dt>
              <dd>
                {desc?.metric
                  ? `${formatUnits(call.measured, desc.metric.decimals)} ${desc.metric.unit}`
                  : call.measured.toString()}{' '}
                at {dateTime(call.measuredAt)}
              </dd>
            </>
          )}
          <dt>Verdict circuit</dt>
          <dd>
            <a href="#/circuit">TapeOut circuit #{DEPLOYMENT.circuitId.toString()}, 32-bit a ≥ b</a>
          </dd>
        </dl>
      </section>

      <section aria-labelledby="next-h">
        <h2 id="next-h">Next step</h2>
        {phase.kind === 'sealed' && (
          <p>The claim stays hidden until {dateTime(phase.opensAt)}. Then the caller reveals it.</p>
        )}
        {phase.kind === 'revealable' &&
          (secret ? (
            <button
              className="button primary"
              disabled={!!busy}
              onClick={() =>
                act(
                  'reveal',
                  () => revealCall(wallet!, call.id, secret.claim, secret.salt),
                  'Revealed.',
                )
              }
            >
              {busy === 'reveal' ? 'Revealing…' : 'Reveal this call'}
            </button>
          ) : (
            <p>
              Waiting for the caller to reveal, {relTime(phase.until, now)}. If this is your call,
              import your backup on <a href="#/me">My calls</a>.
            </p>
          ))}
        {phase.kind === 'forfeitable' && (
          <>
            <p>
              The reveal window closed. Anyone can now mark this call as never revealed, which burns
              its stake.
            </p>
            <button
              className="button"
              disabled={!!busy}
              onClick={() =>
                act('forfeit', () => forfeitCall(wallet!, call.id), 'Marked as never revealed.')
              }
            >
              {busy === 'forfeit' ? 'Sending…' : 'Mark as never revealed'}
            </button>
          </>
        )}
        {phase.kind === 'measuring' && (
          <p>The number is read at {dateTime(phase.at)}. Anyone can trigger the verdict then.</p>
        )}
        {phase.kind === 'resolvable' && phase.until && (
          <p>
            Judge it {relTime(phase.until, now)} at the latest. After that the call can only count
            as failed, so nobody gains by waiting for the number to move.
          </p>
        )}
        {phase.kind === 'late' && (
          <>
            <p>
              Nobody judged this call within {Number(DEPLOYMENT.judgeWindow) / 3600} hours of its
              measurement time, so judging it now records a failure and burns the stake.
            </p>
            <button
              className="button"
              disabled={!!busy}
              onClick={() =>
                act('resolve', () => resolveCall(wallet!, call.id), 'Recorded as failed.')
              }
            >
              {busy === 'resolve' ? 'Sending…' : 'Record it as failed'}
            </button>
          </>
        )}
        {phase.kind === 'resolvable' && (
          <button
            className="button primary"
            disabled={!!busy}
            onClick={() =>
              act(
                'resolve',
                () => resolveCall(wallet!, call.id),
                'Judged. The verdict is recorded.',
              )
            }
          >
            {busy === 'resolve' ? 'Judging…' : 'Judge this call now'}
          </button>
        )}
        {phase.kind === 'final' && (
          <p>
            {phase.outcome === 'Hit'
              ? 'The call held. The stake went back to the caller.'
              : phase.outcome === 'Miss'
                ? 'The call failed. The stake was burned.'
                : phase.outcome === 'Forfeited'
                  ? 'The caller never revealed. The stake was burned.'
                  : 'The number could not be judged, so the stake was returned. It counts for nothing.'}
          </p>
        )}
        {msg && (
          <p className="note" role="status">
            {msg}
          </p>
        )}
      </section>
    </article>
  );
}
