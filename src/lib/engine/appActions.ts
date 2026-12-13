/**
 * Two things the Dock and the Home menu both do, kept in one place so they cannot drift apart.
 */
import { desktop } from '../platform';
import { settings } from '../stores/settings.svelte';
import { presets } from '../stores/presets.svelte';
import { router } from '../stores/router.svelte';
import { session } from '../stores/session.svelte';
import { ui } from '../stores/ui.svelte';
import { coordinatesToSlots } from './layouts';
import { playback } from './playback.svelte';
import { sourceEndsEarly, sourceRange } from './playlist';

/** Reopens the last session and goes to the player. */
export async function continueLast(): Promise<void> {
  if (await session.resume()) router.go('session');
  else ui.toast('That session is no longer saved.', 'error');
}

/**
 * Saves the place, releases the media and closes the app for real. In a plain browser (`npm run dev:web`) a page
 * cannot close itself, so it only goes back to Home.
 */
export async function quitApp(): Promise<void> {
  playback.release();
  await session.close();
  router.go('home');
  if (desktop) await desktop.quitApp();
  else window.close();
}

/**
 * Saves the open session's layout (where every layer sits, its crop and its stacking) as a custom preset, shown in Presets and
 * offered when starting a new session. A session that already has a preset of its own updates that one instead of adding another.
 */
export async function saveLayoutAsPreset(): Promise<boolean> {
  const s = session.current;
  if (!s) return false;
  const existing = s.presetId ? presets.custom.find((p) => p.id === s.presetId) : undefined;
  const saved = await presets.save({
    id: existing?.id,
    name: existing?.name ?? `${s.name} layout`.slice(0, 48),
    layoutType: s.alignment.layoutType,
    slots: coordinatesToSlots(s.videos, s.alignment.coordinates),
    canvasAspect: s.canvasAspect === 'fill' ? undefined : s.canvasAspect,
    thumbnail: playback.thumbnail(320) ?? existing?.thumbnail
  });
  s.presetId = saved.id;
  await session.save();
  ui.toast(existing ? `Preset “${saved.name}” updated.` : `Layout saved as the preset “${saved.name}”.`, 'success', {
    label: 'Open presets',
    run: () => router.go('presets')
  });
  return true;
}

/** Floats the window above others, or puts it back (the picture-in-picture-like mode). Remembered for the next start. */
export async function setKeepOnTop(on: boolean): Promise<void> {
  if (!desktop) return;
  const result = await desktop.setAlwaysOnTop(on);
  ui.onTop = result.on;
  ui.onTopNote = on && !result.on ? (result.note ?? 'The system did not let the window stay on top.') : null;
  settings.patchPlayback({ keepOnTop: result.on });
}

/**
 * Whether the reaction runs well past everything the source layer can show, so another source is probably missing (the threshold is
 * Preferences → "Ask about another source"). Needs every length to be known. Shown quietly in the Sources panel.
 */
export function reactionOutlastsSources(): boolean {
  const s = session.current;
  const source = session.sourceVideo;
  const reaction = s?.videos.find((v) => v.role === 'reaction');
  const slack = settings.playback.sourcePromptMinutes * 60;
  if (!s || !source || !reaction || !(reaction.duration > 0) || slack <= 0) return false;
  const items = source.sources ?? [{ duration: source.duration }];
  if (items.some((it) => !(it.duration > 0))) return false;
  if (source.sources && source.waiting) return false; // a later episode is already there to play
  if (s.isLinked) {
    const span = source.sources ? sourceRange(session.spansOf(source)) : { start: -source.offsetMs / 1000, end: source.duration - source.offsetMs / 1000 };
    return sourceEndsEarly(span?.end ?? null, reaction.duration - reaction.offsetMs / 1000, slack);
  }
  return sourceEndsEarly(items.reduce((sum, it) => sum + it.duration, 0), reaction.duration, slack);
}
