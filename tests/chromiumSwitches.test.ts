import { describe, expect, it } from 'vitest';
import { chromiumSwitches } from '../electron/flags';

const value = (platform: string, env: Record<string, string> = {}, name = 'enable-features') =>
  chromiumSwitches(platform, env).find(([n]) => n === name)?.[1];

describe('Chromium switches', () => {
  it('decodes video on the graphics chip on Linux, under the names Chromium 156 knows', () => {
    const features = value('linux')?.split(',');
    expect(features).toContain('AcceleratedVideoDecodeLinuxGL');
    // Renamed in Chromium, which ignores the old names without a word.
    expect(features).not.toContain('VaapiVideoDecoder');
    expect(features).not.toContain('VaapiVideoDecodeLinuxGL');
  });

  it('turns on system HEVC decoding on Windows and macOS only', () => {
    expect(value('win32')?.split(',')).toContain('PlatformHEVCDecoderSupport');
    expect(value('darwin')).toBe('PlatformHEVCDecoderSupport');
    expect(value('linux')).not.toContain('PlatformHEVCDecoderSupport');
  });

  it('RP_SOFTWARE_DECODE turns graphics-chip decoding off', () => {
    const switches = chromiumSwitches('linux', { RP_SOFTWARE_DECODE: '1' });
    expect(switches).toContainEqual(['disable-accelerated-video-decode']);
    expect(value('linux', { RP_SOFTWARE_DECODE: '1' })).not.toContain('AcceleratedVideoDecodeLinuxGL');
  });

  it('sets enable-features once, and not at all when there is nothing to enable', () => {
    expect(chromiumSwitches('linux', {}).filter(([n]) => n === 'enable-features')).toHaveLength(1);
    expect(chromiumSwitches('linux', { RP_SOFTWARE_DECODE: '1' }).filter(([n]) => n === 'enable-features')).toHaveLength(1);
  });

  it('keeps the Windows capture fix and the Linux-only options on their own systems', () => {
    expect(value('win32', {}, 'disable-features')).toContain('AllowWgcScreenCapturer');
    expect(value('linux', {}, 'disable-features')).toBeUndefined();
    expect(value('linux', {}, 'ozone-platform-hint')).toBe('auto');
    expect(chromiumSwitches('linux', {})).not.toContainEqual(['enable-zero-copy']);
    expect(chromiumSwitches('win32', {})).toContainEqual(['enable-zero-copy']);
  });

  it('silences Chromium unless RP_DEBUG is set, and always enables audio tracks', () => {
    expect(value('linux', {}, 'log-level')).toBe('3');
    expect(value('linux', { RP_DEBUG: '1' }, 'log-level')).toBeUndefined();
    expect(value('win32', {}, 'enable-blink-features')).toBe('AudioVideoTracks');
  });
});
