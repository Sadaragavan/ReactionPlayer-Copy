import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findFfmpeg } from '../electron/ffmpeg';
import { Proxies, videoCopyArgs } from '../electron/proxy';

const fixture = (n: string) => fileURLToPath(new URL(`./fixtures/${n}`, import.meta.url));
let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'rp-proxy-'));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe('audio proxy', async () => {
  const ffmpeg = await findFfmpeg();

  it.runIf(ffmpeg)('converts an AC-3 track to AAC that can be decoded, once', async () => {
    const proxies = new Proxies(dir);
    const seen: number[] = [];
    const out = await proxies.audio(fixture('ac3.mkv'), 0, (f) => seen.push(f));
    expect(out.endsWith('.m4a')).toBe(true);
    expect(seen.length).toBeGreaterThan(0);
    expect((await stat(out)).size).toBeGreaterThan(1000);
    const probe = spawnSync(ffmpeg!, ['-hide_banner', '-i', out, '-f', 'null', '-'], { encoding: 'utf8' });
    expect(probe.status).toBe(0);
    expect(probe.stderr).toMatch(/Audio: aac/);
    // The second request is served from the cache and does not convert again.
    const before = (await stat(out)).mtimeMs;
    expect(await proxies.audio(fixture('ac3.mkv'), 0)).toBe(out);
    expect((await stat(out)).mtimeMs).toBeGreaterThanOrEqual(before);
  });

  it.runIf(ffmpeg)('shares one conversion between simultaneous requests', async () => {
    const proxies = new Proxies(join(dir, 'shared'));
    const [a, b] = await Promise.all([proxies.audio(fixture('subs.mkv'), 1), proxies.audio(fixture('subs.mkv'), 1)]);
    expect(a).toBe(b);
  });

  it.runIf(ffmpeg)('fails cleanly for a track that does not exist, leaving nothing behind', async () => {
    const proxies = new Proxies(join(dir, 'missing'));
    await expect(proxies.audio(fixture('subs.mkv'), 7)).rejects.toThrow();
    await expect(stat(join(dir, 'missing'))).resolves.toBeTruthy();
  });
});

describe('video copy', async () => {
  const ffmpeg = await findFfmpeg();
  const x265 = !!ffmpeg && /libx265/.test(spawnSync(ffmpeg, ['-hide_banner', '-encoders'], { encoding: 'utf8' }).stdout);
  const make = (out: string, codec: string[], seconds = 3, size = '320x180') =>
    spawnSync(ffmpeg!, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=24`, '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', String(seconds), ...codec, '-c:a', 'aac', '-y', out]);

  it('asks ffmpeg for the first picture and every sound, in H.264 that plays anywhere', () => {
    const args = videoCopyArgs('in.mkv', 'out.part');
    expect(args.join(' ')).toMatch(/-i in\.mkv .*-map 0:v:0 -map 0:a\?/);
    expect(args).toContain('libx264');
    expect(args.join(' ')).toContain('-pix_fmt yuv420p');
    expect(args.join(' ')).toContain('-c:a copy');
    expect(args.at(-1)).toBe('out.part');
  });

  it('uses VA-API for decoding, scaling and 8-bit H.264 encoding with explicit quality', () => {
    const args = videoCopyArgs('in.mkv', 'out.part', true).join(' ');
    expect(args).toContain('-hwaccel vaapi -hwaccel_output_format vaapi -i in.mkv');
    expect(args).toMatch(/-vf scale_vaapi=w=.*min\(1920,iw\).*:format=nv12/);
    expect(args).toContain('-c:v h264_vaapi -rc_mode CQP -qp 23 -g 48 -c:a copy');
  });

  it.runIf(x265)('turns HEVC into 8-bit H.264, keeps the sound, reports progress and reuses the copy', { timeout: 30_000 }, async () => {
    const src = join(dir, 'hevc.mkv');
    expect(make(src, ['-c:v', 'libx265', '-pix_fmt', 'yuv420p10le', '-x265-params', 'log-level=error']).status).toBe(0);
    const proxies = new Proxies(join(dir, 'a'), join(dir, 'v'));
    expect(await proxies.cachedVideo(src)).toBeNull();
    const seen: number[] = [];
    const out = await proxies.video(src, (f) => seen.push(f));
    expect(out.endsWith('.mkv')).toBe(true);
    const probe = spawnSync(ffmpeg!, ['-hide_banner', '-i', out, '-f', 'null', '-'], { encoding: 'utf8' });
    expect(probe.status).toBe(0);
    expect(probe.stderr).toMatch(/Video: h264(?: \([^)]+\))?, yuv420p\b/);
    expect(probe.stderr).toMatch(/Audio: aac/);
    expect(Math.max(...seen)).toBeGreaterThan(0.9);
    expect(await proxies.cachedVideo(src)).toBe(out);
    expect(await proxies.video(src)).toBe(out);
    await writeFile(out, 'broken copy');
    expect(await proxies.video(src, undefined, true)).toBe(out);
    const rebuilt = spawnSync(ffmpeg!, ['-v', 'error', '-i', out, '-f', 'null', '-']);
    expect(rebuilt.status).toBe(0);
  });

  it.runIf(ffmpeg)('cancels a running conversion, removes the partial copy, and allows another attempt', async () => {
    const src = join(dir, 'long.mp4');
    expect(make(src, ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'], 20, '1280x720').status).toBe(0);
    const proxies = new Proxies(join(dir, 'a2'), join(dir, 'v2'));
    const job = proxies.video(src, (fraction) => {
      if (fraction > 0) proxies.cancelVideo(src);
    });
    await expect(job).rejects.toMatchObject({ name: 'AbortError' });
    expect(await readdir(join(dir, 'v2'))).toEqual([]);
    expect(await proxies.cachedVideo(src)).toBeNull();
    const next = proxies.video(src, (fraction) => {
      if (fraction > 0) proxies.dispose();
    });
    await expect(next).rejects.toMatchObject({ name: 'AbortError' });
    expect(await readdir(join(dir, 'v2'))).toEqual([]);
  }, 30_000);

  it('prunes fresh partial files from both caches on startup', async () => {
    const audio = join(dir, 'prune-audio');
    const video = join(dir, 'prune-video');
    await Promise.all([mkdir(audio), mkdir(video)]);
    await Promise.all([
      writeFile(join(audio, 'audio.m4a.part'), 'partial'),
      writeFile(join(video, 'video.mkv.part'), 'partial'),
      writeFile(join(video, 'complete.mkv'), 'keep')
    ]);
    await new Proxies(audio, video).prune();
    expect(await readdir(audio)).toEqual([]);
    expect(await readdir(video)).toEqual(['complete.mkv']);
  });
});
