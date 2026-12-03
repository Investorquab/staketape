import { StrictMode, useCallback, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Address, WalletClient } from 'viem';
import { useBoard, useRoute, short } from './lib/data';
import { connect as connectWallet } from './lib/wallet';
import { errorText } from './lib/actions';
import { WalletCtx } from './components/parts';
import { Board } from './pages/Board';
import { CallPage } from './pages/CallPage';
import { NewCall } from './pages/NewCall';
import { CallerPage, CircuitPage, MyCalls } from './pages/Others';
import './styles.css';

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
  let body;
  if (page === 'call' && arg !== undefined)
    body = <CallPage id={Number(arg)} data={data} reload={reload} />;
  else if (page === 'new') body = <NewCall />;
  else if (page === 'me') body = <MyCalls data={data} reload={reload} />;
  else if (page === 'caller' && arg) body = <CallerPage addr={arg} data={data} />;
  else if (page === 'circuit') body = <CircuitPage />;
  else body = <Board data={data} />;

  const nav = (href: string, label: string, key: string) => (
    <a href={href} aria-current={(page ?? '') === key ? 'page' : undefined}>
      {label}
    </a>
  );

  return (
    <WalletCtx.Provider value={{ wallet, address, connect, error: walletError }}>
      <header className="top">
        <a className="brand" href="#/">
          <span className="brand-mark" aria-hidden="true" />
          Staketape
        </a>
        <nav aria-label="Main">
          {nav('#/', 'Board', '')}
          {nav('#/new', 'Make a call', 'new')}
          {nav('#/me', 'My calls', 'me')}
          {nav('#/circuit', 'Circuit', 'circuit')}
        </nav>
        {address ? (
          <span className="who mono">{short(address)}</span>
        ) : (
          <button className="button small" onClick={() => void connect().catch(() => {})}>
            Connect wallet
          </button>
        )}
      </header>
      {(error || walletError) && (
        <p className="problem banner" role="alert">
          {walletError ?? error}
        </p>
      )}
      <main>{body}</main>
      <footer className="foot">
        <p>
          Runs entirely on X Layer mainnet. This page reads the chain directly; there is no
          Staketape server. Stakes are real OKB.
        </p>
      </footer>
    </WalletCtx.Provider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
