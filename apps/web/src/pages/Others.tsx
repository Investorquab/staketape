import { useEffect, useRef, useState } from 'react';
import { toHex } from 'viem';
import { accuracy, DEPLOYMENT, explorerAddress, explorerTx, verifyCircuit } from '@staketape/sdk';
import { packPair } from '@staketape/core';
import { parseAbi } from 'viem';
import type { Board } from '../lib/data';
import { allSecrets, exportSecrets, importSecrets } from '../lib/secrets';
import { errorText, withdraw, withdrawable } from '../lib/actions';
import { pub } from '../lib/wallet';
import { okb, useWallet } from '../components/parts';
import { CallRows } from './Board';

// ---------------------------------------------------------------- my calls

export function MyCalls({ data, reload }: { data: Board | null; reload: () => void }) {
  const { wallet, address, connect } = useWallet();
  const [owed, setOwed] = useState<bigint | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const secrets = allSecrets();

  useEffect(() => {
    if (address) void withdrawable(address).then(setOwed);
  }, [address, data]);

  if (!address)
    return (
      <article className="narrow">
        <h1>My calls</h1>
        <p className="lede">
          Connect your wallet to see your calls, reveal them and collect returned stakes.
        </p>
        <button className="button primary" onClick={() => void connect()}>
          Connect wallet
        </button>
      </article>
    );

  const mine = data?.calls.filter((c) => c.caller.toLowerCase() === address.toLowerCase()) ?? [];
  const missing = mine.filter(
    (c) =>
      c.state === 'Committed' &&
      !secrets.some((s) => s.commitHash.toLowerCase() === c.commitHash.toLowerCase()),
  );

  return (
    <article>
      <h1>My calls</h1>
      {owed !== null && owed > 0n && (
        <p className="hero-actions">
          <span>{okb(owed)} is ready to collect.</span>
          <button
            className="button primary"
            onClick={async () => {
              try {
                await withdraw(wallet!);
                setMsg('Collected.');
                reload();
              } catch (e) {
                setMsg(errorText(e));
              }
            }}
          >
            Collect {okb(owed)}
          </button>
        </p>
      )}
      {missing.length > 0 && (
        <p className="warning">
          This browser doesn't hold the secret for {missing.length === 1 ? 'call' : 'calls'}{' '}
          {missing.map((c) => `#${c.id}`).join(', ')}. Import your backup file before the reveal
          deadline, or the stake burns.
        </p>
      )}
      <p className="hero-actions">
        <button className="button" onClick={() => exportSecrets()} disabled={secrets.length === 0}>
          Download backup ({secrets.length})
        </button>
        <button className="button" onClick={() => file.current?.click()}>
          Import backup
        </button>
        <input
          ref={file}
          type="file"
          accept="application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              const n = await importSecrets(f);
              setMsg(`Imported ${n} new ${n === 1 ? 'secret' : 'secrets'}.`);
            } catch {
              setMsg('That file is not a Staketape backup.');
            }
          }}
        />
      </p>
      {msg && (
        <p className="note" role="status">
          {msg}
        </p>
      )}
      {data ? <CallRows calls={mine} now={data.now} /> : <p className="empty">Reading X Layer…</p>}
    </article>
  );
}

// ---------------------------------------------------------------- caller

export function CallerPage({ addr, data }: { addr: string; data: Board | null }) {
  if (!data) return <p className="empty">Reading X Layer…</p>;
  const r = data.records.find((x) => x.caller.toLowerCase() === addr.toLowerCase());
  const calls = data.calls.filter((c) => c.caller.toLowerCase() === addr.toLowerCase());
  const acc = r ? accuracy(r) : null;
  return (
    <article>
      <p className="crumbs">
        <a href="#/board">All callers</a>
      </p>
      <h1 className="mono addr-title">{addr}</h1>
      {r ? (
        <p className="lede">
          {r.calls} {r.calls === 1 ? 'call' : 'calls'}: {r.hits} held, {r.misses} failed,{' '}
          {r.forfeits} never revealed, {r.voids} void. Accuracy{' '}
          {acc === null ? 'pending' : `${Math.round(acc * 100)}%`}. {okb(r.staked)} staked,{' '}
          {okb(r.burned)} burned.
        </p>
      ) : (
        <p className="lede">No calls from this address.</p>
      )}
      <p>
        <a href={explorerAddress(addr)} target="_blank" rel="noreferrer">
          See this address on OKLink
        </a>
      </p>
      <CallRows calls={calls} now={data.now} />
    </article>
  );
}

