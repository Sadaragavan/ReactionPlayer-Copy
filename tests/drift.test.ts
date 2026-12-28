import { describe, expect, it } from 'vitest';
import { isDerailed, nextDrift } from '../src/lib/engine/drift';

const run = { bothRunning: true, sameRate: true, reset: false };

describe('nextDrift (offset locked in once both videos run)', () => {
  it('follows the playheads while a video is paused, with nothing to report', () => {
    expect(nextDrift(undefined, { diffMs: 4200.4, bothRunning: false, sameRate: true, reset: false })).toEqual({ base: 4200, drift: null });
  });

  it('locks the offset the moment both start, with zero drift', () => {
    expect(nextDrift({ base: 4000, drift: null }, { ...run, diffMs: 4200 })).toEqual({ base: 4200, drift: 0 });
  });

  it('keeps the locked offset and reports the change in the difference', () => {
    expect(nextDrift({ base: 4200, drift: 0 }, { ...run, diffMs: 4212 })).toEqual({ base: 4200, drift: 12 });
    expect(nextDrift({ base: 4200, drift: 12 }, { ...run, diffMs: 4050 })).toEqual({ base: 4200, drift: -150 });
  });

  it('locks a new offset after a seek, step or source change', () => {
    expect(nextDrift({ base: 4200, drift: 30 }, { ...run, diffMs: 9000, reset: true })).toEqual({ base: 9000, drift: 0 });
  });

  it('does not track drift while the speeds differ', () => {
    expect(nextDrift({ base: 4200, drift: 0 }, { ...run, diffMs: 5000, sameRate: false })).toEqual({ base: 5000, drift: null });
  });
});

describe('isDerailed', () => {
  it('flags drift at or beyond the limit in either direction', () => {
    expect(isDerailed({ base: 0, drift: 119 }, 120)).toBe(false);
    expect(isDerailed({ base: 0, drift: -120 }, 120)).toBe(true);
    expect(isDerailed({ base: 0, drift: null }, 120)).toBe(false);
    expect(isDerailed(undefined, 120)).toBe(false);
  });
});
