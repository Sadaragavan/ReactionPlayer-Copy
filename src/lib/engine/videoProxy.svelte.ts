/**
 * H.264 copies of videos Chromium cannot decode (HEVC), as the player sees them: it reuses a copy made earlier, asks the
 * main process to make one when the user says so, and reports progress to the layers waiting for it. Copies are keyed by
 * the path of the file they replace, so every layer playing that file switches over together.
 */
import { desktop } from '../platform';
import type { ProxyStatus } from './audioProxy.svelte';

/** The reason, without Electron's “Error invoking remote method …” wrapper. */
const reason = (err: unknown): string =>
  (err instanceof Error ? err.message : '').replace(/^Error invoking remote method '[^']*': (?:Error: )?/, '') || 'The conversion failed.';

class VideoProxy {
  /** URLs of the copies, by the path of the original. */
  urls = $state<Record<string, string>>({});
  /** Conversions that are running or have failed, by the path of the original. */
  status = $state<Record<string, ProxyStatus>>({});
  /** Paths already looked up in the cache, so a layer can wait for the answer before it offers a conversion. */
  checked = $state<Record<string, boolean>>({});

  constructor() {
    desktop?.proxy.onProgress((e) => {
      if (e.kind === 'video' && this.status[e.path] && !this.status[e.path].error) this.status[e.path] = { fraction: e.fraction };
    });
  }

  /** Switches to a copy made earlier, if there is one. */
  async lookup(path: string): Promise<void> {
    if (!desktop || this.checked[path]) return;
    try {
      const found = await desktop.proxy.cachedVideo(path);
      if (found) this.urls[path] = found.url;
    } catch {
      /* the file is gone, so there is nothing to reuse */
    }
    this.checked[path] = true;
  }

  /** Makes the copy (minutes for an episode) and switches to it. */
  async convert(path: string): Promise<void> {
    if (!desktop || (this.status[path] && !this.status[path].error)) return;
    this.status[path] = { fraction: 0 };
    try {
      this.urls[path] = (await desktop.proxy.prepareVideo(path)).url;
      delete this.status[path];
    } catch (err) {
      this.status[path] = { fraction: 0, error: reason(err) };
    }
  }
}

export const videoProxy = new VideoProxy();
