# Architecture

How Reaction Player works. For what it does and how to run it, see the [README](../README.md).

## Overview

An Electron app with no backend. The main process (`electron/`) owns the window, the files and the `local-media://`
protocol. A Svelte 5 single-page renderer (`src/`) does the rest and reaches the system only through the typed
`window.electronAPI` bridge.

The central object is a **session**: up to four videos, their offsets and their places on a canvas. Stores own state,
the engine turns a session into synchronized playback, and components draw it.

```text
pages ──► components ──► stores ◄──► engine (clock, sync, capture, layouts)
                           │            │
                           ▼            ▼
                      persistence   <video> elements, one per session video

window.electronAPI (preload) ◄── IPC ──► electron/main.ts
```

## Ground rules

- State lives in singletons with `$state` fields (`session`, `settings`, `presets`, `router`, `ui`, `playback`).
  Components read them directly.
- Coordinates are fractions of the canvas (`0..1`), so a layout works at any window size.
- Stacking is explicit: every `LayerTransform` has a `zIndex`.
- Layer placement is shared by the player, the alignment studio and thumbnails (`utils/geometry.ts`,
  `engine/capture.ts`), so what you align is what you get.
- Hash routing works from `file://` with no server.
- Imported session files are untrusted. `engine/importConfig.ts` checks or clamps every field, issues new ids and
  locks the layout.

## Data model (`src/lib/types.ts`)

| Type | Holds |
| --- | --- |
| `Session` | Videos, alignment, canvas aspect, linked and theater flags, `masterId`, clock, thumbnail |
| `SessionVideo` | Role (`source`, `reaction`, `extra`), URL or `filePath`, duration, position, volume, speed, `offsetMs`, audio and subtitle choice, optional playlist |
| `Alignment` | Layout type, lock, a `LayerTransform` per video, and the base slots for reset |
| `LayerTransform` | `x y w h`, `zIndex`, `hidden`, `locked`, `crop`, `opacity`, `fit`, `aspect` |
| `Preset` | Layout by slot (source, reaction, two extras), so it fits any videos |
| `AppSettings`, `PlaybackPrefs` | Preferences |

`masterId` always names one of the videos. The master's offset is 0, and every other video plays at
`master + offsetMs / 1000`.

## Stage and layers (`components/player`)

`Stage` draws the canvas and one `Layer` per video, bottom to top. Layers only draw. The Stage owns the pointer: it
tests a press with `hitTest` from the highest `zIndex` down, skips hidden and locked layers, then selects, plays or
drags. `actions/layerGesture.ts` handles move, resize, snapping and aspect lock, and the studio reuses it.

A hidden layer is drawn at zero opacity rather than removed, so its video stays in sync. Reordering goes through
`session.reorderLayer` or `session.setStackOrder`, which renumber the stack from 0.

## Sync engine (`engine/`)

`Track` (`track.ts`) wraps one `<video>` and measures its frame rate with `requestVideoFrameCallback`, assuming 30 fps
until it knows.

`PlaybackEngine` (`playback.svelte.ts`) is the shared clock:

- **Linked.** The master's playhead is the clock, which is negative when another video starts first. `planCorrection`
  (`timeline.ts`) leaves drift under the tolerance (20 ms by default) alone, changes speed by up to 8% for moderate
  drift, and seeks beyond 0.35 s.
- **Unequal lengths.** The timeline covers all footage. A video outside its own waits on its first or last frame. A
  virtual clock runs while the master has no footage, and the master's sound can pass to a video that has some
  (`audioFollowsFootage`).
- **Unlinked.** Each element plays alone. Linking turns the playheads into offsets (`offsetsFromLocals`), and changing
  the master rebases them (`rebaseOffsets`), so nothing jumps.
- **Frame stepping.** Paused seeks land mid-frame (`frameCentre`) to avoid rounding errors.

Playheads are written back to the session about once a second.

## Source playlists

The source layer can hold several episodes (`SessionVideo.sources`, `sourceIndex`, `firstOffsetMs`).
`engine/playlist.ts` places them on the timeline: the first at `firstOffsetMs`, each later one after the previous ends
plus its `gapMs`. `gapMs: null` means it waits until started.

The layer mirrors the current episode's fields (`mirrorCurrentItem`), so the sync engine still sees one video. The
reaction is the clock; a playlist cannot be the master. Linked, the clock chooses the episode. Unlinked, the `ended`
event advances.

| Action | Effect |
| --- | --- |
| Start a waiting episode | The current time becomes its break (`session.startSource`) |
| Play a later one early (linked) | Cuts the current one (`endsAt`), marks those between `skipped`, saves the old break (`cutGapMs`) |
| Go back | `undoCuts` removes cuts and skips from that episode on and restores saved breaks |
| Open any source | `playback.openSource` keeps the play or pause state |
| Link while playing | `anchorItem` shifts the chain around the current episode |

A pause or another switch cancels a play that is still waiting for its video to load.

## Controls

`Session.svelte` docks `TopBar`, `Transport` and `LayersPanel` to the window edges; `metrics.ts` holds their sizes.
`Transport` has a shared lane and, for linked multi-video sessions, a row with per-layer audio and the follower's sync
offset. Unlinked, each video has a named lane. The controls fade after the pointer is still
(`hud.svelte.ts`). In theater mode they overlay the video and the cursor hides too.

`engine/keymap.ts` turns a key press into a command, and `Session.svelte` carries it out. Keys are ignored while
typing or while a menu or dialog is open. Unlinked, commands act on `session.activeVideo`, the last layer clicked or
selected.

System media actions go to the playback engine so an external pause stops the shared clock. The go-to-time field uses
the same time origin as the visible transport.

