import { describe, expect, it } from 'vitest';
import { anchorItem, gapForStart, placementOf, sourceEndsEarly, sourceIndexAt, sourceRange, sourceSpans } from '../src/lib/engine/playlist';
import { clampLocal, isActive, timelineRange } from '../src/lib/engine/timeline';

const item = (duration: number, gapMs: number | null = null) => ({ duration, gapMs });

describe('sourceSpans', () => {
  it('starts the first item where its offset puts it', () => {
    expect(sourceSpans([item(100)], 0)[0]).toEqual({ start: 0, end: 100 });
    expect(sourceSpans([item(100)], -3000)[0]).toEqual({ start: 3, end: 103 });
  });

  it('chains items with their breaks', () => {
    const spans = sourceSpans([item(100), item(50, 0), item(30, 2500)], 0);
    expect(spans[1]).toEqual({ start: 100, end: 150 });
    expect(spans[2]).toEqual({ start: 152.5, end: 182.5 });
  });

  it('leaves an item that waits to be started without a start, and everything after it', () => {
    const spans = sourceSpans([item(100), item(50, null), item(30, 0)], 0);
    expect(spans[1]).toEqual({ start: null, end: null });
    expect(spans[2]).toEqual({ start: null, end: null });
  });

  it('does not know an end before the length is known', () => {
    expect(sourceSpans([item(0), item(10, 0)], 0)).toEqual([{ start: 0, end: null }, { start: null, end: null }]);
  });
});

describe('sourceIndexAt: the next one is swapped in the moment the first ends', () => {
  const spans = sourceSpans([item(100), item(50, 5000), item(30, null)], 0);
  // item 1 starts at 105 and ends at 155; item 2 waits.

  it('shows the first item until it ends', () => {
    expect(sourceIndexAt(spans, -10)).toBe(0);
    expect(sourceIndexAt(spans, 99.9)).toBe(0);
  });

  it('swaps at the end, during the break, before the next one plays', () => {
    expect(sourceIndexAt(spans, 100)).toBe(1);
    expect(sourceIndexAt(spans, 104)).toBe(1);
  });

  it('stays on an item that has not been started', () => {
    expect(sourceIndexAt(spans, 155)).toBe(2);
    expect(sourceIndexAt(spans, 5000)).toBe(2);
  });

  it('goes back when the clock does', () => {
    expect(sourceIndexAt(spans, 50)).toBe(0);
  });
});

describe('placement while an item is current', () => {
  const spans = sourceSpans([item(100), item(50, 5000), item(30, null)], 0);

  it('puts a started item at its start', () => {
    expect(placementOf(spans, 1)).toEqual({ offsetMs: -105000, waiting: false });
  });

  it('parks a waiting item at the end of the previous one', () => {
    expect(placementOf(spans, 2)).toEqual({ offsetMs: -155000, waiting: true });
  });

  it('makes a waiting item inactive and parked on its first frame', () => {
    const v = { id: 'a', duration: 30, offsetMs: -155000, waiting: true };
    expect(isActive(v, 200)).toBe(false);
    expect(clampLocal(v, 200)).toBe(0);
  });
});

describe('starting a waiting item by hand', () => {
  const spans = sourceSpans([item(100), item(50, null)], 0);

  it('turns the moment it was started into the break', () => {
    expect(gapForStart(spans, 1, 112.4)).toBe(12400);
    const after = sourceSpans([item(100), item(50, 12400)], 0);
    expect(after[1].start).toBeCloseTo(112.4);
  });

  it('never makes a negative break', () => {
    expect(gapForStart(spans, 1, 90)).toBe(0);
  });

  it('cannot say without the previous end, or for the first item', () => {
    expect(gapForStart(sourceSpans([item(0), item(5, null)], 0), 1, 10)).toBeNull();
    expect(gapForStart(spans, 0, 10)).toBeNull();
  });
});

describe('the playlist on the timeline', () => {
  it('covers the first start to the last known end', () => {
    expect(sourceRange(sourceSpans([item(100), item(50, 5000)], 0))).toEqual({ start: 0, end: 155 });
    expect(sourceRange(sourceSpans([item(100), item(50, null)], 0))).toEqual({ start: 0, end: 100 });
  });

  it('replaces the current item in the timeline range', () => {
    const reaction = { id: 'r', duration: 400, offsetMs: 0 };
    const source = { id: 's', duration: 50, offsetMs: -105000, span: { start: 0, end: 155 } };
    expect(timelineRange([reaction, source])).toEqual({ start: 0, end: 400 });
    const early = { id: 's', duration: 50, offsetMs: 20000, span: { start: -20, end: 135 } };
    expect(timelineRange([reaction, early])).toEqual({ start: -20, end: 400 });
  });

  it('ignores a waiting item that has no span', () => {
    expect(timelineRange([{ id: 'a', duration: 30, offsetMs: 0, waiting: true }, { id: 'b', duration: 10, offsetMs: 0 }])).toEqual({ start: 0, end: 10 });
  });
});

