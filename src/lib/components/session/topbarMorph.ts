/**
 * Runtime helpers for the Manim-generated TopBar symbol-to-text morphs
 * (`scripts/generate_morphs.py` -> `src/lib/assets/topbarMorphs.json`).
 *
 * No Svelte imports, so the progress and interpolation math are unit-testable.
 */
import rawData from '../../assets/topbarMorphs.json';

export interface MorphPair {
  /** Aligned starting (icon slice) subpaths: `[closed, x0, y0, ...cubic coords]`. */
  s: number[][];
  /** Aligned target (Archivo glyph) subpaths: `[closed, x0, y0, ...cubic coords]`. */
  e: number[][];
}

export interface MorphSpec {
  id: string;
  label: string;
  textW: number;
  svgW: number;
  svgH: number;
  rest: string[];
  done: string[];
  pairs: MorphPair[];
}

export type TopbarMorphId = keyof typeof rawData.morphs;

export const REST_SLOT = rawData.restW;
export const ICON_STROKE = rawData.iconStroke;
export const LIFT_PX = rawData.liftPx;
/** Minimal side padding (px) left on an open label so two adjacent open words remain distinct. */
export const OPEN_PAD_PX = 3;
/** Peak extra width (px) added to an immediate neighbor (`d = 1`) when another button morphs open. */
export const RIPPLE_PUSH_PX = 14;
/** Fraction of global `[0..1]` progress spent staggering letters from leading to trailing edge. */
export const WAVE_STAGGER = 0.48;
/** Hover activation zone (px) to the left of the first button (`1/3` slot, matching interior thirds). */
export const LEFT_LEAD_IN_PX = REST_SLOT / 3;

export type MorphDirection = 1 | -1;

export const TOPBAR_MORPHS: Record<TopbarMorphId, MorphSpec> = rawData.morphs;

const clamp01 = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 1 : v);

/**
 * Continuous reveal progress `[0..1]` for every slot given pointer `x` relative to the fixed
 * resting row (`count * slotW` wide).
 *
 * - Inside slot `i`'s middle third: `p[i] = 1` and all other slots are `0`.
 * - Across slot `i`'s third third into slot `i + 1`'s first third (`2/3 * slotW` wide), both
 *   buttons cross-morph simultaneously so `p[i] + p[i + 1] = 1` (`0.5 / 0.5` at the seam).
 * - Outer halves of the first and last buttons stay at `1` since they have no outer neighbor.
 */
export function computeRevealProgress(x: number, count: number, slotW = REST_SLOT): number[] {
  if (count <= 0) return [];
  const totalW = count * slotW;
  const out = new Array<number>(count).fill(0);
  if (x <= 0) {
    out[0] = 1;
    return out;
  }
  if (x >= totalW) {
    out[count - 1] = 1;
    return out;
  }
  const plateau = slotW / 6;
  const ramp = (slotW * 2) / 3;
  for (let i = 0; i < count; i++) {
    const center = (i + 0.5) * slotW;
    if ((i === 0 && x <= center) || (i === count - 1 && x >= center)) {
      out[i] = 1;
      continue;
    }
    const dist = Math.max(0, Math.abs(x - center) - plateau);
    out[i] = dist <= 0 ? 1 : dist >= ramp ? 0 : clamp01(1 - dist / ramp);
  }
  return out;
}

/** Button width (px) morphing from resting icon slot (`48 px`) to tight label width. */
export function buttonWidthForProgress(id: TopbarMorphId, progress: number): number {
  const t = clamp01(progress);
  const openW = TOPBAR_MORPHS[id].textW + OPEN_PAD_PX * 2;
  return REST_SLOT + (openW - REST_SLOT) * t;
}

/**
 * Extra width (px) each button expands by when other buttons morph open.
 *
 * Uses additive `1 / distance` falloff across active morphs so total row width stays steady
 * across cross-morph seams instead of dipping, and attenuates by `(1 - progress[i])` so an
 * already-open label stays tight while closed buttons actually widen (zero gap, zero deadzones).
 */
export function computeRippleExtraWidths(progress: number[], maxPush = RIPPLE_PUSH_PX): number[] {
  const count = progress.length;
  const out = new Array<number>(count).fill(0);
  for (let i = 0; i < count; i++) {
    const pi = clamp01(progress[i]);
    if (pi >= 1) continue;
    let push = 0;
    for (let k = 0; k < count; k++) {
      if (k === i) continue;
      const pk = clamp01(progress[k]);
      if (pk <= 0) continue;
      push += (pk * maxPush) / Math.abs(i - k);
    }
    out[i] = push * (1 - pi);
  }
  return out;
}

