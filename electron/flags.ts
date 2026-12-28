/**
 * The Chromium switches the app starts with, decided here so tests can check them without Electron.
 *
 * Chromium ignores a feature name it does not know, so a renamed one fails silently. Before changing a name, check that
 * the installed Electron has it: `strings node_modules/electron/dist/electron | grep kAcceleratedVideoDecodeLinuxGL`
 * (the binary stores each feature with a leading `k`). That checks the Linux build only: a name missing there says
 * nothing about the Windows and macOS builds.
 */
export type Switch = [name: string, value?: string];

export function chromiumSwitches(platform: string, env: Record<string, string | undefined>): Switch[] {
  const switches: Switch[] = [];
  const features: string[] = [];

  if (platform === 'linux') {
    switches.push(['ozone-platform-hint', 'auto']);
    features.push('WaylandWindowDecorations');
    if (env['RP_SOFTWARE_DECODE']) {
      // Escape hatch when the graphics driver decodes video wrongly (a black picture with sound).
      switches.push(['disable-accelerated-video-decode']);
    } else {
      // Decoding H.264, VP8 and VP9 on the graphics chip through VA-API. This Electron build cannot decode HEVC (H.265) on
      // Linux at all, on the chip or in software, so no switch helps: the player converts such files to H.264 instead.
      features.push('AcceleratedVideoDecodeLinuxGL', 'VaapiIgnoreDriverChecks');
    }
  } else {
    // HEVC (H.265) is common in anime and movie rips; Windows and macOS decode it through the system's decoder, which
    // Chromium only uses with this feature.
    features.push('PlatformHEVCDecoderSupport');
  }
  // `enable-features` can only be set once, so every feature goes into one switch.
  if (features.length) switches.push(['enable-features', features.join(',')]);
  // Without this Chromium leaves `video.audioTracks` undefined, so a file with several audio tracks looks like it has one.
  switches.push(['enable-blink-features', 'AudioVideoTracks']);
  // Chromium prints internal errors to the terminal (a denied screen capture from the eyedropper, say), harmless noise for a
  // player. Added this late, the switch cannot silence the errors the main process prints itself: only `--log-level=3` on
  // the real command line does that. RP_DEBUG=1 leaves the switch out.
  if (!env['RP_DEBUG']) switches.push(['log-level', '3']);
  if (platform === 'win32') {
    // The eyedropper reads the screen through Windows Graphics Capture, which some systems refuse; the older capture path always works.
    switches.push(['disable-features', 'AllowWgcScreenCapturer,AllowWgcWindowCapturer,WebRtcAllowWgcDesktopCapturer']);
  }
  switches.push(['ignore-gpu-blocklist'], ['enable-gpu-rasterization']);
  // Raster zero-copy buys nothing next to GPU rasterization, and on Wayland it asks for graphics buffers some drivers refuse.
  if (platform !== 'linux') switches.push(['enable-zero-copy']);
  return switches;
}
