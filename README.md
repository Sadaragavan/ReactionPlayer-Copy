# Reaction Player

A frame-accurate desktop player for reaction videos on Arch Linux (Wayland first), Windows and macOS. The source and
your reaction sit as layers on a black canvas, and one shared clock keeps them in sync.

Electron, Svelte 5, Vite and Tailwind 4. No backend, no account, no paid tier.

## Run

Needs Node 20.19+ or 22.12+ (CI uses the version in `.nvmrc`).

```bash
npm install
npm run dev        # desktop app with hot reload
npm run dev:web    # the UI in a browser at http://localhost:5173
npm run check      # svelte-check and tsc: 0 errors, 0 warnings
npm test           # vitest
npm run build      # production bundle in out/
npm run preview    # run that bundle in Electron
```

With pnpm, run `pnpm import` once (it copies the versions from `package-lock.json`), then `pnpm install` and
`pnpm run dev`. CI uses npm, so after adding or updating a dependency, update `package-lock.json` too.

## Package and install

| Command | Output in `release/` |
| --- | --- |
| `npm run dist:linux` | `.pacman`, `.AppImage`, `.tar.gz` (x64) |
| `npm run dist:win` | NSIS `-setup.exe` and `-portable.exe` (x64) |
| `npm run dist:mac` | `.dmg` and `.zip` (x64, arm64) |

Build each on its own system. The `.pacman` package needs `bsdtar` (`libarchive` on Arch, `libarchive-tools` on
Debian and Ubuntu).

On Arch or Omarchy:

```bash
sudo pacman -U reaction-player-*-linux-*.pacman
```

On other distributions, `chmod +x` the AppImage and run it.

GitHub Actions builds all three systems on every push and keeps the installers as workflow artifacts. A `v*` tag
attaches them to a release. The Windows and macOS builds are unsigned: expect a SmartScreen warning on Windows, and
right-click → **Open** the first time on macOS.

## Features

- **Sessions.** Drop videos on Home, or add files or links. On the desktop, opening a video from the file manager
  starts a playable session. Sessions can be saved, renamed, duplicated, exported and imported.
- **Layers.** Up to four videos. Move, resize, crop, set opacity and fit, hide or lock each one, and stack them in
  any order. The canvas is 16:9, 9:16, 4:3, 1:1, 21:9 or fills the window.
- **Sync.** Linked, every video follows one master clock. The transport shows the active follower's sync offset and
  gives each layer its own volume and mute. System media controls pause and resume the shared clock. Unlinked, each
  video plays on its own so you can find the offset by eye. Videos of different lengths are fine.
- **Several sources.** Select or drop multiple episode files on a source slot in New session or in **Add sources**.
- **Audio and subtitles.** Right-click a layer to pick an audio track or subtitles: embedded (MKV, WebM, MP4), a
  file beside the video, or any `.srt`, `.vtt`, `.ass` or `.ssa`. PGS subtitles work; VobSub and DVB do not.
- **AC-3, E-AC-3, DTS and TrueHD audio.** Chromium cannot decode these, so the bundled ffmpeg converts that track to
  AAC and caches the copy. The next queued episode's selected or default audio is prepared in the background.
- **HEVC (H.265) video.** Electron cannot decode it on Linux, so the layer offers **Convert to H.264**. System ffmpeg
  tries VA-API on Linux, with bundled CPU conversion as the fallback. You can cancel while it runs. A completed copy
  goes in the cache folder (your file is not changed), and every layer playing that file uses it from then on.
  Copies unused for a month are deleted. **Convert HEVC in the background** also queues the episodes in a playlist.
- **Presets.** Save layouts, and line videos up frame by frame in the alignment studio (onion skin or wipe).
- **Window.** Theater mode, fullscreen, keep on top, and a remembered desktop window size.
- **Copy frame.** Right-click a layer to copy its current picture.
- **Colors.** Black and yellow, colors taken from your wallpaper, or your own (Settings → Appearance).

### Several sources

Sources play one after another in the source layer while the reaction keeps the clock. When one ends, the next is
shown on its first frame and waits for `N`, unless you gave it an automatic break in the playlist.

With the timelines linked, pressing `N` earlier, or picking a source that has not started from the list in the bottom
bar, cuts the current one at that point. The cut is saved with the session. Going back (`P` or the list) removes it.

## Keyboard

The keys follow VLC where the player has the same action.

