import { describe, expect, it } from 'vitest';
import {
  ICON_STROKE,
  OPEN_PAD_PX,
  REST_SLOT,
  RIPPLE_PUSH_PX,
  TOPBAR_MORPHS,
  buttonWidthForProgress,
  computeRevealProgress,
  computeRippleExtraWidths,
  computeRowLeft,
  interpolatePairPath,
  morphStyle,
  pairProgress
} from '../src/lib/components/session/topbarMorph';

describe('topbar morph reveal progress', () => {
  it('keeps only the hovered button open inside its middle third', () => {
    expect(computeRevealProgress(REST_SLOT * 1.5, 4)).toEqual([0, 1, 0, 0]);
    expect(computeRevealProgress(REST_SLOT * (1 + 1 / 3), 4)).toEqual([0, 1, 0, 0]);
    expect(computeRevealProgress(REST_SLOT * (1 + 2 / 3), 4)).toEqual([0, 1, 0, 0]);
  });

  it('cross-morphs both adjacent buttons simultaneously across the first and third thirds', () => {
    const rightMid = computeRevealProgress(REST_SLOT * (1 + 5 / 6), 4);
    expect(rightMid[1]).toBeCloseTo(0.75, 5);
    expect(rightMid[2]).toBeCloseTo(0.25, 5);
    expect(rightMid[1] + rightMid[2]).toBeCloseTo(1, 5);
    expect(rightMid[0]).toBe(0);

    const seam = computeRevealProgress(REST_SLOT * 2, 4);
    expect(seam[1]).toBeCloseTo(0.5, 5);
    expect(seam[2]).toBeCloseTo(0.5, 5);

    const leftMid = computeRevealProgress(REST_SLOT * (2 + 1 / 6), 4);
    expect(leftMid[1]).toBeCloseTo(0.25, 5);
    expect(leftMid[2]).toBeCloseTo(0.75, 5);
    expect(leftMid[1] + leftMid[2]).toBeCloseTo(1, 5);
  });

  it('keeps outer buttons at 1 across their outer halves and past edges', () => {
    expect(computeRevealProgress(-10, 3)).toEqual([1, 0, 0]);
    expect(computeRevealProgress(REST_SLOT * 0.1, 3)).toEqual([1, 0, 0]);
    expect(computeRevealProgress(REST_SLOT * 2.9, 3)).toEqual([0, 0, 1]);
    expect(computeRevealProgress(REST_SLOT * 3 + 20, 3)).toEqual([0, 0, 1]);
  });

  it('expands surrounding buttons with 1/distance falloff while keeping open buttons tight', () => {
    expect(computeRippleExtraWidths([0, 0, 0, 0, 0])).toEqual([0, 0, 0, 0, 0]);
    const centered = computeRippleExtraWidths([0, 0, 1, 0, 0]);
    expect(centered[2]).toBe(0);
    expect(centered[1]).toBeCloseTo(RIPPLE_PUSH_PX);
    expect(centered[3]).toBeCloseTo(RIPPLE_PUSH_PX);
    expect(centered[0]).toBeCloseTo(RIPPLE_PUSH_PX / 2);
    expect(centered[4]).toBeCloseTo(RIPPLE_PUSH_PX / 2);

    const partial = computeRippleExtraWidths([0, 0, 1, 0.5, 0]);
    expect(partial[2]).toBe(0);
    // Index 3 receives 1 * 14/1 from index 2, attenuated by (1 - 0.5) -> 7.
    expect(partial[3]).toBeCloseTo(RIPPLE_PUSH_PX * 0.5);
    // Index 4 receives additive push: 1 * 14/2 + 0.5 * 14/1 -> 14.
    expect(partial[4]).toBeCloseTo(RIPPLE_PUSH_PX / 2 + RIPPLE_PUSH_PX * 0.5);
  });

  it('never moves the first button right or the last button left of resting bounds', () => {
    const keys = ['lock-open', 'layers', 'save', 'onTop', 'shortcuts', 'theater', 'fullscreen'] as const;
    const restTotal = keys.length * REST_SLOT;
    for (let x = 0; x <= restTotal; x += 4) {
      const ps = computeRevealProgress(x, keys.length);
      const ex = computeRippleExtraWidths(ps);
      const ws = keys.map((k, i) => buttonWidthForProgress(k, ps[i]) + ex[i]);
      const left0 = computeRowLeft(ws);
      const total = ws.reduce((a, b) => a + b, 0);
      const rightLast = left0 + total;
      const leftLast = rightLast - ws[ws.length - 1];
      expect(left0).toBeLessThanOrEqual(0.01);
      expect(left0 + ws[0]).toBeLessThanOrEqual(REST_SLOT + 0.01);
      expect(leftLast).toBeGreaterThanOrEqual(restTotal - REST_SLOT - 0.01);
      expect(rightLast).toBeGreaterThanOrEqual(restTotal - 0.01);
    }
    expect(computeRowLeft(keys.map(() => REST_SLOT))).toBe(0);
  });
});

describe('topbar morph geometry', () => {
  it('includes every top-right icon state with aligned endpoint pairs', () => {
    const expected = [
      'lock-closed',
      'lock-open',
      'layers',
      'save',
      'save-ok',
      'save-failed',
      'onTop',
      'onTop-active',
      'shortcuts',
      'theater',
      'fullscreen',
      'fullscreen-exit'
    ];
    expect(Object.keys(TOPBAR_MORPHS).sort()).toEqual(expected.sort());
    for (const spec of Object.values(TOPBAR_MORPHS)) {
      expect(spec.rest.length).toBeGreaterThan(0);
      expect(spec.done.length).toBeGreaterThan(0);
      for (const pair of spec.pairs) {
        expect(pair.s.length).toBe(pair.e.length);
        for (let i = 0; i < pair.s.length; i++) {
          expect(pair.s[i].length).toBe(pair.e[i].length);
        }
      }
    }
  });

  it('interpolates width, style, and SVG paths smoothly between endpoints', () => {
    expect(buttonWidthForProgress('save', 0)).toBeCloseTo(REST_SLOT);
    expect(buttonWidthForProgress('save', 1)).toBeCloseTo(TOPBAR_MORPHS.save.textW + OPEN_PAD_PX * 2);

    expect(morphStyle(0)).toEqual({ fillOpacity: 0, strokeOpacity: 1, strokeWidth: ICON_STROKE, liftY: 0 });
    expect(morphStyle(1)).toEqual({ fillOpacity: 1, strokeOpacity: 0, strokeWidth: 0, liftY: 0 });
    expect(morphStyle(0.5).liftY).toBeLessThan(0);

    const mid = interpolatePairPath(TOPBAR_MORPHS.layers.pairs[0], 0.5);
    expect(mid.startsWith('M')).toBe(true);
    expect(mid).toContain('C');
  });

  it('staggers morph wave left-to-right or right-to-left while keeping endpoints exact', () => {
    expect(pairProgress(0, 0, 5, 1)).toBe(0);
    expect(pairProgress(0, 4, 5, -1)).toBe(0);
    expect(pairProgress(1, 0, 5, 1)).toBe(1);
    expect(pairProgress(1, 4, 5, -1)).toBe(1);

    expect(pairProgress(0.4, 0, 5, 1)).toBeGreaterThan(pairProgress(0.4, 4, 5, 1));
    expect(pairProgress(0.4, 4, 5, -1)).toBeGreaterThan(pairProgress(0.4, 0, 5, -1));
    expect(pairProgress(0.4, 0, 5, 1)).toBeCloseTo(pairProgress(0.4, 4, 5, -1), 5);
  });
});
