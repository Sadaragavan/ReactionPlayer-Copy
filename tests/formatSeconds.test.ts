import { describe, expect, it } from 'vitest';
import { formatSignedSeconds } from '../src/lib/utils/format';

describe('formatSignedSeconds', () => {
  it('shows a signed value with two decimals', () => {
    expect(formatSignedSeconds(128980)).toBe('+128.98s');
    expect(formatSignedSeconds(200)).toBe('+0.20s');
    expect(formatSignedSeconds(-1250)).toBe('−1.25s');
    expect(formatSignedSeconds(0)).toBe('+0.00s');
    expect(formatSignedSeconds(-3)).toBe('+0.00s');
  });
});
