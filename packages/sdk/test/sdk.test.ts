import { describe, it, expect } from 'vitest';
import { createPublicClient, http, type PublicClient } from 'viem';
import {
  encodeRule,
  judge,
  hashClaim,
  newSalt,
  parseUnits,
  formatUnits,
  identifyMetric,
  metricBuilders,
  PRESETS,
  phaseOf,
  score,
  accuracy,
  xlayer,
  DEPLOYMENT,
  verifyCircuit,
  recheck,
  readCalls,
  type CallView,
} from '../src/index.js';

describe('encodeRule', () => {
  const cases: ['>=' | '>' | '<=' | '<', bigint][] = [
    ['>=', 0n],
    ['>=', 478n],
    ['>', 478n],
    ['<=', 1000n],
    ['<', 1000n],
    ['>=', 3_000_000_000_000n], // USDT supply in 6-decimal units
    ['<=', 260_000n * 10n ** 18n], // WOKB supply in wei
  ];
  for (const [op, t] of cases) {
    it(`${op} ${t}: circuit agrees with the exact rule away from the rounding band`, () => {
      const r = encodeRule(op, t);
      const want = (v: bigint) =>
        op === '>=' ? v >= t : op === '>' ? v > t : op === '<=' ? v <= t : v < t;
      const unit = 1n << BigInt(r.shift);
      for (const v of [0n, t / 2n, t, t + 1n, t > 0n ? t - 1n : 0n, t * 2n + 7n, t + unit * 4n]) {
        if (v > t - unit * 2n && v < t + unit * 2n && r.shift > 0) continue; // rounding band
        const j = judge(r, v);
        if (j === 'void') continue;
        expect(j === 'hit', `${v}`).toBe(want(v));
      }
      // the effective bound is never weaker than asked for '>=' rules
      if (r.effective.op === '>=')
        expect(r.effective.bound >= (op === '>' ? t + 1n : t)).toBe(true);
      // headroom: 2^8 x the target still fits
      if (t > 0n) expect(judge(r, t * 200n)).not.toBe('void');
    });
  }
  it('small integer rules are exact', () => {
    const r = encodeRule('>', 478n);
    expect(r).toMatchObject({ shift: 0, atMost: false, threshold: 479n });
    expect(judge(r, 478n)).toBe('miss');
    expect(judge(r, 479n)).toBe('hit');
  });
  it('rejects "< 0"', () => expect(() => encodeRule('<', 0n)).toThrow());
});

describe('units', () => {
  it('round-trips', () => {
    expect(parseUnits('1.5', 18)).toBe(1_500_000_000_000_000_000n);
    expect(formatUnits(1_500_000_000_000_000_000n, 18)).toBe('1.5');
    expect(formatUnits(3025035117342n, 6, 2)).toBe('3,025,035.11');
    expect(() => parseUnits('1.1234567', 6)).toThrow();
    expect(() => parseUnits('abc', 6)).toThrow();
  });
});

describe('metrics', () => {
  it('identifies every preset and parameterised preset, rejects custom targets', () => {
    for (const p of PRESETS) expect(identifyMetric(p.target, p.data)?.id).toBe(p.id);
    const who = '0xEF13e991a967dd0CbF79D0B60ab71cd09401442b';
    const m = metricBuilders.okbBalance(who);
    expect(identifyMetric(m.target, m.data)?.id).toBe(m.id);
    const u = metricBuilders.tokenBalance('USDT', who);
    expect(identifyMetric(u.target, u.data)?.id).toBe(u.id);
    expect(identifyMetric(who, '0x12345678')).toBeNull();
  });
});

describe('hash + salt', () => {
  it('salts are random 32 bytes; hash depends on every field', () => {
    const s = newSalt();
    expect(s).toMatch(/^0x[0-9a-f]{64}$/);
    expect(newSalt()).not.toBe(s);
    const c = { ...PRESETS[0]!, shift: 0, atMost: false, threshold: 1n, at: 100n };
    const h = hashClaim(196, DEPLOYMENT.staketape, DEPLOYMENT.staketape, c, s);
    expect(
      hashClaim(196, DEPLOYMENT.staketape, DEPLOYMENT.staketape, { ...c, threshold: 2n }, s),
    ).not.toBe(h);
    expect(hashClaim(1, DEPLOYMENT.staketape, DEPLOYMENT.staketape, c, s)).not.toBe(h);
  });
});

describe('phases and scoring', () => {
  const base: CallView = {
    id: 0,
    caller: '0x0000000000000000000000000000000000000001',
    stake: 1n,
    committedAt: 0,
    openTime: 100,
    state: 'Committed',
    commitHash: '0x',
    claim: null,
    measured: null,
    measuredAt: null,
  };
  it('walks the lifecycle', () => {
    expect(phaseOf(base, 50, 1000).kind).toBe('sealed');
    expect(phaseOf(base, 100, 1000).kind).toBe('revealable');
    expect(phaseOf(base, 1100, 1000).kind).toBe('forfeitable');
    const rev = {
      ...base,
      state: 'Revealed' as const,
      claim: { ...PRESETS[0]!, shift: 0, atMost: false, threshold: 1n, at: 500n },
    };
    expect(phaseOf(rev, 400, 1000).kind).toBe('measuring');
    expect(phaseOf(rev, 500, 1000, 0)).toEqual({ kind: 'resolvable', until: null });
    expect(phaseOf(rev, 500, 1000, 60)).toEqual({ kind: 'resolvable', until: 560 });
    expect(phaseOf(rev, 560, 1000, 60).kind).toBe('late');
    expect(phaseOf({ ...base, state: 'Hit' }, 0, 1000)).toEqual({ kind: 'final', outcome: 'Hit' });
  });
  it('forfeits count as misses; small samples rank lower', () => {
    const r = (hits: number, misses: number, forfeits: number) => ({
      caller: base.caller,
      calls: hits + misses + forfeits,
      hits,
      misses,
      forfeits,
      voids: 0,
      staked: 0n,
      burned: 0n,
    });
    expect(accuracy(r(1, 0, 1))).toBe(0.5);
    expect(accuracy(r(0, 0, 0))).toBeNull();
    expect(score(r(9, 1, 0))).toBeGreaterThan(score(r(1, 0, 0)));
  });
});

describe.runIf(process.env.LIVE)('live X Layer (read-only)', () => {
  const pub = createPublicClient({ chain: xlayer, transport: http() }) as PublicClient;
  it('the deployed verdict circuit is byte-identical to the local compiler output', async () => {
    const v = await verifyCircuit(pub);
    expect(v.ok).toBe(true);
    expect(v.gates).toBe(226);
  }, 30_000);
  it('live eval agrees with judge()', async () => {
    const r = encodeRule('>=', 5000n);
    const c = { ...PRESETS[0]!, ...r, at: 0n };
    for (const v of [4999n, 5000n, 70000n]) expect(await recheck(pub, c, v)).toBe(judge(r, v));
  }, 30_000);
  it('reads calls', async () => {
    expect(Array.isArray(await readCalls(pub))).toBe(true);
  }, 30_000);
});
