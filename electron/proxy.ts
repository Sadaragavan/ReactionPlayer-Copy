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

/** Bump when `videoCopyArgs` changes, so copies made the old way are not reused. */
const VIDEO_TAG = 'v1';

/** ffmpeg arguments for an H.264 copy: the first video stream re-encoded, every audio stream copied untouched. */
export function videoCopyArgs(input: string, output: string): string[] {
  return [
    // `info` so that ffmpeg prints the input's length, which progress is measured against.
    '-hide_banner', '-loglevel', 'info', '-nostdin', '-i', input,
    '-map', '0:v:0', '-map', '0:a?', '-sn', '-dn',
    // 8-bit 4:2:0, at most 1920 wide, plays on any computer and on the graphics chip. Short keyframe gaps keep seeking quick.
    '-vf', "scale=w='min(1920,iw)':h=-2",
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-g', '48',
    '-c:a', 'copy',
    '-progress', 'pipe:1', '-nostats', '-y', '-f', 'matroska', output
  ];
}

export class Proxies {
  readonly #jobs = new Map<string, Promise<string>>();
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
    return this.#make(
      key,
      out,
      (part) => ['-hide_banner', '-loglevel', 'info', '-nostdin', '-i', path, '-map', `0:a:${index}`, '-vn', '-sn', '-dn', '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', '-y', '-f', 'mp4', part],
      'audio',
      onProgress
    );
  }

  /** The H.264 copy of `path` if one was made before, without starting a conversion. */
  async cachedVideo(path: string): Promise<string | null> {
    const out = join(this.videoDir, `${await this.#key(path, VIDEO_TAG)}.mkv`);
    return (await this.#reuse(out)) ? out : null;
  }

  /** The H.264 copy (a `.mkv` file) of `path`. Converts on the first request, then reuses it. */
  async video(path: string, onProgress?: (fraction: number) => void): Promise<string> {
    const key = await this.#key(path, VIDEO_TAG);
    const out = join(this.videoDir, `${key}.mkv`);
    if (await this.#reuse(out)) return out;
    return this.#make(key, out, (part) => videoCopyArgs(path, part), 'video', onProgress, true);
  }

  /** Stops every conversion that is still running. ffmpeg ignores a closed pipe, so without this one would outlive the app. */
  dispose(): void {
    this.#abort.abort();
  }

  /** Deletes converted files that have not been used for `days` days. */
  async prune(days = 30): Promise<void> {
    const limit = Date.now() - days * 86_400_000;
    for (const dir of new Set([this.dir, this.videoDir])) {
      try {
        for (const name of await readdir(dir)) {
          const file = join(dir, name);
          if ((await stat(file)).mtimeMs < limit) await rm(file, { force: true });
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

  /** Runs one conversion into `out` (through a `.part` file, so a half-written copy is never used); simultaneous requests share it. */
  #make(key: string, out: string, args: (part: string) => string[], what: string, onProgress?: (fraction: number) => void, lowPriority = false): Promise<string> {
    const running = this.#jobs.get(key);
    if (running) return running;
    const job = (async () => {
      const ffmpeg = await findFfmpeg();
      if (!ffmpeg) throw new Error(`ffmpeg is not available, so this ${what} cannot be converted.`);
      await mkdir(dirname(out), { recursive: true });
      const part = `${out}.part`;
      try {
        await runFfmpeg(ffmpeg, args(part), onProgress, { signal: this.#abort.signal, lowPriority });
        await rename(part, out);
      } catch (err) {
        await rm(part, { force: true }).catch(() => undefined);
        throw err;
      }
      return out;
    })().finally(() => this.#jobs.delete(key));
    this.#jobs.set(key, job);
    return job;
  }
}
