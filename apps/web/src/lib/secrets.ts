import type { Claim } from '@staketape/sdk';
import type { Hex } from 'viem';

/**
 * A call's secret: the claim and salt behind its commitment hash. Without it the call cannot
 * be revealed, and an unrevealed call is forfeited. Kept in this browser and exportable.
 */
export interface Secret {
  commitHash: Hex;
  caller: string;
  id?: number;
  claim: Claim;
  salt: Hex;
  metricId?: string;
  savedAt: number;
}

const KEY = 'staketape:secrets:v1';

type Stored = Omit<Secret, 'claim'> & {
  claim: Omit<Claim, 'threshold' | 'at'> & { threshold: string; at: string };
};

function readAll(): Record<string, Stored> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Stored>;
  } catch {
    return {};
  }
}

const revive = (s: Stored): Secret => ({
  ...s,
  claim: { ...s.claim, threshold: BigInt(s.claim.threshold), at: BigInt(s.claim.at) },
});
const flatten = (s: Secret): Stored => ({
  ...s,
  claim: { ...s.claim, threshold: s.claim.threshold.toString(), at: s.claim.at.toString() },
});

export function saveSecret(s: Secret) {
  const all = readAll();
  all[s.commitHash.toLowerCase()] = flatten(s);
  localStorage.setItem(KEY, JSON.stringify(all));
}

export function secretFor(commitHash: string): Secret | null {
  const s = readAll()[commitHash.toLowerCase()];
  return s ? revive(s) : null;
}

export function allSecrets(): Secret[] {
  return Object.values(readAll()).map(revive);
}

/** Download every secret as a JSON file. */
export function exportSecrets(filename = 'staketape-secrets.json') {
  const blob = new Blob([JSON.stringify(readAll(), null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Merge secrets from an exported file. Returns how many were added. */
export async function importSecrets(file: File): Promise<number> {
  const incoming = JSON.parse(await file.text()) as Record<string, Stored>;
  const all = readAll();
  let n = 0;
  for (const [k, v] of Object.entries(incoming)) {
    if (!/^0x[0-9a-f]{64}$/.test(k) || !v?.salt || !v?.claim) continue;
    if (!all[k]) n++;
    all[k] = v;
  }
  localStorage.setItem(KEY, JSON.stringify(all));
  return n;
}
