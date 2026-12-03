import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { readCalls, readRecords, score, type CallView, type RecordView } from '@staketape/sdk';
import { pub } from './wallet';

export interface Board {
  calls: CallView[];
  records: RecordView[];
  now: number;
}

/** Load all calls and caller records straight from X Layer (no server). */
export function useBoard() {
  const [data, setData] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const [calls, block] = await Promise.all([readCalls(pub), pub.getBlock()]);
      const records = await readRecords(
        pub,
        calls.map((c) => c.caller),
      );
      records.sort((a, b) => score(b) - score(a) || b.calls - a.calls);
      setData({ calls: calls.reverse(), records, now: Number(block.timestamp) });
      setError(null);
    } catch (e) {
      setError(`Could not read X Layer: ${(e as Error).message.split('\n')[0]}`);
    }
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 20_000);
    return () => clearInterval(t);
  }, [load]);
  return { data, error, reload: load };
}

/** Seconds since epoch, ticking once a second. */
export function useNow() {
  return useSyncExternalStore(
    (cb) => {
      const t = setInterval(cb, 1000);
      return () => clearInterval(t);
    },
    () => Math.floor(Date.now() / 1000),
  );
}

const parse = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);

/**
 * Minimal hash router: "#/call/3" -> ["call", "3"]. Route changes run inside a view
 * transition where the browser has one, so pages cross-fade instead of jumping.
 */
export function useRoute(): string[] {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => {
      const next = parse();
      // "#/board" is a page; "#how" is a section of the landing page (no transition, no jump).
      const isPage = location.hash === '' || location.hash.startsWith('#/');
      const swap = () => {
        flushSync(() => setRoute(next));
        if (isPage) scrollTo({ top: 0, behavior: 'instant' });
      };
      const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
      if (
        isPage &&
        doc.startViewTransition &&
        !matchMedia('(prefers-reduced-motion: reduce)').matches
      )
        doc.startViewTransition(swap);
      else swap();
    };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return route;
}

export function relTime(t: number, now: number): string {
  const d = t - now;
  const a = Math.abs(d);
  const unit =
    a < 90
      ? `${a} s`
      : a < 5400
        ? `${Math.round(a / 60)} min`
        : a < 129600
          ? `${Math.round(a / 3600)} h`
          : `${Math.round(a / 86400)} days`;
  return d >= 0 ? `in ${unit}` : `${unit} ago`;
}

export const dateTime = (t: number) =>
  new Date(t * 1000).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
