import { describe, expect, it } from 'vitest';
import { lacksPicture } from '../src/lib/engine/track';

describe('lacksPicture', () => {
  it('is true when the sound loaded but no picture can be decoded', () => {
    expect(lacksPicture({ readyState: 4, videoWidth: 0, duration: 24 })).toBe(true);
  });
  it('is false for a video with a picture', () => {
    expect(lacksPicture({ readyState: 4, videoWidth: 1920, duration: 24 })).toBe(false);
  });
  it('waits until the metadata has loaded', () => {
    expect(lacksPicture({ readyState: 0, videoWidth: 0, duration: NaN })).toBe(false);
    expect(lacksPicture({ readyState: 1, videoWidth: 0, duration: NaN })).toBe(false);
  });
});