| Key | Action |
| --- | --- |
| `Space` / `S` | Play or pause / stop and go to the start |
| `N` / `P` | Next (or start the waiting) source / previous source |
| `←` `→` | Jump 5 s (change it in Preferences) |
| `Shift`, `Alt` or `Ctrl` with `←` `→` | Jump 3 s, 10 s or 1 min |
| `Ctrl` `T` | Go to a time (seconds, `m:ss`, or `h:mm:ss`) |
| `E` or `.` / `,` | Next / previous frame |
| `↑` `↓` / `M` | Volume / mute |
| `J` / `K` | Decrease / increase the sync offset by 50 ms |
| `G` / `H` | Decrease / increase subtitle delay by 50 ms |
| `B` / `V` | Cycle audio / subtitle tracks |
| `[` `]` `=` | Slower, faster, normal speed (`-` and `+` also work) |
| `F` / `T` | Fullscreen / theater mode |
| `L` / `A` | Link or unlink / keep on top |
| `Ctrl` `L` | Sources and layers panel |
| `PgUp` `PgDn` | Move the selected layer forward or back (`Shift`: all the way) |
| `Esc` | Leave fullscreen or theater mode, deselect, or close the panel |
| `?` | Show the shortcuts |

Linked, the volume and mute keys change the master video. The transport sliders and the scroll wheel adjust individual
layers; the wheel acts on the layer under the pointer. `J`/`K` target the active non-master layer, falling back to the
source or first follower. `G`/`H` and `B`/`V` use the last layer you clicked or selected, falling back to the master.
Unlinked, playback and seek keys also act on the active clip. Double-click the canvas to toggle fullscreen.

In the alignment studio, `,` `.` step a video, `C` captures the frame, and the arrow keys move the wipe line (`Shift`
for bigger steps).

## Your files

Local videos are not copied. The app remembers their paths and streams them from disk, so a session reopens as you
left it. If a file has moved, the layer asks you to choose it again.

Sessions, presets, settings, thumbnails and the wallpaper are plain files here (**Preferences → Data folder**):

| System | Folder |
| --- | --- |
| Linux | `~/.config/Reaction Player` |
| Windows | `%APPDATA%\Reaction Player` |
| macOS | `~/Library/Application Support/Reaction Player` |

## Troubleshooting

- **A video plays its sound but shows no picture.** The layer says why. It is almost always HEVC (H.265): Electron has
  no HEVC decoder on Linux, and Windows needs "HEVC Video Extensions" from the Microsoft Store. Press **Convert to
  H.264** in the layer, or make a copy yourself: `ffmpeg -i in.mkv -c:v libx264 -crf 18 -c:a copy out.mkv`. H.264
  (also 10-bit), VP8, VP9 and AV1 play directly.
- **Every video is black but the sound plays, even H.264.** The graphics driver decodes wrongly. Start with
  `RP_SOFTWARE_DECODE=1` (Linux) to decode on the processor.
- **Playback stutters.** Check **Preferences → Video decoding**. On Linux, install a VA-API driver (AMD's comes with
  `mesa`; Intel needs `intel-media-driver`, NVIDIA `libva-nvidia-driver`) and check it with `vainfo`.
- **Keep on top does nothing on Wayland.** The compositor decides. In Hyprland, use `hyprctl dispatch pin`.
- **`ERROR:` lines in the terminal** (`ERROR:ui/ozone/...`, `ERROR:dbus/...`). Chromium's own noise, harmless when your
  videos play. Hide it with `--log-level=3` on the command line: `pnpm run dev -- --log-level=3`, or
  `reaction-player --log-level=3`.

## In a browser

`npm run dev:web` is for working on the UI. It stores data in the browser, and local videos must be chosen again after
a reload.

## For developers

| Path | Contents |
| --- | --- |
| `electron/` | Main process and preload: window, files, `local-media://`, tracks, subtitles, audio conversion |
| `src/lib/` | Pages, components, the playback engine and stores |
| `src/shared/` | Code used by both sides |
| `tests/` | Vitest suites |
| `scripts/make-demo-clips.sh` | Rebuilds the demo clips |

- [CLAUDE.md](CLAUDE.md): checklist and rules before changing code
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how it works
- [docs/PROGRESS.md](docs/PROGRESS.md): design rules, what was tested, known gaps
- [CHANGELOG.md](CHANGELOG.md): what changed

The bundled ffmpeg is a GPL build. It adds about 70 MB to each installer, and its license ships with it.
