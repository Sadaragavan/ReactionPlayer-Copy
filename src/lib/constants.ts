/** App-wide constants: limits, defaults, lookup tables. */
import type { AppSettings, AspectLock, CanvasAspect } from './types';

export const APP_NAME = 'Reaction Player';

/* ── Limits ───────────────────────────────────────────────── */

/** A session plays two to four videos at once. */
export const MAX_VIDEOS = 4;

/* ── Defaults ─────────────────────────────────────────────── */

export const DEFAULT_SETTINGS: AppSettings = {
  wallpaper: null,
  wallpaperClear: true,
  defaultLayout: 'split',
  defaultFolder: null,
  defaultCanvasAspect: '16:9',
  defaultPresetId: null,
  themeSource: 'classic',
  customAccent: '#7aa2ff',
  customAccent2: null,
  themeKeepBlack: true,
  askThemeOnWallpaper: true,
  themeSwatches: null,
  playback: {
    // Measured on 24 fps clips: 20 ms keeps the follower on the same frame as the master far more often than 40 ms,
    // and a nudge of under 1 % in speed is inaudible; below 20 ms it only corrects more often without getting closer.
    syncToleranceMs: 20,
    masterAudio: 'source',
    audioFollowsFootage: true,
    hardwareAcceleration: 'auto',
    seekStepSec: 5,
    autoLink: true,
    hudAutoHideMs: 2500,
    keepHudWhilePaused: false,
    loop: false,
    muteOthers: false,
    fullscreenTheater: true,
    keepOnTop: false,
    sourcePromptMinutes: 15,
    preConvertHevc: false
  }
};

/* ── Playback ─────────────────────────────────────────────── */

export const PLAYBACK_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2] as const;

/** Steps (ms) offered in the sync-offset stepper. */
export const OFFSET_STEPS = [-100, -10, -1, 1, 10, 100] as const;
export const SYNC_NUDGE_MS = 50;
export const SUBTITLE_NUDGE_MS = 50;
export const VOLUME_STEP = 0.05;

/** Frame rate assumed until the sync engine has measured a real one. */
export const FALLBACK_FPS = 30;

/** A follower further than this (seconds) from where it should be is hard-seeked. */
export const HARD_SEEK_THRESHOLD_S = 0.35;

/** Unlinked: once two running videos have moved this far (ms) from the offset they started with, the lane flags it. */
export const DRIFT_WARN_MS = 120;

/* ── Layers ───────────────────────────────────────────────── */

/** Smallest a layer may be, as a fraction of the canvas edge. */
export const MIN_LAYER_SIZE = 0.08;

/** Edge/centre snapping distance, as a fraction of the canvas edge. */
export const SNAP_DISTANCE = 0.008;

export const ASPECT_OPTIONS: { value: AspectLock; label: string }[] = [
  { value: 'auto', label: 'Match video' },
  { value: 'free', label: 'Free' },
  { value: '16:9', label: '16:9' },
  { value: '4:3', label: '4:3' },
  { value: '1:1', label: '1:1' },
  { value: '9:16', label: '9:16' },
  { value: '21:9', label: '21:9' }
];

export const ASPECT_RATIOS: Record<Exclude<AspectLock, 'auto' | 'free'>, number> = {
  '16:9': 16 / 9,
  '4:3': 4 / 3,
  '1:1': 1,
  '9:16': 9 / 16,
  '21:9': 21 / 9
};

/** Canvas shapes. `ratio: null` means “follow the window”. */
export const CANVAS_ASPECTS: { value: CanvasAspect; label: string; ratio: number | null }[] = [
  { value: '16:9', label: '16:9 landscape', ratio: 16 / 9 },
  { value: '9:16', label: '9:16 vertical', ratio: 9 / 16 },
  { value: '4:3', label: '4:3', ratio: 4 / 3 },
  { value: '1:1', label: '1:1 square', ratio: 1 },
  { value: '21:9', label: '21:9 ultrawide', ratio: 21 / 9 },
  { value: 'fill', label: 'Fill the window', ratio: null }
];

/* ── Files ────────────────────────────────────────────────── */

export const VIDEO_ACCEPT = 'video/*,.mkv,.mov,.mp4,.m4v,.webm,.ogv';
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';
export const MAX_WALLPAPER_BYTES = 12 * 1024 * 1024;

/* ── Storage ──────────────────────────────────────────────── */

export const LS_SETTINGS = 'reaction-player:settings';
export const LS_LAST_SESSION = 'reaction-player:last-session';
export const DB_NAME = 'reaction-player';
export const DB_VERSION = 1;

/* ── Keyboard help ────────────────────────────────────────── */

export const SHORTCUTS: { keys: string[]; label: string }[] = [
  // `{step}` is replaced with the Preferences → Arrow-key seek value.
  { keys: ['Space'], label: 'Play or pause' },
  { keys: ['S'], label: 'Stop: pause and go to the start' },
  { keys: ['N'], label: 'Next source, or start the waiting one' },
  { keys: ['P'], label: 'Previous source' },
  { keys: ['←', '→'], label: 'Jump {step} s' },
  { keys: ['Shift', '←', '→'], label: 'Jump 3 s' },
  { keys: ['Alt', '←', '→'], label: 'Jump 10 s' },
  { keys: ['Ctrl', '←', '→'], label: 'Jump 1 min' },
  { keys: ['Ctrl', 'T'], label: 'Go to a time' },
  { keys: ['E'], label: 'Next frame (also .)' },
  { keys: [','], label: 'Previous frame' },
  { keys: ['↑', '↓'], label: 'Volume' },
  { keys: ['M'], label: 'Mute' },
  { keys: ['J', 'K'], label: 'Decrease or increase sync offset' },
  { keys: ['G', 'H'], label: 'Decrease or increase subtitle delay' },
  { keys: ['B'], label: 'Cycle audio tracks' },
  { keys: ['V'], label: 'Cycle subtitle tracks' },
  { keys: [']'], label: 'Faster (also +)' },
  { keys: ['['], label: 'Slower (also -)' },
  { keys: ['='], label: 'Normal speed' },
  { keys: ['F'], label: 'Fullscreen' },
  { keys: ['T'], label: 'Theater mode' },
  { keys: ['L'], label: 'Link or unlink the timelines' },
  { keys: ['A'], label: 'Keep the window on top' },
  { keys: ['Ctrl', 'L'], label: 'Sources and layers panel' },
  { keys: ['PgUp', 'PgDn'], label: 'Move the selected layer forward or back (Shift: all the way)' },
  { keys: ['Esc'], label: 'Close a menu or panel, leave theater mode' },
  { keys: ['?'], label: 'Show these shortcuts' }
];
