import { describe, expect, it } from 'vitest';
import { commandFor } from '../src/lib/engine/keymap';

describe('VLC-style keys', () => {
  it('maps source, stop, frame and speed keys', () => {
    expect(['n', 'p', 's', 'e', ']'].map((key) => commandFor({ key }, 5)?.do)).toEqual(['next', 'previous', 'stop', 'frame', 'rate']);
  });
  it('sizes jumps by modifier', () => {
    const size = (m: object) => commandFor({ key: 'ArrowRight', ...m }, 5);
    expect([{}, { shiftKey: true }, { altKey: true }, { ctrlKey: true }].map(size)).toEqual([5, 3, 10, 60].map((seconds) => ({ do: 'jump', seconds })));
  });
  it('leaves other Ctrl shortcuts alone', () => {
    expect(commandFor({ key: 's', ctrlKey: true }, 5)).toBeNull();
    expect(commandFor({ key: 'l', ctrlKey: true }, 5)?.do).toBe('panel');
  });

  it('maps sync, subtitle delay and track controls without capturing unrelated Ctrl shortcuts', () => {
    expect(['j', 'k', 'g', 'h', 'b', 'v'].map((key) => commandFor({ key }, 5))).toEqual([
      { do: 'syncOffset', dir: -1 }, { do: 'syncOffset', dir: 1 },
      { do: 'subtitleDelay', dir: -1 }, { do: 'subtitleDelay', dir: 1 },
      { do: 'audioTrack' }, { do: 'subtitleTrack' }
    ]);
    expect(commandFor({ key: 't', ctrlKey: true }, 5)).toEqual({ do: 'goToTime' });
    expect(commandFor({ key: 't', ctrlKey: true, shiftKey: true }, 5)).toBeNull();
    expect(commandFor({ key: 'v', ctrlKey: true }, 5)).toBeNull();
  });
});