// ---------------------------------------------------------------- circuit

const evalAbi = parseAbi(['function eval(uint256, bytes) view returns (bytes)']);

export function CircuitPage() {
  const [v, setV] = useState<Awaited<ReturnType<typeof verifyCircuit>> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [a, setA] = useState('5000');
  const [b, setB] = useState('4999');
  const [out, setOut] = useState<string | null>(null);

  useEffect(() => {
    verifyCircuit(pub).then(setV, (e) => setErr(errorText(e)));
  }, []);

  const tryIt = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const x = BigInt(a);
      const y = BigInt(b);
      const r = await pub.readContract({
        address: DEPLOYMENT.processor,
        abi: evalAbi,
        functionName: 'eval',
        args: [DEPLOYMENT.circuitId, toHex(packPair(x, y, DEPLOYMENT.width))],
      });
      const bit = parseInt(r.slice(2, 4), 16) & 1;
      setOut(`The circuit answered ${bit}: ${x} is ${bit ? '' : 'not '}at least ${y}.`);
    } catch {
      setOut('Enter two whole numbers from 0 to 4,294,967,295.');
    }
  };

  return (
    <article className="narrow">
      <h1>The verdict circuit</h1>
      <p className="lede">
        Every call is judged by one immutable TapeOut circuit: 226 NAND gates that output 1 when
        their first 32-bit input is at least the second. Staketape can't use any other circuit, and
        nobody can change this one.
      </p>
      <section aria-labelledby="proof-h">
        <h2 id="proof-h">Proof, computed in your browser</h2>
        {err && <p className="problem">{err}</p>}
        {!v && !err && (
          <p className="empty">Recompiling the circuit and reading it from X Layer…</p>
        )}
        {v && (
          <>
            <p className={v.ok ? 'verified' : 'problem'}>
              {v.ok
                ? 'Verified. The circuit on X Layer is byte-for-byte the one this page just compiled, and the contract is bound to it.'
                : 'Mismatch. The on-chain circuit differs from the published compiler output. Do not trust these verdicts.'}
            </p>
            <dl className="facts">
              <dt>Compiled here</dt>
              <dd className="mono wrap">{v.localHash}</dd>
              <dt>Stored on X Layer</dt>
              <dd className="mono wrap">{v.onchainHash}</dd>
              <dt>Required by Staketape</dt>
              <dd className="mono wrap">{v.contractHash}</dd>
            </dl>
          </>
        )}
      </section>
      <section aria-labelledby="try-h">
        <h2 id="try-h">Ask the circuit</h2>
        <form className="form inline" onSubmit={tryIt}>
          <label>
            a
            <input inputMode="numeric" value={a} onChange={(e) => setA(e.target.value)} />
          </label>
          <label>
            b
            <input inputMode="numeric" value={b} onChange={(e) => setB(e.target.value)} />
          </label>
          <button className="button">Evaluate on X Layer</button>
        </form>
        {out && (
          <p className="note" role="status">
            {out}
          </p>
        )}
      </section>
      <section aria-labelledby="where-h">
        <h2 id="where-h">Where it lives</h2>
        <dl className="facts">
          <dt>Staketape contract</dt>
          <dd>
            <a
              className="mono"
              href={explorerAddress(DEPLOYMENT.staketape)}
              target="_blank"
              rel="noreferrer"
            >
              {DEPLOYMENT.staketape}
            </a>
          </dd>
          <dt>TapeOut processor</dt>
          <dd>
            <a
              className="mono"
              href={explorerAddress(DEPLOYMENT.processor)}
              target="_blank"
              rel="noreferrer"
            >
              {DEPLOYMENT.processor}
            </a>
          </dd>
          <dt>Circuit</dt>
          <dd>
            #{DEPLOYMENT.circuitId.toString()},{' '}
            <a href={explorerTx(DEPLOYMENT.tapeoutTx)} target="_blank" rel="noreferrer">
              tape-out transaction
            </a>
          </dd>
          <dt>Source</dt>
          <dd>
            <a href="https://github.com/Investorquab/staketape" target="_blank" rel="noreferrer">
              github.com/Investorquab/staketape
            </a>
          </dd>
        </dl>
      </section>
    </article>
  );
}
