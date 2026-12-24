import { describe, expect, it } from 'vitest';
import { sourceSpans, undoCuts, type PlaylistItem } from '../src/lib/engine/playlist';

describe('going back to an earlier source', () => {
  it('restores the cut length, the skipped episode and the original break', () => {
    // Episode 1 was cut at 4 s, episode 2 skipped, episode 3 played at once.
    const items: PlaylistItem[] = [
      { duration: 10, gapMs: 0, endsAt: 4 },
      { duration: 10, gapMs: 0, skipped: true },
      { duration: 10, gapMs: 0, cutGapMs: 2000 }
    ];
    undoCuts(items, 0, 2);
    expect(items[0].endsAt).toBeUndefined();
    expect(items[1].skipped).toBe(false);
    expect(items[2]).toMatchObject({ gapMs: 2000 });
    expect(items[2].cutGapMs).toBeUndefined();
    expect(sourceSpans(items, 0)[2]).toEqual({ start: 22, end: 32 });
  });
});
