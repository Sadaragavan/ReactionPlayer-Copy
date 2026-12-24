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
});
