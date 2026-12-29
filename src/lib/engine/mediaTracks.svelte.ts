/**
 * What is stored in each video file: its audio tracks (and whether Chromium can decode them), its subtitle tracks, subtitle
 * files beside it, and its video codec. Read once per file by the main process (`electron/tracks.ts`); empty in a browser.
 */
import type { AudioTrackInfo, MediaTrackInfo } from '../../shared/api';
import { desktop } from '../platform';
import type { ID } from '../types';

export interface TrackProbe extends MediaTrackInfo {
  sidecars: { path: string; name: string }[];
}

class MediaTracks {
  /** By media id. `undefined` until the file has been read. */
  probes = $state<Record<ID, TrackProbe>>({});
  readonly #requests = new Map<ID, { path: string; pending: Promise<TrackProbe | undefined> }>();

  /** Reads the track list of a local video once. Resolves when it is stored in `probes`. */
  async prefetch(mediaId: ID, path: string | undefined): Promise<TrackProbe | undefined> {
    if (!desktop || !path) return undefined;
    const existing = this.#requests.get(mediaId);
    if (existing?.path === path) return existing.pending;

    delete this.probes[mediaId];
    const pending = desktop.subtitles.probe(path).then((info) => {
      if (this.#requests.get(mediaId)?.pending === pending) this.probes[mediaId] = info;
      return info;
    }).catch(() => {
      if (this.#requests.get(mediaId)?.pending === pending) this.#requests.delete(mediaId);
      return undefined;
    });
    this.#requests.set(mediaId, { path, pending });
    return pending;
  }
}

/** The saved choice, or the container's default track if nothing has been chosen. */
export function preferredAudioTrack(tracks: AudioTrackInfo[], selected: number | undefined): AudioTrackInfo | undefined {
  return tracks.find((t) => t.index === selected) ?? tracks.find((t) => t.isDefault) ?? tracks[0];
}

export const isHevcCodec = (codec: string | undefined): boolean => !!codec && /HEVC|hvc1|hev1/i.test(codec);

export const mediaTracks = new MediaTracks();

/** A readable name for a container's video codec id. */
export function videoCodecName(codec: string | undefined): string {
  if (!codec) return '';
  if (isHevcCodec(codec)) return 'HEVC (H.265)';
  if (/AVC|avc1/i.test(codec)) return 'H.264';
  if (/AV1|av01/i.test(codec)) return 'AV1';
  if (/VP9|vp09/i.test(codec)) return 'VP9';
  if (/VP8/i.test(codec)) return 'VP8';
  return codec;
}
