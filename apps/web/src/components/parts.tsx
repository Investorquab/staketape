import { createContext, useContext, type CSSProperties, type ReactNode } from 'react';
import type { Address, WalletClient } from 'viem';
import {
  DEPLOYMENT,
  formatUnits,
  identifyMetric,
  phaseOf,
  type CallView,
  type Claim,
  type Metric,
} from '@staketape/sdk';
import { relTime, short } from '../lib/data';
import { knownCaller } from '../lib/known';

// ---------------------------------------------------------------- wallet context

export interface WalletState {
  wallet: WalletClient | null;
  address: Address | null;
  connect: () => Promise<void>;
  error: string | null;
}
export const WalletCtx = createContext<WalletState>({
  wallet: null,
  address: null,
  connect: async () => {},
  error: null,
});
export const useWallet = () => useContext(WalletCtx);

// ---------------------------------------------------------------- rule text

/** The rule a claim encodes, in raw-unit-exact words. */
export function ruleBounds(c: Claim): { word: 'at least' | 'at most'; bound: bigint } {
  const s = BigInt(c.shift);
  return c.atMost
    ? { word: 'at most', bound: ((c.threshold + 1n) << s) - 1n }
    : { word: 'at least', bound: c.threshold << s };
}

export function describeClaim(c: Claim): { metric: Metric | null; text: string } {
  const metric = identifyMetric(c.target, c.data);
  const { word, bound } = ruleBounds(c);
  const amount = metric
    ? `${formatUnits(bound, metric.decimals)} ${metric.unit}`
    : bound.toString();
  const subject = metric ? metric.label : `custom metric at ${short(c.target)}`;
  return { metric, text: `${subject} is ${word} ${amount}` };
}

// ---------------------------------------------------------------- verdict strip

/**
 * The bits the TapeOut circuit sees: operand a (32 lamps), operand b (32 lamps), and the
 * single output lamp. For "at least" a = measured, b = threshold; for "at most" swapped.
 */
export function VerdictStrip({
  claim,
  measured,
  outcome,
  play = true,
  className = '',
}: {
  claim: Claim;
  measured: bigint | null;
  outcome: 'hit' | 'miss' | 'void' | null;
  /** Light the lamps one by one, least significant bit first (once, on mount). */
  play?: boolean;
  className?: string;
}) {
  const w = DEPLOYMENT.width;
  const v = measured === null ? null : measured >> BigInt(claim.shift);
  const fits = v !== null && v >> BigInt(w) === 0n;
  const a = claim.atMost ? claim.threshold : fits ? v : null;
  const b = claim.atMost ? (fits ? v : null) : claim.threshold;
  const row = (x: bigint | null, label: string) => (
    <div className="strip-row">
      <span className="strip-label">{label}</span>
      <span className="lamps" aria-hidden="true">
        {[...Array(w).keys()].reverse().map((i) => (
          <i
            key={i}
            style={{ '--i': i } as CSSProperties}
            className={x === null ? 'lamp unknown' : (x >> BigInt(i)) & 1n ? 'lamp on' : 'lamp'}
          />
        ))}
      </span>
      <span className="strip-num">{x === null ? 'not measured yet' : x.toString()}</span>
    </div>
  );
  const measuredLabel = 'measured' + (claim.shift ? ` ÷ 2^${claim.shift}` : '');
  return (
    <figure className={`strip ${play ? 'play' : ''} ${className}`}>
      {row(a, claim.atMost ? 'threshold' : measuredLabel)}
      {row(b, claim.atMost ? measuredLabel : 'threshold')}
      <div className="strip-out">
        <span className="strip-label">circuit output: a ≥ b</span>
        <i
          className={`lamp big ${outcome === 'hit' ? 'on hit' : outcome === 'miss' ? 'miss' : 'unknown'}`}
        />
        <span className="strip-num">
          {outcome === 'hit'
            ? '1, the call held'
            : outcome === 'miss'
              ? '0, the call failed'
              : outcome === 'void'
                ? 'value too large: void'
                : 'waiting'}
        </span>
      </div>
      <figcaption className="sr-only">
        TapeOut circuit #{DEPLOYMENT.circuitId.toString()} compares two 32-bit numbers. Output{' '}
        {outcome ?? 'pending'}.
      </figcaption>
    </figure>
  );
}

// ---------------------------------------------------------------- call status

const OUTCOME_WORD = { Hit: 'Held', Miss: 'Failed', Forfeited: 'Never revealed', Void: 'Void' };

export function StatusBadge({ call, now }: { call: CallView; now: number }) {
  const p = phaseOf(call, now);
  let text: ReactNode;
  let cls = 'badge';
  switch (p.kind) {
    case 'sealed':
      text = `Sealed, opens ${relTime(p.opensAt, now)}`;
      cls += ' sealed';
      break;
    case 'revealable':
      text = `Awaiting reveal, deadline ${relTime(p.until, now)}`;
      cls += ' due';
      break;
    case 'forfeitable':
      text = 'Reveal deadline missed';
      cls += ' miss';
      break;
    case 'measuring':
      text = `Measured ${relTime(p.at, now)}`;
      cls += ' sealed';
      break;
    case 'resolvable':
      text = p.until ? `Judge now, window closes ${relTime(p.until, now)}` : 'Ready to judge';
      cls += ' due';
      break;
    case 'late':
      text = 'Judging window passed';
      cls += ' miss';
      break;
    case 'final':
      text = OUTCOME_WORD[p.outcome];
      cls += p.outcome === 'Hit' ? ' hit' : p.outcome === 'Void' ? '' : ' miss';
  }
  return <span className={cls}>{text}</span>;
}

export const okb = (wei: bigint) => `${formatUnits(wei, 18, 5)} OKB`;

export function Addr({ a, you }: { a: string; you?: string | null }) {
  const mine = you && a.toLowerCase() === you.toLowerCase();
  const label = knownCaller(a);
  return (
    <span className="addr-wrap">
      <a className="mono addr" href={`#/caller/${a}`} title={a}>
        {short(a)}
        {mine ? ' (you)' : ''}
      </a>
      {label && <span className="tag">{label}</span>}
    </span>
  );
}