/**
 * Horizontal offset (px) for the live button row relative to its resting box `[0, count * slotW]`.
 *
 * Centers expansion symmetrically around the row while clamping so the first button never moves
 * right of its resting bounds (`left <= 0`, `right <= slotW`) and the last button never moves
 * left of its resting bounds (`left >= restTotal - slotW`, `right >= restTotal`).
 */
export function computeRowLeft(widths: number[], slotW = REST_SLOT): number {
  const count = widths.length;
  if (count <= 0) return 0;
  const restTotal = count * slotW;
  let totalW = 0;
  for (let i = 0; i < count; i++) totalW += widths[i];
  const hi = Math.min(0, slotW - widths[0]);
  const lo = Math.max(restTotal - totalW, restTotal - slotW - (totalW - widths[count - 1]));
  const centered = (restTotal - totalW) / 2;
  if (lo > hi) return centered;
  return Math.min(hi, Math.max(lo, centered));
}

/**
 * Per-letter local progress `[0..1]` for directional wave morphing.
 *
 * `dir = 1` sweeps left-to-right (first pair leads, last trails); `dir = -1` sweeps
 * right-to-left. Both endpoints are exact (`0` -> all `0`, `1` -> all `1`).
 */
export function pairProgress(progress: number, index: number, count: number, dir: MorphDirection): number {
  const t = clamp01(progress);
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (count <= 1) return t;
  const rank = dir >= 0 ? index / (count - 1) : (count - 1 - index) / (count - 1);
  return clamp01((t - rank * WAVE_STAGGER) / (1 - WAVE_STAGGER));
}

/** Stroke-to-fill handoff and lift arc matching `scripts/generate_morphs.py`. */
export function morphStyle(progress: number): { fillOpacity: number; strokeOpacity: number; strokeWidth: number; liftY: number } {
  const t = clamp01(progress);
  if (t <= 0) return { fillOpacity: 0, strokeOpacity: 1, strokeWidth: ICON_STROKE, liftY: 0 };
  if (t >= 1) return { fillOpacity: 1, strokeOpacity: 0, strokeWidth: 0, liftY: 0 };
  const uf = clamp01((t - 0.25) / 0.45);
  const fo = uf * uf * (3 - 2 * uf);
  const us = clamp01((t - 0.35) / 0.45);
  const so = 1 - us * us * (3 - 2 * us);
  return {
    fillOpacity: fo,
    strokeOpacity: so,
    strokeWidth: ICON_STROKE * (1 - 0.8 * fo),
    liftY: -LIFT_PX * Math.sin(Math.PI * t)
  };
}

/** Interpolate one Manim-aligned `(icon slice, glyph)` pair into an SVG path `d` string. */
export function interpolatePairPath(pair: MorphPair, progress: number): string {
  const t = clamp01(progress);
  const parts: string[] = [];
  for (let k = 0; k < pair.s.length; k++) {
    const sa = pair.s[k];
    const ea = pair.e[k];
    const closed = sa[0] === 1 && ea[0] === 1;
    const x0 = (sa[1] + (ea[1] - sa[1]) * t).toFixed(1);
    const y0 = (sa[2] + (ea[2] - sa[2]) * t).toFixed(1);
    let seg = `M${x0} ${y0}`;
    for (let j = 3; j < sa.length; j += 6) {
      const h0x = (sa[j] + (ea[j] - sa[j]) * t).toFixed(1);
      const h0y = (sa[j + 1] + (ea[j + 1] - sa[j + 1]) * t).toFixed(1);
      const h1x = (sa[j + 2] + (ea[j + 2] - sa[j + 2]) * t).toFixed(1);
      const h1y = (sa[j + 3] + (ea[j + 3] - sa[j + 3]) * t).toFixed(1);
      const ax = (sa[j + 4] + (ea[j + 4] - sa[j + 4]) * t).toFixed(1);
      const ay = (sa[j + 5] + (ea[j + 5] - sa[j + 5]) * t).toFixed(1);
      seg += `C${h0x} ${h0y} ${h1x} ${h1y} ${ax} ${ay}`;
    }
    if (closed && t >= 0.25) seg += 'Z';
    parts.push(seg);
  }
  return parts.join('');
}
