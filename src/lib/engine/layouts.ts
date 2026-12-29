/**
 * Layout engine: turns a layout type + video count into layer placements, and
 * owns the built-in (“standard”) presets.
 *
 * Slots are ordered like `session.videos`: slot 0 is the source, slot 1 the
 * reaction, slots 2–3 the extras. Each slot carries a `zIndex`; unless a preset
 * says otherwise the source is on top, then the reaction, then the extras.
 */
import type { ID, LayerTransform, LayoutType, Preset, Rect, SessionVideo } from '../types';
import { ZERO_CROP } from '../utils/geometry';
import { defaultZ } from './zorder';

export const makeTransform = (rect: Rect, over: Partial<LayerTransform> = {}): LayerTransform => ({
  ...rect,
  zIndex: 0,
  crop: { ...ZERO_CROP },
  opacity: 1,
  fit: 'contain',
  aspect: 'auto',
  ...over
});

/** Source left half, everything else stacked on the right half. */
function split(n: number): Rect[] {
  const rest = n - 1;
  return [
    { x: 0, y: 0, w: 0.5, h: 1 },
    ...Array.from({ length: rest }, (_, i) => ({ x: 0.5, y: i / rest, w: 0.5, h: 1 / rest }))
  ];
}

/** Equal cells. Two videos stack; three leave the bottom cell centred; four make a 2×2. */
function grid(n: number): Rect[] {
  if (n <= 2) return [{ x: 0, y: 0, w: 1, h: 0.5 }, { x: 0, y: 0.5, w: 1, h: 0.5 }].slice(0, n);
  const cells: Rect[] = [
    { x: 0, y: 0, w: 0.5, h: 0.5 },
    { x: 0.5, y: 0, w: 0.5, h: 0.5 },
    { x: 0, y: 0.5, w: 0.5, h: 0.5 },
    { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }
  ];
  if (n === 3) cells[2] = { x: 0.25, y: 0.5, w: 0.5, h: 0.5 };
  return cells.slice(0, n);
}

/** Reaction fills the canvas; the source sits on top of it as an inset. Extras take the other corners. */
function pip(n: number, corner: 'br' | 'bl' = 'br'): Rect[] {
  const size = 0.32;
  const m = 0.02;
  const inset = (right: boolean, bottom: boolean): Rect => ({
    x: right ? 1 - size - m : m,
    y: bottom ? 1 - size - m : m,
    w: size,
    h: size
  });
  const rects: Rect[] = [inset(corner === 'br', true), { x: 0, y: 0, w: 1, h: 1 }, inset(true, false), inset(false, false)];
  return rects.slice(0, n);
}

export function buildLayout(type: LayoutType, count: number, corner: 'br' | 'bl' = 'br'): LayerTransform[] {
  if (count === 1) return [makeTransform({ x: 0, y: 0, w: 1, h: 1 }, { zIndex: defaultZ(0, 1) })];
  const n = Math.min(4, Math.max(2, count));
  const rects = type === 'grid' ? grid(n) : type === 'pip' ? pip(n, corner) : split(n);
  return rects.map((r, i) => makeTransform(r, { zIndex: defaultZ(i, rects.length) }));
}

/** Maps slot i → videos[i] and returns coordinates keyed by video id. */
export function slotsToCoordinates(videos: Pick<SessionVideo, 'id'>[], slots: LayerTransform[]): Record<ID, LayerTransform> {
  const out: Record<ID, LayerTransform> = {};
  videos.forEach((v, i) => {
    const slot = slots[i] ?? slots[slots.length - 1];
    out[v.id] = { ...slot, crop: { ...slot.crop } };
  });
  return out;
}

/** Reads the current placement back as slots (used when saving a preset). Hidden and locked are about this session's layers, not the layout, so they are left out. */
export function coordinatesToSlots(videos: Pick<SessionVideo, 'id'>[], coords: Record<ID, LayerTransform>): LayerTransform[] {
  return videos.map((v) => {
    const { hidden: _hidden, locked: _locked, ...c } = coords[v.id];
    return { ...c, crop: { ...c.crop } };
  });
}

/* ── Built-in presets ─────────────────────────────────────── */

/** `z` lists each slot's stacking (higher is on top); without it the source is on top. */
function builtIn(id: string, name: string, layoutType: LayoutType, rects: Rect[], z?: number[]): Preset {
  return {
    id: `std_${id}`,
    name,
    builtIn: true,
    layoutType,
    slots: rects.map((r, i) => makeTransform(r, { zIndex: z?.[i] ?? defaultZ(i, rects.length) })),
    createdAt: 0,
    updatedAt: 0
  };
}

/** Compact 16:9-proportioned corner inset with breathing room from the canvas edge. */
function cornerInset(corner: 'tl' | 'tr' | 'bl' | 'br', w = 0.26, h = 0.26, m = 0.025): Rect {
  const right = corner === 'tr' || corner === 'br';
  const bottom = corner === 'bl' || corner === 'br';
  return {
    x: right ? 1 - w - m : m,
    y: bottom ? 1 - h - m : m,
    w,
    h
  };
}

/** Source fills the canvas; the reaction sits in a corner above it. */
function camCorner(corner: 'tl' | 'tr' | 'bl' | 'br'): Rect[] {
  return [{ x: 0, y: 0, w: 1, h: 1 }, cornerInset(corner)];
}

/** Reaction fills the canvas; the source sits in a corner above it. */
function sourceCorner(corner: 'tl' | 'tr' | 'bl' | 'br'): Rect[] {
  return [cornerInset(corner), { x: 0, y: 0, w: 1, h: 1 }];
}

export function builtInPresets(): Preset[] {
  return [
    builtIn('rx-br', 'Cam bottom right', 'pip', camCorner('br'), [0, 1]),
    builtIn('rx-bl', 'Cam bottom left', 'pip', camCorner('bl'), [0, 1]),
    builtIn('rx-tr', 'Cam top right', 'pip', camCorner('tr'), [0, 1]),
    builtIn('rx-tl', 'Cam top left', 'pip', camCorner('tl'), [0, 1]),
    builtIn('pip-br', 'Source bottom right', 'pip', sourceCorner('br')),
    builtIn('pip-bl', 'Source bottom left', 'pip', sourceCorner('bl')),
    builtIn('cinema', 'Focus 65/35', 'custom', [
      { x: 0, y: 0, w: 0.65, h: 1 },
      { x: 0.65, y: 0, w: 0.35, h: 1 }
    ]),
    builtIn('rx-lead', 'Reaction lead', 'custom', [
      { x: 0.65, y: 0, w: 0.35, h: 1 },
      { x: 0, y: 0, w: 0.65, h: 1 }
    ]),
    builtIn('shelf', 'Cinema stack', 'custom', [
      { x: 0, y: 0, w: 1, h: 0.72 },
      { x: 0.22, y: 0.72, w: 0.56, h: 0.28 }
    ]),
    builtIn('trio-stage', 'Wide stage trio', 'custom', [
      { x: 0, y: 0, w: 1, h: 0.64 },
      { x: 0, y: 0.64, w: 0.5, h: 0.36 },
      { x: 0.5, y: 0.64, w: 0.5, h: 0.36 }
    ]),
    builtIn('trio-rail', 'Sidebar trio', 'custom', [
      { x: 0, y: 0, w: 0.68, h: 1 },
      { x: 0.68, y: 0, w: 0.32, h: 0.5 },
      { x: 0.68, y: 0.5, w: 0.32, h: 0.5 }
    ]),
    builtIn('quad', 'Quad grid', 'grid', grid(4))
  ];
}
