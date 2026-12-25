/**
 * The Chromium switches the app starts with, decided here so tests can check them without Electron.
 *
 * Chromium ignores a feature name it does not know, so a renamed one fails silently. Before changing a name, check that
 * the installed Electron has it: `strings node_modules/electron/dist/electron | grep kAcceleratedVideoDecodeLinuxGL`
 * (the binary stores each feature with a leading `k`).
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
      // Decoding on the graphics chip through VA-API. It is also the only way Chromium decodes HEVC (H.265) on Linux:
      // without it an HEVC file plays its sound and shows no picture.
      features.push('AcceleratedVideoDecodeLinuxGL', 'VaapiIgnoreDriverChecks');
    }
  }
  // `enable-features` can only be set once, so every feature goes into one switch.
  if (features.length) switches.push(['enable-features', features.join(',')]);
  // Without this Chromium leaves `video.audioTracks` undefined, so a file with several audio tracks looks like it has one.
  switches.push(['enable-blink-features', 'AudioVideoTracks']);
  // Chromium prints its internal errors to the terminal (a denied screen capture from the eyedropper, say). They are harmless
  // noise for a player; set RP_DEBUG=1 to see them again.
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