The player is quiet: `ui.quiet` makes `ui.toast` drop messages (errors still reach the console). State shows in the
related control: the Save icon, the lit Next button, the Sources panel, the pin button and the converting badge.

## Audio and subtitles

- `electron/tracks.ts` reads track lists from MKV, WebM and MP4, and extracts embedded text subtitles, since Chromium
  does not expose them.
- `electron/main.ts` enables Chromium's `AudioVideoTracks` so `video.audioTracks` exists. It lists only decodable
  tracks, so indexes count playable tracks.
- AC-3, E-AC-3, DTS and TrueHD are converted to AAC by `electron/proxy.ts` (cached in `cache/audio`). The next queued
  episode's chosen or default track is prepared ahead of playback.
  `engine/sidecar.ts` plays the result in a hidden audio element that follows the video and corrects drift over 0.12 s.
- HEVC cannot be decoded by this Electron build on Linux (no decoder in VA-API, none in ffmpeg). `Proxies.video`
  re-encodes the picture to H.264 (every audio track copied) into `cache/video` at low priority. On Linux it tries VA-API
  through system ffmpeg and falls back to the bundled CPU encoder. `engine/videoProxy.svelte.ts` looks up earlier copies,
  then starts, retries or cancels a conversion on request. Background conversion queues playlist items by their own
  media IDs. Progress (`rp:proxy-progress` with `kind: 'video'`) and jobs
  are keyed by the original path. `Layer` plays the completed copy in place of the original. Quitting stops all jobs;
  startup prunes leftover `.part` files.
- `electron/pgs.ts` decodes PGS subtitles to images. `tracks.ts` first undoes Matroska block compression.
- `src/shared/subtitles.ts` parses `.srt`, `.vtt` and `.ass`. `SubtitleOverlay` draws the cues.
- ffmpeg is unpacked from the asar archive so it can run.

## Storage

`stores/persistence.ts` has one API and two backends.

- **Desktop:** IPC to `electron/storage.ts`, which writes `settings.json`, `presets.json`, `sessions/<id>.json`,
  `thumbnails/` and `wallpapers/` under `userData`. Writes are atomic, queued per file and finished before quit. An
  unreadable file is renamed `*.corrupt-<time>`, never deleted.
- **Browser:** LocalStorage and IndexedDB.

Everything read back passes through `engine/migrate.ts`.

A desktop video is stored as an absolute path and served as `local-media://media/<path>` with `Range` support
(`electron/media.ts`, `range.ts`), for video and picture types only. On open, missing files show **Choose file**. A
browser keeps blob URLs and file handles. Demo clips use `demo:` URLs, which survive rebuilds.

## Desktop shell (`electron/`)

- One window with `contextIsolation`, `sandbox` and no Node integration. It never navigates away, external links open
  in the system browser, and permission requests are denied.
- Startup arguments and subsequent file-open requests are delivered through the preload bridge. A single video can
  open in a full-canvas session. The desktop restores the window's last normal size from `window.json`.
- IPC handlers check the sender (`trusted`) and validate arguments.
- CORS headers on media and image responses are relaxed so canvases can read remote pictures and video.
- The Chromium switches are chosen in `electron/flags.ts` and tested. Linux uses native Wayland where available and
  VA-API decoding of H.264, VP8 and VP9 (`AcceleratedVideoDecodeLinuxGL`); `RP_SOFTWARE_DECODE=1` turns that off. Chromium ignores a feature
  name it does not know, so check a renamed one against the installed Electron.
- A video Chromium cannot decode (HEVC) still plays its sound: no error, `videoWidth` 0. `lacksPicture`
  (`engine/track.ts`) catches it, and the layer shows the failure message with a button for an H.264 copy.
- Keep on top reports what the system actually did, since a Wayland compositor may ignore it.
- `preload.ts` is built as CommonJS because a sandboxed preload cannot be an ES module.

## Colors

Colors are CSS custom properties, with classic values in `src/app.css`. `utils/palette.ts` picks accents from a
picture in OKLCH, keeping them readable on black, and `engine/theme.ts` applies them. `themeSource` chooses classic,
wallpaper or custom colors.

## Home

`pages/Home.svelte` layers the wallpaper, a shade, `TitleMenu` and `EmberTrail`, and accepts dropped videos.
`utils/embers.ts` is a plain canvas particle engine that stops when idle, hidden or under `prefers-reduced-motion`.
Its design rules are in [PROGRESS](PROGRESS.md).

## Presets and alignment studio (`components/presets`)

`coordinatesToSlots` and `slotsToCoordinates` convert between a session layout and a preset. In the studio you pick a
frame from each video, then align them in normal, onion-skin or wipe view. Views never change what is saved. Each
video keeps its last eight captures.

## Build

`electron.vite.config.ts` builds main, preload and renderer into `out/`. `vite.config.ts` is the browser build.
`electron-builder.yml` packages into `release/`.

Tailwind's automatic class detection is off (`source(none)`) so docs and old builds cannot add stale classes. Markup
outside `src/` needs its own `@source` line.

## Extending

| To add | Do this |
| --- | --- |
| A page | Add a `RouteName` (`types.ts`), parse it in `router.svelte.ts`, render it in `App.svelte` inside `PageShell` |
| A setting | Add the field and its default (`DEFAULT_SETTINGS`), then a `SettingRow`. No migration needed |
| A shortcut | `engine/keymap.ts`, then handle it in `Session.svelte` and list it in `SHORTCUTS` |
| A system call | `ElectronAPI` (`src/shared/api.ts`), `preload.ts`, a `handle()` in `main.ts`, and a browser fallback |
