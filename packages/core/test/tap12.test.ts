import { describe, it, expect } from 'vitest';
import {
  commitmentRef,
  referenceRef,
  parseRef,
  commitmentId,
  deriveStatus,
  verdictScv,
  REC_VERDICT,
  GRACE_SECONDS,
} from '../src/tap12.js';

// Worked examples from the TAP-12 specification (§ Test Cases).
const HUB = '0xe61A9C7213a6Aa616C246a2B569e555B417b25ee';
const TO = '0x0000000000000000000000c40b4a0ba288b4d2a87fc07db5f4c929f87dfda282';
const EXAMPLE_ID = '0xa7df3a8c829184ef7aa7d58ca798ede329157250076430fb979e5128e5ea2e0b';

describe('TAP-12 ref layout (spec examples)', () => {
  it('Example 1: commitment ref (forecast, open 1791259200)', () => {
    const ref = commitmentRef('forecast', 1791259200n);
    expect(ref).toBe('0x53435631010200000000' + '6ac47240' + '00'.repeat(18));
  });

  it('Example 3: verdict ref = tag ‖ 0x03 ‖ first 27 bytes of the commitment id', () => {
    expect(referenceRef(REC_VERDICT, EXAMPLE_ID)).toBe(
      '0x5343563103a7df3a8c829184ef7aa7d58ca798ede329157250076430fb979e51',
    );
  });

  it('parses a commitment ref back to its fields', () => {
    const p = parseRef(commitmentRef('forecast', 1791259200n));
    expect(p.isRecord).toBe(true);
    expect(p.kind).toBe('forecast');
    expect(p.openTime).toBe(1791259200n);
    expect(p.reservedZero).toBe(true);
  });

  it('a ref without the SCV1 tag is not a record', () => {
    expect(parseRef('0x' + '00'.repeat(32)).isRecord).toBe(false);
  });
});

describe('TAP-12 commitment id (spec Example 2)', () => {
  it('matches keccak256 over the canonical preimage', () => {
    expect(commitmentId(196, HUB, TO, 7)).toBe(EXAMPLE_ID);
  });
});

describe('TAP-12 status (§7)', () => {
  const base = { malformed: false, hasVerifiedReveal: false, hasDesignatedVerdict: false };
  const open = 1000n;
  it('sealed before open', () => {
    expect(deriveStatus({ ...base, openTime: open, now: 999n })).toBe('sealed');
  });
  it('due within the grace period', () => {
    expect(deriveStatus({ ...base, openTime: open, now: open + 1n })).toBe('due');
  });
  it('unrevealed after the grace period with no reveal', () => {
    expect(deriveStatus({ ...base, openTime: open, now: open + GRACE_SECONDS })).toBe('unrevealed');
  });
  it('revealed, then judged', () => {
    expect(deriveStatus({ ...base, openTime: open, now: 2000n, hasVerifiedReveal: true })).toBe(
      'revealed',
    );
    expect(
      deriveStatus({
        malformed: false,
        openTime: open,
        now: 2000n,
        hasVerifiedReveal: true,
        hasDesignatedVerdict: true,
      }),
    ).toBe('judged');
  });
  it('malformed wins over everything', () => {
    expect(
      deriveStatus({ ...base, malformed: true, openTime: open, now: 5n, hasVerifiedReveal: true }),
    ).toBe('malformed');
  });
});

describe('TAP-12 verdict content', () => {
  it('requires sources for hit/miss', () => {
    expect(() =>
      verdictScv({
        commitment: { chainId: 196, to: `0x${'0'.repeat(64)}`, inboxIndex: 1 },
        outcome: 'hit',
      }),
    ).toThrow();
    expect(
      verdictScv({
        commitment: { chainId: 196, to: `0x${'0'.repeat(64)}`, inboxIndex: 1 },
        outcome: 'undecidable',
      }),
    ).toMatchObject({ type: 'verdict', outcome: 'undecidable' });
  });
});
