/**
 * H.264 copies of videos Chromium cannot decode (HEVC), as the player sees them: it reuses a copy made earlier, asks the
 * main process to make one when the user says so, and reports progress to the layers waiting for it. Copies are keyed by
 * the path of the file they replace, so every layer playing that file switches over together.
 */
import { desktop } from '../platform';
import type { ProxyStatus } from './audioProxy.svelte';

interface VideoProxyStatus extends ProxyStatus {
  canceling?: boolean;
}

/** The reason, without Electron's “Error invoking remote method …” wrapper. */
const reason = (err: unknown): string =>
  (err instanceof Error ? err.message : '').replace(/^Error invoking remote method '[^']*': (?:Error: )?/, '') || 'The conversion failed.';

class VideoProxy {
  /** URLs of the copies, by the path of the original. */
  urls = $state<Record<string, string>>({});
  /** Conversions that are running or have failed, by the path of the original. */
  status = $state<Record<string, VideoProxyStatus>>({});
  /** Paths already looked up in the cache, so a layer can wait for the answer before it offers a conversion. */
  checked = $state<Record<string, boolean>>({});
  readonly #lookingUp = new Set<string>();
  #background = Promise.resolve();
  readonly #queued = new Set<string>();
  #revision = 0;

  constructor() {
    desktop?.proxy.onProgress((e) => {
      if (e.kind !== 'video') return;
      const status = this.status[e.path];
      if (status && !status.error && !status.canceling) status.fraction = e.fraction;
    });
  }

  /** Converts queued episodes one at a time so a batch does not saturate the decoder. */
  enqueue(path: string): void {
    if (this.urls[path] || this.status[path] || this.#queued.has(path)) return;
    this.#queued.add(path);
    this.#background = this.#background.then(async () => {
      this.#queued.delete(path);
      if (!this.urls[path] && !this.status[path]) await this.convert(path);
    });
  }

  /** Switches to a copy made earlier, if there is one. */
  async lookup(path: string): Promise<void> {
    if (!desktop || this.checked[path] || this.#lookingUp.has(path)) return;
    this.#lookingUp.add(path);
    try {
      const found = await desktop.proxy.cachedVideo(path);
      if (found) this.urls[path] = found.url;
    } catch {
      /* the file is gone, so there is nothing to reuse */
    } finally {
      this.checked[path] = true;
      this.#lookingUp.delete(path);
    }
  }

  /** Makes the copy (minutes for an episode) and switches to it. */
  async convert(path: string): Promise<void> {
    if (!desktop || (this.status[path] && !this.status[path].error)) return;
    const rebuild = !!(this.urls[path] || this.status[path]?.error);
    this.status[path] = { fraction: 0 };
    try {
      const copy = await desktop.proxy.prepareVideo(path, rebuild);
      // The file keeps its cache name on rebuild. Give the new bytes a distinct URL so the video reloads them.
      if (copy) this.urls[path] = rebuild ? `${copy.url}?revision=${++this.#revision}` : copy.url;
      delete this.status[path];
    } catch (err) {
      this.status[path] = { fraction: 0, error: reason(err) };
    }
  }

  async cancel(path: string): Promise<void> {
    const status = this.status[path];
    if (!desktop || !status || status.error || status.canceling) return;
    status.canceling = true;
    try {
      await desktop.proxy.cancelVideo(path);
    } catch {
      // Keep showing the running conversion if the cancel request could not be sent.
      status.canceling = false;
    }
  }
}

export const videoProxy = new VideoProxy();
