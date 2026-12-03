import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { DEPLOYMENT, encodeRule, explorerAddress, PRESETS, readMetric } from '@staketape/sdk';
import type { Board } from '../lib/data';
import { pub } from '../lib/wallet';
import { reducedMotion, useCount, useSeen } from '../lib/motion';
import { describeClaim, VerdictStrip } from '../components/parts';
import {
  Arrow,
  Bot,
  Chart,
  Check,
  Eye,
  Gavel,
  Github,
  Layout,
  Lock,
  Pause,
  Play,
  Plus,
  Users,
} from '../components/icons';

const d = (n: number) => ({ '--d': n }) as CSSProperties;
const GRACE_H = Number(DEPLOYMENT.grace) / 3600;
const REPO = 'https://github.com/Investorquab/staketape';

// ---------------------------------------------------------------- hero video

function Explainer() {
  const v = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(true);
  useEffect(() => {
    // Respect reduced motion: show the poster and let the visitor start it.
    if (reducedMotion()) {
      v.current?.pause();
      setPlaying(false);
    } else void v.current?.play().catch(() => setPlaying(false));
  }, []);
  const toggle = () => {
    const el = v.current;
    if (!el) return;
    if (el.paused) void el.play().then(() => setPlaying(true));
    else {
      el.pause();
      setPlaying(false);
    }
  };
  return (
    <div className="frame enter-frame">
      <div className="frame-bar" aria-hidden="true">
        <i />
        <i />
        <i />
        <span>staketapexlayer.vercel.app</span>
      </div>
      <video
        ref={v}
        src="./explainer.mp4"
        poster="./explainer-poster.jpg"
        muted
        loop
        playsInline
        autoPlay
        preload="auto"
        aria-label="A 34 second animation: a call is sealed as a hash, revealed at the open time, judged by TapeOut circuit 9, and added to the caller's record."
      />
      <button
        className="frame-control"
        onClick={toggle}
        aria-label={playing ? 'Pause the explainer' : 'Play the explainer'}
      >
        {playing ? <Pause /> : <Play />}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- live numbers

function Live({ data }: { data: Board | null }) {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const [procs, setProcs] = useState<number | null>(null);
  useEffect(() => {
    const p = PRESETS.find((x) => x.id === 'tapeout-processors')!;
    readMetric(pub, p.target, p.data).then(
      (n) => setProcs(Number(n)),
      () => {},
    );
  }, []);
  const calls = data?.calls.length ?? 0;
  const judged = data?.calls.filter((c) => c.state === 'Hit' || c.state === 'Miss').length ?? 0;
  const callers = data?.records.length ?? 0;
  const go = seen && data !== null;
  const nCalls = useCount(calls, go);
  const nJudged = useCount(judged, go);
  const nCallers = useCount(callers, go);
  const nProcs = useCount(procs ?? 0, seen && procs !== null);

  const latest = data?.calls.find((c) => c.claim && c.measured !== null && c.state !== 'Void');
  const example = { ...PRESETS[0]!, ...encodeRule('>=', 478n), at: 0n };

  return (
    <section aria-labelledby="live-h" ref={ref}>
      <div className="eyebrow">
        <span className="live-dot" aria-hidden="true" /> Read from X Layer just now
      </div>
      <h2 id="live-h">
        Real calls, real stakes. <span className="dim">Nothing here comes from our server.</span>
      </h2>
      <dl className="live">
        <div>
          <dt>Calls sealed</dt>
          <dd>{data ? Math.round(nCalls) : '…'}</dd>
        </div>
        <div>
          <dt>Judged by the circuit</dt>
          <dd>{data ? Math.round(nJudged) : '…'}</dd>
        </div>
        <div>
          <dt>Callers on record</dt>
          <dd>{data ? Math.round(nCallers) : '…'}</dd>
        </div>
        <div>
          <dt>TapeOut processors</dt>
          <dd>{procs === null ? '…' : Math.round(nProcs)}</dd>
        </div>
      </dl>
      <div className="panel verdict-card">
        <header>
          {latest?.claim ? (
            <>
              <span>
                Latest verdict, <a href={`#/call/${latest.id}`}>call #{latest.id}</a>:{' '}
                {describeClaim(latest.claim).text}
              </span>
              <span className={`badge ${latest.state === 'Hit' ? 'hit' : 'miss'}`}>
                {latest.state === 'Hit' ? 'Held' : 'Failed'}
              </span>
            </>
          ) : (
            <span>Example: "TapeOut has at least 478 processors", measured at 478.</span>
          )}
        </header>
        {seen &&
          (latest?.claim ? (
            <VerdictStrip
              claim={latest.claim}
              measured={latest.measured}
              outcome={latest.state === 'Hit' ? 'hit' : 'miss'}
            />
          ) : (
            <VerdictStrip claim={example} measured={478n} outcome="hit" />
          ))}
        {!seen && <div style={{ height: '10rem' }} />}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- circuit diagram

function CircuitCell() {
  const cells = [0, 1, 2, 3];
  const label = ['bit 0', 'bit 1', 'bit 2', 'bit 31'];
  return (
    <div className="panel cell">
      <svg viewBox="0 0 560 210" role="img" aria-labelledby="cell-t">
        <title id="cell-t">
          The comparator: 32 cells of 7 NAND gates. A borrow signal runs from bit 0 to bit 31 and
          becomes the output: 1 when a is at least b.
        </title>
        <g stroke="rgba(255,255,255,.14)" strokeWidth="1.5" fill="none">
          {cells.map((i) => (
            <g key={i}>
              <path d={`M${58 + i * 112} 18V70M${92 + i * 112} 18V70`} />
            </g>
          ))}
          <path d="M20 115H470" />
        </g>
        <path
          className="wire-pulse"
          d="M20 115H470"
          stroke="#f5b52e"
          strokeWidth="3"
          strokeLinecap="round"
          fill="none"
        />
        {cells.map((i) => (
          <g key={i}>
            <text
              x={58 + i * 112}
              y="12"
              textAnchor="middle"
              fill="#8592a2"
              fontSize="11"
              fontFamily="Geist Mono Variable, monospace"
            >
              a{i === 3 ? '31' : i}
            </text>
            <text
              x={92 + i * 112}
              y="12"
              textAnchor="middle"
              fill="#8592a2"
              fontSize="11"
              fontFamily="Geist Mono Variable, monospace"
            >
              b{i === 3 ? '31' : i}
            </text>
            <rect
              x={30 + i * 112}
              y="70"
              width="90"
              height="90"
              rx="12"
              fill="#121922"
              stroke="rgba(255,255,255,.16)"
            />
            <text
              x={75 + i * 112}
              y="112"
              textAnchor="middle"
              fill="#e9eef3"
              fontSize="14"
              fontWeight="600"
            >
              7 NAND
            </text>
            <text x={75 + i * 112} y="132" textAnchor="middle" fill="#8592a2" fontSize="11">
              {label[i]}
            </text>
          </g>
        ))}
        <text x="365" y="190" textAnchor="middle" fill="#8592a2" fontSize="18">
          ···
        </text>
        <circle cx="505" cy="115" r="16" fill="#34d17b" opacity=".18" />
        <circle cx="505" cy="115" r="9" fill="#34d17b" />
        <text
          x="505"
          y="152"
          textAnchor="middle"
          fill="#8592a2"
          fontSize="11"
          fontFamily="Geist Mono Variable, monospace"
        >
          a ≥ b
        </text>
      </svg>
      <dl className="cell-meta">
        <div>
          <dt>NAND gates</dt>
          <dd>226</dd>
        </div>
        <div>
          <dt>Inputs</dt>
          <dd>64 bits</dd>
        </div>
        <div>
          <dt>Circuit</dt>
          <dd>#{DEPLOYMENT.circuitId.toString()}</dd>
        </div>
      </dl>
    </div>
  );
}

// ---------------------------------------------------------------- page

const FAQ: [string, string][] = [
  [
    'What can I make a call about?',
    'Any number a contract on X Layer returns: token supplies, the OKB, USDT, USDC, WOKB or WETH balance of any address, the number of TapeOut processors, or Staketape itself. The app has presets, and advanced callers can point at any view function.',
  ],
  [
    'What happens if I forget to reveal?',
    `You have ${GRACE_H} hours from the open time. After that anyone can mark the call as never revealed and the stake burns. It counts as a failure on your record, so hiding a bad call never helps.`,
  ],
  [
    'Who presses Judge?',
    'Anyone, from the call page, once the measurement time has passed. The contract reads the number at that moment, so a call must be judged within a few hours of its measurement time to count as held. Waiting for the number to move only turns it into a miss.',
  ],
  [
    'Can Staketape change a verdict?',
    'No. The contract has no owner, no admin and no upgrade path. Verdicts come from TapeOut circuit #9, which the contract checked byte for byte when it was deployed. You can recompile it in your browser and ask it any question for free.',
  ],
  [
    'What does it cost?',
    'Your stake, which comes back if the call holds, plus X Layer gas, which is a fraction of a cent. Staketape takes no fee on stakes.',
  ],
];

export function Landing({ data }: { data: Board | null }) {
  useEffect(() => {
    document.title = "Staketape: market calls you can't take back";
  }, []);
  return (
    <div className="land">
      <div className="hero-glow" aria-hidden="true" />
      <section className="hero" aria-labelledby="hero-h">
        <div className="hero-copy">
          <a className="live-pill enter" style={d(0)} href="#/board">
            <span className="live-dot" aria-hidden="true" />
            Live on X Layer mainnet
          </a>
          <h1 id="hero-h" className="enter" style={d(1)}>
            Market calls you <em>can't take back.</em>
          </h1>
          <p className="hero-text enter" style={d(2)}>
            Seal a call on X Layer with OKB behind it. When it's due, a TapeOut circuit reads the
            number from the chain and decides. Right, and your stake comes back. Wrong or hidden,
            and it burns. Every call stays on your record.
          </p>
          <div className="hero-cta enter" style={d(3)}>
            <a className="button primary" href="#/new">
              Make a call <Arrow />
            </a>
            <a className="link-arrow" href="#/board">
              <span>See the board</span> <Arrow />
            </a>
            <a className="link-arrow" href="#how">
              <span>How it works</span> <Arrow />
            </a>
          </div>
          <dl className="hero-facts enter" style={d(4)}>
            <div>
              <dt>Judged by</dt>
              <dd>TapeOut circuit #{DEPLOYMENT.circuitId.toString()}</dd>
            </div>
            <div>
              <dt>Verdict</dt>
              <dd>226 NAND gates</dd>
            </div>
            <div>
              <dt>Admin keys</dt>
              <dd>None</dd>
            </div>
          </dl>
        </div>
        <Explainer />
      </section>

      <Live data={data} />

      <section id="how" aria-labelledby="how-h">
        <div className="eyebrow">How it works</div>
        <h2 id="how-h">A call in three steps</h2>
        <p className="section-lede">
          The stake makes every call cost something. The seal makes it impossible to edit. The
          circuit makes the verdict nobody's opinion.
        </p>
        <div className="step-grid">
          <article className="step">
            <div className="step-text">
              <div className="step-n">1</div>
              <h3>Seal it</h3>
              <p>
                Only a hash of your claim goes on X Layer, with your stake. Nobody can read the
                call, and you can't change it.
              </p>
            </div>
            <div className="lit">
              <div className="frag">
                <div className="frag-head">
                  <Lock width={15} height={15} style={{ color: 'var(--amber)' }} /> Call #12 sealed
                  <span className="badge sealed" style={{ marginLeft: 'auto' }}>
                    0.01 OKB
                  </span>
                </div>
                <div className="frag-body">
                  <span className="hash">
                    0x7c3f9a12e4b80d55c61f2a9e03b7d4c8a15e62f90bd3a7c4e81f5d206b9ce91a
                  </span>
                </div>
              </div>
            </div>
          </article>
          <article className="step">
            <div className="step-text">
              <div className="step-n">2</div>
              <h3>Reveal it</h3>
              <p>
                From the open time you have {GRACE_H} hours to publish the claim. The contract
                checks it against the hash. Skip it and the stake burns.
              </p>
            </div>
            <div className="lit">
              <div className="frag">
                <div className="frag-head">
                  <Eye width={15} height={15} /> Call #12 revealed
                </div>
                <div className="frag-body">
                  <span>TapeOut processors on X Layer will be at least 500 on 10 Dec, 12:00</span>
                  <span className="ok">
                    <Check width={14} height={14} /> Matches the sealed hash
                  </span>
                </div>
              </div>
            </div>
          </article>
          <article className="step">
            <div className="step-text">
              <div className="step-n">3</div>
              <h3>The circuit judges</h3>
              <p>
                After the measurement time anyone presses Judge. The contract reads the number and
                TapeOut circuit #{DEPLOYMENT.circuitId.toString()} answers. No person decides.
              </p>
            </div>
            <div className="lit">
              <div className="frag">
                <div className="frag-head">
                  <Gavel width={15} height={15} /> Judged: 503 ≥ 500
                </div>
                <div className="frag-body">
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <i className="lamp big on hit" /> Output 1
                  </span>
                  <span className="badge hit" style={{ justifySelf: 'start' }}>
                    Held, 0.01 OKB back to the caller
                  </span>
                </div>
              </div>
            </div>
          </article>
        </div>
      </section>

      <section id="verdict" aria-labelledby="circuit-h">
        <div className="split">
          <div>
            <div className="eyebrow">The verdict circuit</div>
            <h2 id="circuit-h">
              226 gates decide. <span className="dim">You can check every one.</span>
            </h2>
            <p className="section-lede" style={{ marginBottom: 0 }}>
              We compiled a 32-bit comparator to NAND gates and taped it out on TapeOut. Staketape
              is bound to it forever.
            </p>
            <ul className="checks">
              <li>
                <Check width={16} height={16} /> The contract accepts only a processor the TapeOut
                factory lists.
              </li>
              <li>
                <Check width={16} height={16} /> It refuses any netlist that differs by a single
                byte from the published one.
              </li>
              <li>
                <Check width={16} height={16} /> Your browser recompiles the circuit and compares it
                with X Layer.
              </li>
            </ul>
            <a className="button" href="#/circuit">
              Verify it in your browser <Arrow />
            </a>
          </div>
          <CircuitCell />
        </div>
      </section>

      <section id="who" aria-labelledby="who-h">
        <div className="eyebrow">Who it's for</div>
        <h2 id="who-h">
          For anyone whose calls are worth money.{' '}
          <span className="dim">And anyone who pays for them.</span>
        </h2>
        <div className="who-grid" style={{ marginTop: '2.5rem' }}>
          <div className="who-card">
            <div className="ic">
              <Chart />
            </div>
            <h3>Analysts</h3>
            <p>Show a record that proves itself, instead of screenshots and deleted tweets.</p>
          </div>
          <div className="who-card">
            <div className="ic">
              <Users />
            </div>
            <h3>Followers</h3>
            <p>See every call a seller made, including the ones they'd rather you forgot.</p>
          </div>
          <div className="who-card">
            <div className="ic">
              <Bot />
            </div>
            <h3>Trading agents</h3>
            <p>Give an AI agent a record that even its operator can't edit.</p>
          </div>
          <div className="who-card">
            <div className="ic">
              <Layout />
            </div>
            <h3>Platforms</h3>
            <p>Show a verified Staketape record next to every signal seller's name.</p>
          </div>
        </div>
      </section>

      <section aria-labelledby="sell-h">
        <div className="band">
          <div>
            <div className="eyebrow">Coming next</div>
            <h2 id="sell-h">Sell your calls before they open.</h2>
            <p>
              Subscribers get the claim early and check it against the hash on X Layer, so they know
              it's the exact call the circuit will judge in public. You keep 90%.
            </p>
          </div>
          <div className="hero-cta">
            <a className="button primary" href="#/new">
              Start your record <Arrow />
            </a>
          </div>
        </div>
      </section>

      <section id="faq" aria-labelledby="faq-h">
        <h2 id="faq-h">Questions</h2>
        <div className="faq">
          {FAQ.map(([q, a]) => (
            <details key={q}>
              <summary>
                {q}
                <Plus />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="closing" aria-labelledby="close-h">
        <h2 id="close-h">Put a stake behind your next call.</h2>
        <p className="section-lede" style={{ marginInline: 'auto' }}>
          It takes a minute and a few cents of gas. The record lasts as long as X Layer does.
        </p>
        <div className="hero-cta">
          <a className="button primary" href="#/new">
            Make a call <Arrow />
          </a>
          <a className="button" href={REPO} target="_blank" rel="noreferrer">
            <Github /> Read the code
          </a>
          <a
            className="link-arrow"
            href={explorerAddress(DEPLOYMENT.staketape)}
            target="_blank"
            rel="noreferrer"
          >
            <span>The contract on OKLink</span> <Arrow />
          </a>
        </div>
      </section>
    </div>
  );
}
