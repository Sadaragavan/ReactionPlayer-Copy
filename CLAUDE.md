# Reaction Player: rules for changes

Electron desktop app (Svelte 5, Vite 8, Tailwind 4) that plays reaction and source videos in sync as layers.
`electron/` is the main process and preload, `src/` the renderer, `src/shared/` is used by both.

Read [docs/PROGRESS.md](docs/PROGRESS.md) first, then [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the area you
are changing.

## Before you commit

1. `npm run check`: 0 errors, 0 warnings.
2. `npm test` and `npm run build` pass.
3. Look at any UI change in the running app (`npm run dev`).
4. Add user-visible changes to `[Unreleased]` in `CHANGELOG.md`.
5. Update `docs/PROGRESS.md` if a rule, behavior or known gap changed.

Change `version` in `package.json` only when cutting a release, and move the `[Unreleased]` notes under it.

## Rules that are easy to break

**UI**

- Black `#000`, hairline borders, no blur, shadows only on floating surfaces, Archivo, sentence case. Home's title
  screen is the one exception, and nothing else borrows from it. Full rules are in `docs/PROGRESS.md`.
- Bundled fonts keep their license file beside them in `src/assets/fonts/`.
- Use the theme variables in `src/app.css`. A hard-coded yellow or amber breaks wallpaper colors.
- Nothing pops up over the video. `ui.toast` is silent in the player, so show state in the control it belongs to.
- Keys are defined in `src/lib/engine/keymap.ts` and listed in `SHORTCUTS` (`src/lib/constants.ts`). Keep the two,
  the button tooltips and the README in step. Follow VLC where the player has the same action.
- Keep `@import 'tailwindcss' source(none);` and both `@source` lines in `src/app.css`.

**Data**

- Everything read from storage goes through `engine/migrate.ts`, so old saves keep working.
- Every layer and layout slot needs a `zIndex`. Hit-testing runs from the top and skips hidden and locked layers.
- Change a source playlist only through the `session` store. The layer mirrors the current episode's fields, and each
  episode's media is registered under its own id (`session.mediaIdOf`).

**Media**

- Chromium ignores a feature name it does not know. Before editing `electron/flags.ts`, check the name in the installed
  Electron: `strings node_modules/electron/dist/electron | grep kAcceleratedVideoDecodeLinuxGL` (names carry a `k`).
- Electron's Linux build has no HEVC decoder (none in VA-API, none in ffmpeg), so no switch can play it. The layer
  converts it to H.264 instead (`Proxies.video`, `engine/videoProxy.svelte.ts`). Do not tell users a flag fixes it.
- Desktop stores a local video's absolute path (`SessionVideo.filePath`). A browser keeps only the name.
- Chromium cannot decode some audio tracks. Never assume `video.audioTracks` lists all of them; use
  `playback.refreshAudio`.
- Keep `AudioVideoTracks` enabled in `electron/main.ts`.
- Subtitles are read by `electron/tracks.ts`, not by Chromium.
- `local-media://` serves only video and picture files. Canvas reads need `crossorigin="anonymous"`.

**System access**

- Go through `window.electronAPI` and give it a browser fallback.
- IPC handlers check the sender and validate arguments. Send plain data, never `$state` proxies.

No plans or tiers. The only limit is four videos (`MAX_VIDEOS`).

## Git

Work on `main` in small commits whose messages say why. Never force-push. CI repeats the checks and builds installers.
