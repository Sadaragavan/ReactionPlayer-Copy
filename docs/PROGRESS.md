# Project status

Read this first. The [README](../README.md) covers usage and [ARCHITECTURE](ARCHITECTURE.md) covers the code.

All planned features are built: the player and sync engine, source playlists, layer ordering, presets and the
alignment studio, settings, the Electron app and packaging. Version 0.2.0 is not tagged yet.

## Design rules (decided)

- True `#000`, hairline borders, fairly square corners. **No blur anywhere.** Shadows only on floating surfaces
  (menus, dialogs, toasts).
- Yellow `#FFD400` marks only live or selected things: the source layer, the playhead, the linked state, one primary
  button.
- The source layer has a yellow outline. Reaction layers are white or gray, dashed when selected.
- Archivo only. Page titles use `.title-wide`, numbers use `.num`. Sentence case: no all caps, eyebrows or
  "·"-joined strings.
- HUD buttons use `IconButton`. Its label is the tooltip and `aria-label`; `text` adds a visible word on wide windows.
  Top-right controls sit well in from the right edge with wider gaps, and each control's hover zone is split into
  thirds: the right third leads into the next button's name, so a sweep never crosses dead space and crossfades into
  the adjacent name. Their names fade and lift in beside the active icon on hover or keyboard focus, opening the row
  on both sides around a fixed centre, with room to the right; the morph/lift transition is prerendered for the
  compositor. Icon tooltips wait about 650 ms on hover (immediately on keyboard focus).
- Nothing pops up over the video.
- Pages beside the dock use `<PageShell>`. Home and the player do not.

### Exception: Home's title screen

Home looks like a game title screen. The exception stays inside `components/home/`, `actions/streak.ts` and
`utils/embers.ts`. No other page gets Cinzel, glow or the trail without a decision recorded here.

- Cinzel capitals with wide tracking for the menu words. The wordmark and small print stay Archivo.
- Glow instead of shadow: menu text, a bloom behind **Continue**, a hover line and a trail of embers. Colors are the
  `--ember*` and `--paper*` variables: warm amber, not the app's yellow.
- Still no blur, including on the wallpaper. Without a wallpaper the background is black with a faint warm light.
- `prefers-reduced-motion` turns the embers off. The canvas stops off-screen and in hidden tabs. Touch gets a small
  spray, not a trail.
- Targets are at least 44 px on touch (38 px on short landscape screens). The layout stacks on portrait screens up to
  900 px wide, keeps only the version in the corner below 720 px, and scrolls below 420 px of height.

## What has been tested

**2026-12-28, player motion** (Electron on Wayland): the top-right controls sit 42 px from the right edge with
8.75 px gaps. Each control's hover zone is split into thirds and each button owns the gap to its right (checked point
by point across the row — no dead zones between controls). The right third leads into the next button's name, so a
slow pointer sweep crossfades one name into the next without flip-flopping. Each button fades and lifts its own name
in beside its icon on hover and keyboard focus around the row's fixed centre, so controls on the left move left and
controls on the right move right by half the reveal width; the expanded row still fits at 640 and 960 px wide. The
morph/lift transition is prerendered for the compositor. Locked/Unlocked updates in place. Hover tooltips wait 650 ms
before showing the longer name and shortcut (keyboard focus still shows them at once), and reduced motion removes
travel and the HUD's visibility delay. The top bar and transport share entrance and exit timings, and the transport
fades finish with the linked layout change.

**2026-12-28, HEVC conversion benchmark** (CachyOS, AMD Radeon 610M): system ffmpeg with VA-API (`CQP`, QP 23) encoded
a 23m 34s, 1440×1080 HEVC Main 10 episode in 2m 48s (8.40× realtime), making a 278 MiB copy from a 222 MiB original.
Bundled `libx264` (`veryfast`, CRF 20) took 4m 04s (5.79× realtime) and made a 341 MiB copy. Both copied both audio tracks.
In Electron on Wayland, verified cancellation, forced CPU fallback, linked playback, corrupt-cache retry,
and startup cleanup and cache reuse after a restart.

**2026-12-27, HEVC conversion and hover labels** (Linux, Electron under Xvfb, one core, driven with Playwright): an HEVC
source shows the message and a **Convert to H.264** button; converting (also while playing) swaps in a picture in sync
with the reaction, and the copy is reused after a restart. At rest the top-right buttons are 40 px icons; one reveals
its name on hover or keyboard focus, and a pointer sweep across them never flip-flops. Throughput: about 0.9x
realtime for 1080p on that one core. Confirmed in the Electron files: no HEVC decoder in `libffmpeg.so`, no H.265
VA-API delegate.

**2026-12-24, HEVC with no picture** (Linux, Electron under Xvfb): an HEVC source played its sound with a black layer
and no message. H.264 (8 and 10-bit), VP9 and AV1 sources show no message.

**2026-12-24, player controls** (Linux, Electron under Xvfb, driven with Playwright):

- `npm run check` clean, 186 tests passed, `npm run build`.
- Demo playback, and a session surviving a restart.
- Switching among three sources, linked, unlinked and in theater mode, including the source list.
- MP4 and MKV files of 23 to 90 minutes, one with AC-3 audio (loading and switching, not sound).
- No controls off-screen at 1000, 800 and 640 px wide.

**2026-11-19, desktop conversion** (Xvfb and Playwright): `Range` requests, refusal of non-media files, canvas reads,
clipboard, fullscreen, layer order and locking, restart and missing-file handling, and the Linux packages.

## Not tested

- Real hardware on Arch and Wayland: VA-API decoding (whether the corrected flags speed up H.264 and VP9, and whether
  any driver then shows black video), clipboard, keep on top, and whether the compositor takes
  `Alt` or `Ctrl` with arrows.
- Whether converted AC-3 audio is audible and in sync.
- Windows and macOS builds on real machines.
- Drag and drop from a file manager, screen readers, Firefox and Safari.

## Known gaps

- On Wayland with an AMD chip (CachyOS), Chromium prints `'--ozone-platform=wayland' is not compatible with Vulkan` and
  `Cannot create bo with format=(Y_UV, 420, 8unorm, ExtSamplerOn)`. They appeared before and after the decoding-flag
  changes and the reaction plays, so they are believed harmless. The cause is unconfirmed.
- H.264 copies can be larger than the HEVC original. New conversions start only on request.
- No HLS or DASH.
- `src/assets/fonts/` has no license file for Archivo.
- Phone-sized browser windows: the Layers panel leaves the canvas about 94 px wide, the dock has no labels, and the
  transport drops frame steps, speed and volume.
- "Try the demo" in New session shows no loading state.
- In the alignment studio, onion skin and wipe act on the source layer even if it is not on top.
- The Hardware acceleration setting only affects GPU compositing hints. Chromium chooses the decoder; on Linux,
  `RP_SOFTWARE_DECODE=1` is the only way to turn graphics-chip decoding off.
- `npm audit` (2026-12-24) reports 9 advisories, 1 critical, all in the `electron-builder` packaging tools.
  `npm audit --omit=dev` reports none. Review them before a release.
