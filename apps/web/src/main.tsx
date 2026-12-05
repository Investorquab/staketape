import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Address, WalletClient } from 'viem';
import { DEPLOYMENT, explorerAddress } from '@staketape/sdk';
import { useBoard, useRoute, short } from './lib/data';
import { connect as connectWallet } from './lib/wallet';
import { errorText } from './lib/actions';
import { WalletCtx } from './components/parts';
import { Arrow, Github } from './components/icons';
import { Landing } from './pages/Landing';
import { Board } from './pages/Board';
import { CallPage } from './pages/CallPage';
import { NewCall } from './pages/NewCall';
import { CallerPage, CircuitPage, MyCalls } from './pages/Others';
import './styles.css';

const REPO = 'https://github.com/Investorquab/staketape';
const LANDING_SECTIONS = new Set(['how', 'verdict', 'who', 'faq']);

function App() {
  const route = useRoute();
  const { data, error, reload } = useBoard();
  const [wallet, setWallet] = useState<WalletClient | null>(null);
  const [address, setAddress] = useState<Address | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);

  const connect = useCallback(async () => {
    try {
      const r = await connectWallet();
      setWallet(r.wallet);
      setAddress(r.address);
      setWalletError(null);
    } catch (e) {
      setWalletError(errorText(e));
      throw e;
    }
  }, []);

  const [page, arg] = route;
  // "#how" style links are sections of the landing page, not app routes.
  const landing = page === undefined || LANDING_SECTIONS.has(page);
  useEffect(() => {
    document.body.classList.toggle('app', !landing);
    if (landing && page) document.getElementById(page)?.scrollIntoView();
    if (!landing) document.title = 'Staketape';
  }, [landing, page]);

  let body;
  if (landing) body = <Landing data={data} />;
  else if (page === 'call' && arg !== undefined)
    body = <CallPage key={arg} id={Number(arg)} data={data} reload={reload} />;
  else if (page === 'new') body = <NewCall />;
  else if (page === 'me') body = <MyCalls data={data} reload={reload} />;
  else if (page === 'caller' && arg) body = <CallerPage addr={arg} data={data} />;
  else if (page === 'circuit') body = <CircuitPage />;
  else body = <Board data={data} />;

  const nav = (href: string, label: string, key: string) => (
    <a href={href} aria-current={page === key ? 'page' : undefined}>
      {label}
    </a>
  );
  const walletButton = address ? (
    <span className="who mono" title={address}>
      {short(address)}
    </span>
  ) : (
    <button className="button small" onClick={() => void connect().catch(() => {})}>
      Connect wallet
    </button>
  );

  return (
    <WalletCtx.Provider value={{ wallet, address, connect, error: walletError }}>
      <a
        className="skip"
        href="#main"
        onClick={(e) => (e.preventDefault(), document.getElementById('main')?.focus())}
      >
        Skip to content
      </a>
      <header className={`top ${landing ? 'land-top' : ''}`}>
        <div className="top-in">
          <a className="brand" href="#/" aria-label="Staketape home">
            <span className="brand-mark" aria-hidden="true" />
            Staketape
          </a>
          {landing ? (
            <>
              <nav aria-label="Sections">
                <a href="#how">How it works</a>
                <a href="#verdict">Circuit</a>
                <a href="#who">Who it's for</a>
                <a href="#faq">Questions</a>
              </nav>
              <a className="button small primary" href="#/board">
                Open the app <Arrow />
              </a>
            </>
          ) : (
            <>
              <nav aria-label="App">
                {nav('#/board', 'Board', 'board')}
                {nav('#/new', 'Make a call', 'new')}
                {nav('#/me', 'My calls', 'me')}
                {nav('#/circuit', 'Circuit', 'circuit')}
              </nav>
              {walletButton}
            </>
          )}
        </div>
      </header>
      {(error || walletError) && (
        <p className="problem banner" role="alert">
          {walletError ?? error}
        </p>
      )}
      <main id="main" tabIndex={-1} style={landing ? { maxWidth: 'none', padding: 0 } : undefined}>
        {body}
      </main>
      <footer className="foot">
        <div className="foot-in">
          <p style={{ margin: 0 }}>
            Runs on X Layer mainnet. This page reads the chain directly; there is no Staketape
            server. Stakes are real OKB.
          </p>
          <div className="foot-links">
            <a href={explorerAddress(DEPLOYMENT.staketape)} target="_blank" rel="noreferrer">
              Contract
            </a>
            <a href="#/circuit">Circuit #{DEPLOYMENT.circuitId.toString()}</a>
            <a href={`${REPO}/blob/main/AUDIT.md`} target="_blank" rel="noreferrer">
              Audit
            </a>
            <a
              href={REPO}
              target="_blank"
              rel="noreferrer"
              style={{ display: 'inline-flex', gap: '0.4rem', alignItems: 'center' }}
            >
              <Github /> Source
            </a>
          </div>
        </div>
      </footer>
    </WalletCtx.Provider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
