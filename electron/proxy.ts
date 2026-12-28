/**
 * Playable copies of what Chromium cannot play. Nothing is ever written next to the user's files: copies live in the
 * cache folder and are deleted once unused for a month.
 *
 * - Audio: a track that is AC-3, E-AC-3, DTS or TrueHD is silent as far as Chromium is concerned, so that one track is
 *   converted to AAC (small and quick: the video is not touched) and the player plays it alongside the video.
 * - Video: this Electron build has no HEVC decoder on Linux, in hardware or in software, so the picture is re-encoded
 *   to H.264 with every audio track copied as it is. That takes minutes for an episode, so it runs at low priority.
 */
import { createHash } from 'node:crypto';
import { mkdir, readdir, rename, rm, stat, utimes } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { findFfmpeg, runFfmpeg } from './ffmpeg';

/** Bump when old video copies are no longer usable. */
const VIDEO_TAG = 'v1';

/** ffmpeg arguments for an H.264 copy: the first video stream re-encoded, every audio stream copied untouched. */
export function videoCopyArgs(input: string, output: string, vaapi = false): string[] {
  // 8-bit 4:2:0, at most 1920 wide. Short keyframe gaps keep seeking quick.
  const encoder = vaapi
    ? ['-vf', "scale_vaapi=w='trunc(min(1920,iw)/2)*2':h='trunc(ih*ow/iw/2)*2':format=nv12", '-c:v', 'h264_vaapi', '-rc_mode', 'CQP', '-qp', '23']
    : ['-vf', "scale=w='min(1920,iw)':h=-2", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p'];
  return [
    // `info` so that ffmpeg prints the input's length, which progress is measured against.
    '-hide_banner', '-loglevel', 'info', '-nostdin',
    ...(vaapi ? ['-xerror', '-hwaccel', 'vaapi', '-hwaccel_output_format', 'vaapi'] : []),
    '-i', input,
    '-map', '0:v:0', '-map', '0:a?', '-sn', '-dn',
    ...encoder, '-g', '48', '-c:a', 'copy',
    '-progress', 'pipe:1', '-nostats', '-y', '-f', 'matroska', output
  ];
}

export class Proxies {
  readonly #audioJobs = new Map<string, Promise<string>>();
  readonly #videoJobs = new Map<string, { abort: AbortController; job: Promise<string> }>();
  readonly #abort = new AbortController();

  /** `dir` holds converted audio and `videoDir` converted video (the same folder when left out). */
  constructor(
    private readonly dir: string,
    private readonly videoDir = dir
  ) {}

  /** The AAC copy (a `.m4a` file) of the `index`-th audio track of `path`. Converts on the first request, then reuses it. */
  async audio(path: string, index: number, onProgress?: (fraction: number) => void): Promise<string> {
    const key = await this.#key(path, `a${index}`);
    const out = join(this.dir, `${key}.m4a`);
    if (await this.#reuse(out)) return out;
    const running = this.#audioJobs.get(key);
    if (running) return running;
    const job = this.#write(out, this.#abort.signal, async (part) => {
      const ffmpeg = await findFfmpeg();
      if (!ffmpeg) throw new Error('ffmpeg is not available, so this audio cannot be converted.');
      await runFfmpeg(ffmpeg, ['-hide_banner', '-loglevel', 'info', '-nostdin', '-i', path, '-map', `0:a:${index}`, '-vn', '-sn', '-dn', '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', '-y', '-f', 'mp4', part], onProgress, { signal: this.#abort.signal });
    }).finally(() => this.#audioJobs.delete(key));
    this.#audioJobs.set(key, job);
    return job;
  }

  /** The H.264 copy of `path` if one was made before, without starting a conversion. */
  async cachedVideo(path: string): Promise<string | null> {
    const out = join(this.videoDir, `${await this.#key(path, VIDEO_TAG)}.mkv`);
    return (await this.#reuse(out)) ? out : null;
  }

  /** The H.264 copy (a `.mkv` file) of `path`. Reuses an existing copy unless a rebuild was requested. */
  video(path: string, onProgress?: (fraction: number) => void, rebuild = false): Promise<string> {
    const running = this.#videoJobs.get(path);
    if (running) return running.job;
    const abort = new AbortController();
    const signal = AbortSignal.any([abort.signal, this.#abort.signal]);
    const job = this.#prepareVideo(path, signal, onProgress, rebuild).finally(() => this.#videoJobs.delete(path));
    this.#videoJobs.set(path, { abort, job });
    return job;
  }

  cancelVideo(path: string): void {
    this.#videoJobs.get(path)?.abort.abort();
  }

  async #prepareVideo(path: string, signal: AbortSignal, onProgress: ((fraction: number) => void) | undefined, rebuild: boolean): Promise<string> {
    const out = join(this.videoDir, `${await this.#key(path, VIDEO_TAG)}.mkv`);
    signal.throwIfAborted();
    const cached = !rebuild && await this.#reuse(out);
    signal.throwIfAborted();
    if (cached) return out;

    const options = { signal, lowPriority: true };
    return this.#write(out, signal, async (part) => {
      if (process.platform === 'linux') {
        try {
          // Resolve from PATH, not the bundled build: that build cannot initialize VA-API on current systems.
          await runFfmpeg('ffmpeg', videoCopyArgs(path, part, true), onProgress, options);
          return;
        } catch {
          signal.throwIfAborted();
          await rm(part, { force: true });
          signal.throwIfAborted();
          onProgress?.(0);
        }
      }
      const ffmpeg = await findFfmpeg();
      if (!ffmpeg) throw new Error('ffmpeg is not available, so this video cannot be converted.');
      await runFfmpeg(ffmpeg, videoCopyArgs(path, part), onProgress, options);
    });
  }

  /** Stops every conversion that is still running. ffmpeg ignores a closed pipe, so without this one would outlive the app. */
  dispose(): void {
    this.#abort.abort();
  }

  /** At startup, deletes unfinished copies and files that have not been used for `days` days. */
  async prune(days = 30): Promise<void> {
    const limit = Date.now() - days * 86_400_000;
    for (const dir of new Set([this.dir, this.videoDir])) {
      try {
        for (const entry of await readdir(dir, { withFileTypes: true })) {
          if (!entry.isFile()) continue;
          const file = join(dir, entry.name);
          try {
            if (entry.name.endsWith('.part') || (await stat(file)).mtimeMs < limit) await rm(file, { force: true });
          } catch {
            /* Keep pruning even if one file disappeared or could not be removed. */
          }
        }
      } catch {
        /* no cache yet */
      }
    }
  }

  /** A name for the copy that changes when the file does. */
  async #key(path: string, tag: string): Promise<string> {
    const info = await stat(path);
    return createHash('sha1').update(`${path}|${info.size}|${info.mtimeMs}|${tag}`).digest('hex').slice(0, 24);
  }

  /** True when the copy exists; it counts as used now, so pruning leaves it alone. */
  async #reuse(out: string): Promise<boolean> {
    try {
      await stat(out);
    } catch {
      return false;
    }
    void utimes(out, new Date(), new Date()).catch(() => undefined);
    return true;
  }

  /** Publish only a completed copy. On a rebuild, leave the old copy in place until the new one is ready. */
  async #write(out: string, signal: AbortSignal, encode: (part: string) => Promise<void>): Promise<string> {
    const part = `${out}.part`;
    try {
      signal.throwIfAborted();
      await mkdir(dirname(out), { recursive: true });
      signal.throwIfAborted();
      await encode(part);
      signal.throwIfAborted();
      await rename(part, out);
    } catch (err) {
      await rm(part, { force: true }).catch(() => undefined);
      signal.throwIfAborted();
      throw err;
    }
    return out;
  }
}
