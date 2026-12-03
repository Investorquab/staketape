import { accuracy, DEPLOYMENT, type CallView } from '@staketape/sdk';
import { Arrow } from '../components/icons';
import { demoNote } from '../lib/known';
import type { Board as BoardData } from '../lib/data';
import {
  Addr,
  describeClaim,
  okb,
  StatusBadge,
  useWallet,
  VerdictStrip,
} from '../components/parts';

export function CallRows({ calls, now }: { calls: CallView[]; now: number }) {
  const { address } = useWallet();
  if (calls.length === 0)
    return (
      <p className="empty">
        No calls yet. <a href="#/new">Make the first one.</a>
      </p>
    );
  return (
    <ol className="ledger" reversed>
      {calls.map((c) => (
        <li key={c.id}>
          <a className="ledger-main" href={`#/call/${c.id}`}>
            <span className="ledger-id mono">#{c.id}</span>
            <span className="ledger-claim">
              {c.claim ? describeClaim(c.claim).text : 'Sealed claim, hidden until its open time'}
              {demoNote(c.id) && <span className="ledger-note">{demoNote(c.id)}</span>}
            </span>
          </a>
          <span className="ledger-meta">
            <Addr a={c.caller} you={address} />
            <span>{okb(c.stake)} staked</span>
            <StatusBadge call={c} now={now} />
          </span>
        </li>
      ))}
    </ol>
  );
}

export function Board({ data }: { data: BoardData | null }) {
  const { address } = useWallet();
  const judged = data?.calls.find((c) => c.claim && c.measured !== null && c.state !== 'Void');
  const staked = data?.records.reduce((a, r) => a + r.staked, 0n) ?? 0n;
  const burned = data?.records.reduce((a, r) => a + r.burned, 0n) ?? 0n;
  const open = data?.calls.filter((c) => c.state === 'Committed' || c.state === 'Revealed').length;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>The board</h1>
          <p>Every call made on Staketape, straight from X Layer. Nothing can be removed.</p>
        </div>
        <a className="button primary" href="#/new">
          Make a call <Arrow />
        </a>
      </div>

      <p className="open-note">
        <strong>Open to everyone.</strong> Connect a wallet and seal a call: it lands on this board
        with a public record, exactly like these. Addresses tagged "demo" belong to the Staketape
        team, which made calls with real OKB to show every outcome live: held, failed, and never
        revealed.
      </p>

      <dl className="stats">
        <div className="stat">
          <dt>Calls</dt>
          <dd>{data ? data.calls.length : '…'}</dd>
        </div>
        <div className="stat">
          <dt>Open now</dt>
          <dd>{data ? open : '…'}</dd>
        </div>
        <div className="stat">
          <dt>Staked</dt>
          <dd>{data ? okb(staked) : '…'}</dd>
        </div>
        <div className="stat">
          <dt>Burned</dt>
          <dd>{data ? okb(burned) : '…'}</dd>
        </div>
      </dl>

      {judged?.claim && (
        <section
          aria-labelledby="latest-h"
          className="panel verdict-card"
          style={{ marginBottom: '2.5rem' }}
        >
          <header>
            <span id="latest-h">
              Latest verdict, <a href={`#/call/${judged.id}`}>call #{judged.id}</a>:{' '}
              {describeClaim(judged.claim).text}
            </span>
            <StatusBadge call={judged} now={data!.now} />
          </header>
          <VerdictStrip
            claim={judged.claim}
            measured={judged.measured}
            outcome={judged.state === 'Hit' ? 'hit' : 'miss'}
          />
        </section>
      )}

      <div className="columns">
        <div>
          <section aria-labelledby="board-h">
            <h2 id="board-h">Track records</h2>
            {!data ? (
              <p className="empty">Reading X Layer…</p>
            ) : data.records.length === 0 ? (
              <p className="empty">Nobody has a record yet.</p>
            ) : (
              <div className="table-wrap">
                <table className="records">
                  <thead>
                    <tr>
                      <th scope="col">Caller</th>
                      <th scope="col">Held</th>
                      <th scope="col">Failed</th>
                      <th scope="col">Never revealed</th>
                      <th scope="col">Accuracy</th>
                      <th scope="col">Staked</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.records.map((r) => {
                      const acc = accuracy(r);
                      return (
                        <tr key={r.caller}>
                          <td>
                            <Addr a={r.caller} you={address} />
                          </td>
                          <td className="num">{r.hits}</td>
                          <td className="num">{r.misses}</td>
                          <td className="num">{r.forfeits}</td>
                          <td className="num">
                            {acc === null ? 'pending' : `${Math.round(acc * 100)}%`}
                          </td>
                          <td className="num">{okb(r.staked)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section aria-labelledby="calls-h">
            <h2 id="calls-h">Calls</h2>
            {data ? (
              <CallRows calls={data.calls} now={data.now} />
            ) : (
              <p className="empty">Reading X Layer…</p>
            )}
          </section>
        </div>

        <aside className="side panel">
          <h2>How a call works</h2>
          <ol className="steps">
            <li>
              <span>
                <strong>Seal.</strong> You post a hash of your claim and lock a stake. Nobody can
                read the claim, and you can't change it.
              </span>
            </li>
            <li>
              <span>
                <strong>Reveal.</strong> From the open time you have{' '}
                {Number(DEPLOYMENT.grace) / 3600} hours to publish the claim. Miss the window and
                the stake burns, so hiding a bad call costs as much as losing it.
              </span>
            </li>
            <li>
              <span>
                <strong>Judge.</strong> After the measurement time anyone can trigger the verdict.
                The contract reads the metric and asks TapeOut circuit #
                {DEPLOYMENT.circuitId.toString()}. No person decides.
                {DEPLOYMENT.judgeWindow > 0n &&
                  ` Judge within ${Number(DEPLOYMENT.judgeWindow) / 3600} hours, or the call counts as failed.`}
              </span>
            </li>
          </ol>
          <p className="fine">
            Ranking counts never-revealed calls as failures and discounts short records, so a lucky
            single call doesn't top the board.
          </p>
        </aside>
      </div>
    </>
  );
}
