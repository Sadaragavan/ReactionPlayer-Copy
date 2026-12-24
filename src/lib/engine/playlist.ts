/**
 * Source playlist maths. Pure functions, no DOM, no stores.
 *
 * A reactor may react to several episodes in a row, so one source layer can hold a playlist. Each item sits on the shared
 * timeline (master seconds): the first where its `offsetMs` puts it, every later one after the previous item ends plus a
 * `gapMs` break. A break of `null` means the item starts only when the user starts it, so until then it waits on its first
 * frame while the reaction plays on.
 */
import type { SessionVideo, SourceItem } from '../types';

export type PlaylistItem = Pick<SourceItem, 'duration' | 'gapMs'> & Partial<Pick<SourceItem, 'endsAt' | 'skipped' | 'cutGapMs'>>;

/** How long an episode takes on the timeline: its length, cut short if the next one was played early, or nothing if it was skipped. */
export function effectiveDuration(item: PlaylistItem): number {
  if (item.skipped) return 0;
  return item.endsAt !== undefined && item.endsAt > 0 && item.duration > 0 ? Math.min(item.duration, item.endsAt) : item.duration;
}

export interface Span {
  /** Master seconds at which the item starts, or null while it waits to be started. */
  start: number | null;
  /** Master seconds at which it ends, or null when it has not started or its length is not known yet. */
  end: number | null;
}

/** Where every item starts and ends on the timeline. `firstOffsetMs` is the first item's offset (`local = T + offset`). */
export function sourceSpans(items: readonly PlaylistItem[], firstOffsetMs: number): Span[] {
  const spans: Span[] = [];
  items.forEach((item, i) => {
    const prevEnd = i > 0 ? spans[i - 1].end : null;
    let start: number | null;
    if (i === 0) start = -firstOffsetMs / 1000 + 0; // + 0 turns -0 into 0
    else if (item.skipped) start = prevEnd;
    else start = prevEnd !== null && item.gapMs !== null ? prevEnd + Math.max(0, item.gapMs) / 1000 : null;
    const length = effectiveDuration(item);
    spans.push({ start, end: start !== null && (length > 0 || item.skipped) ? start + length : null });
  });
  return spans;
}

/**
 * Places episode `i` so that it starts at `startSec` on the timeline, moving the whole chain if it has to. Episodes before it
 * that were waiting to be started get no break (so their end, and so this one's start, is known), and the first episode's
 * offset is worked out from the rest. Returns the first offset and every episode's break.
 */
export function anchorItem(items: readonly PlaylistItem[], i: number, startSec: number): { firstOffsetMs: number; gaps: (number | null)[] } {
  const gaps = items.map((it, j) => (j > 0 && j <= i && it.gapMs === null ? 0 : it.gapMs));
  // Where episode i would start if the first one started at 0.
  let rel = 0;
  for (let j = 0; j <= i; j++) {
    if (j > 0) rel += (items[j].skipped ? 0 : Math.max(0, gaps[j] ?? 0) / 1000);
    if (j < i) rel += effectiveDuration(items[j]);
  }
  return { firstOffsetMs: Math.round(-(startSec - rel) * 1000) + 0, gaps };
}

/**
 * Which item is on screen at master time `t`: the first, until it has ended; then the next, which is shown (not
 * played) from the instant the previous one ends, and so on. An item that has not started keeps the screen.
 */
export function sourceIndexAt(spans: readonly Span[], t: number): number {
  let i = 0;
  while (i < spans.length - 1) {
    const end = spans[i].end;
    if (end === null || t < end) break;
    i++;
  }
  return i;
}

/** The part of the timeline the playlist covers so far: from the first start to the last known end. */
export function sourceRange(spans: readonly Span[]): { start: number; end: number } | null {
  const first = spans[0]?.start;
  if (first === undefined || first === null) return null;
  let end: number | null = null;
  for (const s of spans) if (s.end !== null) end = s.end;
  return end === null ? null : { start: first, end };
}

export interface Placement {
  /** The offset the layer should have while this item is current. */
  offsetMs: number;
  /** True while the item has not been started. */
  waiting: boolean;
}

/** How the layer is placed on the timeline while item `i` is current. A waiting item is parked at the end of the one before. */
export function placementOf(spans: readonly Span[], i: number): Placement {
  const s = spans[i];
  if (s?.start !== null && s?.start !== undefined) return { offsetMs: Math.round(-s.start * 1000) + 0, waiting: false };
  const prevEnd = spans[i - 1]?.end ?? 0;
  return { offsetMs: Math.round(-prevEnd * 1000) + 0, waiting: true };
}

/** The break that makes item `i` start at `startSec` (never negative). Null when the previous item's end is not known. */
export function gapForStart(spans: readonly Span[], i: number, startSec: number): number | null {
  const prevEnd = spans[i - 1]?.end;
  if (i === 0 || prevEnd === null || prevEnd === undefined) return null;
  return Math.max(0, Math.round((startSec - prevEnd) * 1000));
}

/** The reaction outlasts the sources by more than `slackSec`: time for the question “play another source?”. */
export function sourceEndsEarly(sourceEnd: number | null, reactionEnd: number, slackSec = 5): boolean {
  return sourceEnd !== null && reactionEnd > sourceEnd + slackSec;
}

/**
 * Copies the current episode's fields onto the layer that holds the playlist, so everything else in the app sees an
 * ordinary video. Mutates `v`; does nothing when it has no playlist.
 */
export function mirrorCurrentItem(v: SessionVideo): void {
  const items = v.sources;
  if (!items?.length) return;
  const i = Math.min(Math.max(v.sourceIndex ?? 0, 0), items.length - 1);
  const it = items[i];
  const place = placementOf(sourceSpans(items, v.firstOffsetMs ?? 0), i);
  v.sourceIndex = i;
  v.title = it.title;
  v.kind = it.kind;
  v.url = it.url;
  v.filePath = it.filePath;
  v.fileName = it.fileName;
  v.fileSize = it.fileSize;
  v.duration = effectiveDuration(it);
  v.audioTrack = it.audioTrack;
  v.subtitle = it.subtitle;
  v.offsetMs = place.offsetMs;
  v.waiting = place.waiting;
}

/** Undoes the cuts and skips made from episode `from` up to `to`, restoring the breaks "play now" overrode. */
export function undoCuts(items: PlaylistItem[], from: number, to: number): void {
  for (let j = from; j <= to; j++) {
    const item = items[j];
    item.skipped = false;
    item.endsAt = undefined;
    if (j > from && item.cutGapMs !== undefined) {
      item.gapMs = item.cutGapMs;
      delete item.cutGapMs;
    }
  }
}
