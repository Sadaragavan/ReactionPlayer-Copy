/**
 * Unlinked playback: the offset between two videos is locked in once both are running, and what moves afterwards is
 * drift. `base` is the playhead difference (follower − master, ms) that the user set up; `drift` is how far the
 * difference has moved from it since. Null drift means nothing is being tracked (a video is paused or the speeds differ,
 * so the difference changes on purpose).
 */
export interface DriftReading {
  base: number;
  drift: number | null;
}

export interface DriftInput {
  /** Follower playhead − master playhead, in ms. */
  diffMs: number;
  bothRunning: boolean;
  /** Equal playback rates; with different ones the difference changes by design. */
  sameRate: boolean;
  /** The user seeked, stepped or switched source since the last reading. */
  reset: boolean;
}

export function nextDrift(prev: DriftReading | undefined, i: DriftInput): DriftReading {
  const tracking = i.bothRunning && i.sameRate;
  if (!tracking) return { base: Math.round(i.diffMs), drift: null };
  if (!prev || prev.drift === null || i.reset) return { base: Math.round(i.diffMs), drift: 0 };
  return { base: prev.base, drift: Math.round(i.diffMs) - prev.base };
}

export const isDerailed = (r: DriftReading | undefined, limitMs: number): boolean => !!r && r.drift !== null && Math.abs(r.drift) >= limitMs;

/** 0 → in sync, 1 → at or past the limit. Small jitter (under a quarter of the limit) stays untinted. */
export function driftSeverity(drift: number | null | undefined, limitMs: number): number {
  if (drift === null || drift === undefined) return 0;
  const t = (Math.abs(drift) / limitMs - 0.25) / 0.75;
  return Math.min(1, Math.max(0, t));
}
