import { describe, expect, it } from 'vitest';
import { formatSignedSeconds, parseTime } from '../src/lib/utils/format';

describe('formatSignedSeconds', () => {
  it('shows a signed value with two decimals', () => {
    expect(formatSignedSeconds(128980)).toBe('+128.98s');
    expect(formatSignedSeconds(200)).toBe('+0.20s');
    expect(formatSignedSeconds(-1250)).toBe('−1.25s');
    expect(formatSignedSeconds(0)).toBe('+0.00s');
    expect(formatSignedSeconds(-3)).toBe('+0.00s');
  });
});

describe('parseTime', () => {
  it.each([[' 62.5 ', 62.5], ['1:02.5', 62.5], ['1:02:03.5', 3723.5]])('parses %s', (time, seconds) => {
    expect(parseTime(time)).toBe(seconds);
  });

  it.each(['', '-1', '1:', '1:60', '1:60:00', '1:2:3:4', 'Infinity'])('rejects %j', (time) => {
    expect(parseTime(time)).toBeNull();
  });
});
