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
  Top-right controls sit flush with no gap (`gap: 0`) and morph each symbol directly into its Archivo label using
  Manim-generated vector morph data (`scripts/generate_morphs.py`, `src/lib/assets/topbarMorphs.json`, rendered in
  `<svg>` with `currentColor`). Each resting 48 px hover zone drives continuous morph progress `[0..1]`: inside slot
  `i`'s middle third, `p[i] = 1`; across its first and third thirds into the neighbor's middle third, both buttons
  cross-morph simultaneously (`p[i] + p[i + 1] = 1`, `0.5 / 0.5` at the seam), with a staggered wave sweeping
   left-to-right or right-to-left to match cursor movement. When the pointer rests, the nearest label opens fully and
   its neighbors return to icons. Button width interpolates from 48 px (15 px left/right of the 18 px icon) down to tight label
  width (`textW + 6 px`), while other buttons expand by `sum(p[k] * 14 / |i - k|) * (1 - p[i])` px so the
  row visibly spreads apart with additive `1/distance` falloff while remaining flush with zero deadzones. Row offset
  is clamped so the first button never shifts right of its resting bounds and the last never shifts left; a `16 px`
  lead-in zone activates the first button when approached from the left. Those buttons drop
  rectangular hover backgrounds in favor of a pointer-tracked radial gradient glow clipped to the top bar that spreads
  beyond the hovered button. Icon tooltips wait about 650 ms on hover (immediately on keyboard focus).
- New session → Layout shows only the three primary layouts by default, with presets tucked into a collapsible,
  horizontally scrollable strip. Preset tiles and library cards reveal their names on hover or keyboard focus.
- Preferences → New session configures defaults: video folder (desktop picker), layout, optional preset, canvas shape,
  and linked start.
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

**2026-12-28, player motion** (Electron on Wayland): the top-right controls sit flush with no gap (`gap: 0`) and each
control's symbol morphs directly into its Archivo text label using prerendered Manim vector data
(`scripts/generate_morphs.py`, `src/lib/assets/topbarMorphs.json`, rendered with `currentColor`), scrubbed continuously
across each 48 px resting hover zone. Inside slot `i`'s middle third `p[i] = 1`; across the seam both buttons cross-morph
so `p[i] + p[i + 1] = 1` (`0.5 / 0.5`), sweeping left-to-right or right-to-left to match cursor movement. Button width
interpolates from 48 px down to tight label width while others expand by additive `1/distance` falloff; row offset is
clamped so the first button never shifts right of its resting bounds and the last never shifts left, and a `16 px`
lead-in zone activates the first button approached from the left. Hover backgrounds are replaced by a pointer-tracked
radial glow clipped to the top bar. Locked/Unlocked updates in place (the symbol tracks the locked state). Hover
tooltips wait about 650 ms before showing the longer name and shortcut (keyboard focus still shows them at once), and
reduced motion snaps instead of easing. The top bar and transport share entrance and exit timings, and the transport
fades finish with the linked layout change. Verified via `pnpm run check` (clean), `pnpm test` (214 passed) and
`pnpm run build`; the dev run builds main/preload/renderer and starts Electron, though the renderer's Wayland GPU
process fatals with the known `'--ozone-platform=wayland' is not compatible with Vulkan` / `GPU process isn't usable`
errors that docs/PROGRESS.md already notes as believed harmless (fullscreen/graphics-chip verification still pending on real
hardware).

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
- H.264 copies can be larger than the HEVC original. New conversions start only on request unless background HEVC
  conversion is enabled. With it enabled, new and restored playlist files are queued one at a time.
- No HLS or DASH.
- Phone-sized browser windows: the Layers panel leaves the canvas about 94 px wide, the dock has no labels, and the
  transport drops frame steps, speed and volume.
- "Try the demo" in New session shows no loading state.
- In the alignment studio, onion skin and wipe act on the source layer even if it is not on top.
- The Hardware acceleration setting only affects GPU compositing hints. Chromium chooses the decoder; on Linux,
  `RP_SOFTWARE_DECODE=1` is the only way to turn graphics-chip decoding off.
- `npm audit` (2026-12-24) reports 9 advisories, 1 critical, all in the `electron-builder` packaging tools.
  `npm audit --omit=dev` reports none. Review them before a release.
