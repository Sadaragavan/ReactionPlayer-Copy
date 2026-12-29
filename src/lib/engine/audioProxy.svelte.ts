/**
 * Converted audio, as the player sees it: asks the main process to convert a track Chromium cannot decode, remembers the
 * result, and reports progress for the layer that is waiting on it.
 */
import { desktop } from '../platform';
import { ui } from '../stores/ui.svelte';
import type { ID } from '../types';

export interface ProxyStatus {
  /** 0–1. */
  fraction: number;
  error?: string;
}

class AudioProxy {
  /** Layers whose audio is being converted (or failed to be), by layer id. */
  status = $state<Record<ID, ProxyStatus>>({});
  readonly #urls = new Map<string, string>();
  readonly #jobs = new Map<string, Promise<string>>();
  readonly #waiting = new Map<ID, { key: string }>();
  readonly #progress = new Map<string, number>();

  constructor() {
    desktop?.proxy.onProgress((e) => {
      if (e.kind !== 'audio') return;
      const key = `${e.path}|${e.index}`;
      if (!this.#jobs.has(key)) return;
      this.#progress.set(key, e.fraction);
      for (const [id, wait] of this.#waiting) if (wait.key === key) this.status[id] = { fraction: e.fraction };
    });
  }

  async #prepare(path: string, index: number, key: string): Promise<string> {
    const known = this.#urls.get(key);
    if (known) return known;
    const running = this.#jobs.get(key);
    if (running) return running;
    const job = desktop!.proxy.prepareAudio(path, index).then(({ url }) => {
      this.#urls.set(key, url);
      return url;
    }).finally(() => {
      this.#jobs.delete(key);
      this.#progress.delete(key);
    });
    this.#jobs.set(key, job);
    return job;
  }

  /** Fill the cache without showing a badge for a layer that isn't using this audio yet. */
  async prefetch(path: string, index: number): Promise<void> {
    if (desktop) await this.#prepare(path, index, `${path}|${index}`).catch(() => undefined);
  }

  /** The URL of the converted audio of track `index`, converting it first if need be. Null when it could not be converted. */
  async ensure(layerId: ID, path: string, index: number, title: string): Promise<string | null> {
    if (!desktop) return null;
    const key = `${path}|${index}`;
    this.forget(layerId);
    const known = this.#urls.get(key);
    if (known) return known;
    const wait = { key };
    this.#waiting.set(layerId, wait);
    this.status[layerId] = { fraction: this.#progress.get(key) ?? 0 };
    try {
      const url = await this.#prepare(path, index, key);
      if (this.#waiting.get(layerId) === wait) this.forget(layerId);
      return url;
    } catch (err) {
      if (this.#waiting.get(layerId) === wait) {
        this.#waiting.delete(layerId);
        this.status[layerId] = { fraction: 0, error: err instanceof Error ? err.message : 'The audio conversion failed.' };
        ui.toast(`Couldn’t convert the audio of “${title}”, so it plays without sound.`, 'error');
      }
      return null;
    }
  }

  /** Forgets a layer's status (its audio changed, or it went away). */
  forget(layerId: ID): void {
    this.#waiting.delete(layerId);
    delete this.status[layerId];
  }
}

export const audioProxy = new AudioProxy();
