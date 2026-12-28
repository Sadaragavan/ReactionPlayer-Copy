# Changelog

Notable changes. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

Will ship as 0.2.0.

### Added

- **Desktop app** (Electron) for Arch Linux and Wayland first, then Windows and macOS. Packages: `.pacman`,
  `.AppImage`, `.tar.gz`, NSIS and portable `.exe`, `.dmg`, `.zip`. GitHub Actions builds them and attaches `v*` tags
  to releases.
- Local videos are remembered by path and streamed with seeking, so sessions reopen after a restart. App data is
  plain files, written atomically.
- Hardware decoding (VA-API) and native Wayland on Linux. Preferences shows whether decoding uses the graphics chip
  and whether HEVC (H.265) will show a picture. `RP_SOFTWARE_DECODE=1` decodes on the processor instead.
- **HEVC (H.265) videos** can be converted to an H.264 copy from their layer. On Linux this tries VA-API with system
  ffmpeg and falls back to the bundled CPU encoder. Conversions can be canceled; completed copies are cached and reused after a restart.
- **Layer ordering** in the Layers panel, the **Arrange** menu and the keyboard. Each layer can be hidden or locked.
  Two presets put the reaction over the source.
- **Several sources** for one reaction, with a timed or manual break between them, a source list, Previous and Next.
  Going back undoes an early cut.
- **Audio tracks:** choose among a file's tracks. AC-3, E-AC-3, DTS and TrueHD are converted so they can be heard.
- **Subtitles:** embedded text tracks, PGS, and `.srt`, `.vtt`, `.ass` or `.ssa` files, with a delay control.
- **Colors** from the wallpaper (asks first) or your own, with a color picker, an eyedropper and a black-base option.
- **Keep on top** (pin button, `A`, Preferences).
- A new **Home** title screen with keyboard navigation, a glowing trail (off with reduced motion) and touch layouts.
- Unlinked, playback keys act on the selected clip.

### Changed

- **Keys follow VLC.** Previous source is `P`, speed is `[` `]` `=`, and Shift, Alt and Ctrl with arrows jump
  further. Arrows no longer step frames when paused (use `E` and `,`). The panel moved to `Ctrl+L` and layer order to
  `PgUp` and `PgDn`.
- The top-right controls sit further in from the right edge with wider gaps, and each control's hover zone is split
  into thirds: the right third leads into the next button's name, so moving between them has no dead spots and the
  reveal crossfades into the adjacent name. Names fade and lift in beside the active icon on hover or keyboard focus,
  the row opens on both sides around its centre to make room, and the morph/lift transition is prerendered for the
  compositor. Icon tooltips wait longer on hover before appearing; keyboard focus still shows them at once. The top
  bar and transport appear and hide together, and the transport's lane fades finish with its layout change.
- Nothing pops up over the video. Status shows in the control it belongs to.
- Fullscreen hides the controls (optional).
- Every video is audible by default. **Mute the other videos** restores the old behavior.
- Controls that appeared in several places now appear in one, Settings are grouped, and the wording is shorter.
- Quit saves and closes the app.
- Chromium's internal errors are hidden unless `RP_DEBUG=1` is set.

### Removed

- Free and Pro tiers, plan badges, Stripe, cloud sync, the Profile and Subscription tabs, and the single-file build.
  Every feature is available to everyone.

### Fixed

- A video Chromium cannot decode (HEVC, say) showed black with its sound playing and no message. The layer now says
  why and offers to convert it.
- **Try again** rebuilds an unplayable H.264 copy, and startup removes unfinished conversion files. Preferences checks
  both HEVC Main (8-bit) and Main 10 (10-bit) decoder support.
- On Linux the switches meant to turn on VA-API decoding used feature names Chromium 156 no longer has, so they did
  nothing. They now use the current names. They help H.264, VP8 and VP9; HEVC cannot be decoded on Linux at all in this
  Electron build.
- Converting AC-3 audio never showed progress.
- Desktop settings were not saved, and closing during startup could empty `settings.json`.
- Linking or unlinking could restart the second source.
- Files with several audio tracks showed only one.
- A delayed start could override a later pause or source switch.
- A refused screen capture made the eyedropper fail silently.

## [0.1.0] - 2026-11-07

First version in this repository.

### Added

- Player: a black canvas with a reaction layer and a source layer that can each be moved and resized, with the source
  always painted on top. Layouts, crop, opacity, aspect lock, theater mode and fullscreen.
- Sync engine: one master clock, drift correction on every frame, a hard seek only for large drift, a per-video offset
  with a stepper, frame stepping, and timelines for videos of unequal length.
- Pages: Home, New session, Session, Load session, Presets with the frame-sampling alignment studio, and Settings
  (Appearance, Preferences, Profile, Subscription).
- Free and Pro tiers: 2 or 4 videos, up to 1080p or 4K, 3 or unlimited custom presets, cloud sync, and the last eight
  captures per video in the studio.
- A Stripe Payment Link seam (`billing.ts`) and a cloud sync adapter (`cloud.ts`), each with a working local fallback.
- A single-file build (`npm run build:single`), the README, `docs/ARCHITECTURE.md` and `docs/PROGRESS.md`.

### Known gaps

- See "Known gaps" in `docs/PROGRESS.md`.