describe('the reaction outlasts the sources', () => {
  it('asks only when it clearly does, and when the end is known', () => {
    expect(sourceEndsEarly(100, 300)).toBe(true);
    expect(sourceEndsEarly(100, 104)).toBe(false);
    expect(sourceEndsEarly(null, 300)).toBe(false);
  });
});

describe('cutting an episode short and skipping ahead', () => {
  it('ends a trimmed episode where it was cut, so the next one starts there', () => {
    const spans = sourceSpans([{ ...item(100), endsAt: 30 }, item(50, 0)], 0);
    expect(spans[0]).toEqual({ start: 0, end: 30 });
    expect(spans[1]).toEqual({ start: 30, end: 80 });
  });

  it('ignores a cut that is not shorter than the episode, or not set', () => {
    expect(sourceSpans([{ ...item(100), endsAt: 500 }], 0)[0].end).toBe(100);
    expect(sourceSpans([{ ...item(100), endsAt: 0 }], 0)[0].end).toBe(100);
  });

  it('gives a skipped episode no time, and starts the next where the last one ended', () => {
    const spans = sourceSpans([{ ...item(100), endsAt: 40 }, { ...item(60, null), skipped: true }, item(50, 0)], 0);
    expect(spans[1]).toEqual({ start: 40, end: 40 });
    expect(spans[2]).toEqual({ start: 40, end: 90 });
  });

  it('lets the clock pass over a skipped episode', () => {
    const spans = sourceSpans([{ ...item(100), endsAt: 40 }, { ...item(60, null), skipped: true }, item(50, 0)], 0);
    expect(sourceIndexAt(spans, 39.9)).toBe(0);
    expect(sourceIndexAt(spans, 40)).toBe(2);
  });
});

describe('anchoring an episode at a point on the timeline', () => {
  it('moves the first episode so a later one starts where it is playing', () => {
    // Episode 2 is playing and lines up with timeline time 780 s; episode 1 is 600 s long.
    const items = [item(600), item(500, null)];
    const { firstOffsetMs, gaps } = anchorItem(items, 1, 780);
    const spans = sourceSpans(items.map((it, j) => ({ ...it, gapMs: gaps[j] })), firstOffsetMs);
    expect(spans[1].start).toBeCloseTo(780, 3);
    expect(spans[0].end).toBeCloseTo(780, 3); // no break: the first episode now ends right where the second starts
    expect(spans[0].start).toBeCloseTo(180, 3);
  });

  it('keeps an existing break before the episode', () => {
    const items = [item(600), item(500, 5000)];
    const { firstOffsetMs, gaps } = anchorItem(items, 1, 800);
    const spans = sourceSpans(items.map((it, j) => ({ ...it, gapMs: gaps[j] })), firstOffsetMs);
    expect(gaps[1]).toBe(5000);
    expect(spans[1].start).toBeCloseTo(800, 3);
    expect(spans[0].end).toBeCloseTo(795, 3);
  });

  it('leaves episodes after the anchored one alone', () => {
    const items = [item(600), item(500, null), item(300, 2000)];
    const { gaps } = anchorItem(items, 1, 700);
    expect(gaps).toEqual([null, 0, 2000]);
  });

  it('anchors the first episode directly', () => {
    expect(anchorItem([item(100)], 0, 12).firstOffsetMs).toBe(-12000);
  });

  it('counts a skipped episode as taking no time', () => {
    const items = [{ ...item(100), endsAt: 40 }, { ...item(60, 0), skipped: true }, item(50, 0)];
    const { firstOffsetMs, gaps } = anchorItem(items, 2, 200);
    const spans = sourceSpans(items.map((it, j) => ({ ...it, gapMs: gaps[j] })), firstOffsetMs);
    expect(spans[2].start).toBeCloseTo(200, 3);
    expect(spans[0].start).toBeCloseTo(160, 3);
  });
});
