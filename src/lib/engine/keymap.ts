/** Keyboard map, following VLC's desktop hotkeys wherever the player has the same action. */
export type Command =
  | { do: 'toggle' | 'stop' | 'next' | 'previous' | 'fullscreen' | 'mute' | 'theater' | 'link' | 'onTop' | 'panel' | 'escape' }
  | { do: 'jump'; seconds: number }
  | { do: 'frame' | 'volume' | 'rate'; dir: -1 | 0 | 1 }
  | { do: 'layer'; dir: -1 | 1; all: boolean };

export interface Press { key: string; ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean; metaKey?: boolean }

const PLAIN: Record<string, Command> = {
  ' ': { do: 'toggle' }, s: { do: 'stop' }, n: { do: 'next' }, p: { do: 'previous' },
  f: { do: 'fullscreen' }, m: { do: 'mute' }, t: { do: 'theater' }, l: { do: 'link' }, a: { do: 'onTop' },
  e: { do: 'frame', dir: 1 }, '.': { do: 'frame', dir: 1 }, ',': { do: 'frame', dir: -1 },
  ']': { do: 'rate', dir: 1 }, '+': { do: 'rate', dir: 1 }, '[': { do: 'rate', dir: -1 }, '-': { do: 'rate', dir: -1 }, '=': { do: 'rate', dir: 0 },
  Escape: { do: 'escape' }, MediaPlayPause: { do: 'toggle' }, MediaStop: { do: 'stop' },
  MediaTrackNext: { do: 'next' }, MediaTrackPrevious: { do: 'previous' }
};

export function commandFor(e: Press, step: number): Command | null {
  if (e.metaKey) return null;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const size = e.ctrlKey ? 60 : e.altKey ? 10 : e.shiftKey ? 3 : step;
    return { do: 'jump', seconds: key === 'ArrowLeft' ? -size : size };
  }
  if ((key === 'ArrowUp' || key === 'ArrowDown') && !e.altKey) return { do: 'volume', dir: key === 'ArrowUp' ? 1 : -1 };
  if (e.ctrlKey) return key === 'l' ? { do: 'panel' } : null;
  if (e.altKey) return null;
  if (key === 'PageUp' || key === 'PageDown') return { do: 'layer', dir: key === 'PageUp' ? 1 : -1, all: !!e.shiftKey };
  return PLAIN[key] ?? null;
}
