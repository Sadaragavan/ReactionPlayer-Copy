/**
 * Electron main process.
 *
 * Responsibilities, in the order they happen:
 *   1. Chromium switches for hardware-accelerated playback (must run before `ready`).
 *   2. The privileged `local-media://` scheme (must be registered before `ready`).
 *   3. One window: black, dark-themed, sandboxed, no Node in the page.
 *   4. IPC for files, dialogs, clipboard, fullscreen and the data folder.
 *   5. CORS-free remote video, so frames can be copied without tainting the canvas.
 */
import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, Menu, nativeImage, nativeTheme, protocol, screen, session, shell } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { readFile, readdir, stat } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { PickedPath, SaveOutcome, StoredWallpaper } from '../src/shared/api';
import { MEDIA_SCHEME, VIDEO_EXTENSIONS, isVideoPath, toMediaUrl } from '../src/shared/mediaUrl';
import { SUBTITLE_EXTENSIONS, isSubtitlePath } from '../src/shared/subtitles';
import { chromiumSwitches } from './flags';
import { handleMediaRequest } from './media';
import { Storage, writeFileAtomic } from './storage';
import { Proxies } from './proxy';
import { extractSubtitles, probeTracks } from './tracks';

/* ── 1. Chromium switches ─────────────────────────────────────────────────── */

/** Smooth dual-1080p60 needs the GPU to decode and to present the frames. The switches are chosen in `flags.ts`. */
function configureChromium(): void {
  for (const [name, value] of chromiumSwitches(process.platform, process.env)) app.commandLine.appendSwitch(name, value);
}
configureChromium();

/* ── 2. local-media:// ────────────────────────────────────────────────────── */

protocol.registerSchemesAsPrivileged([
  {
    scheme: MEDIA_SCHEME,
    privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true, bypassCSP: true }
  }
]);

/* ── state ────────────────────────────────────────────────────────────────── */

nativeTheme.themeSource = 'dark';

const DEV_URL = process.env['ELECTRON_RENDERER_URL'];
const RENDERER_FILE = join(import.meta.dirname, '../renderer/index.html');
const APP_URL_PREFIXES = [pathToFileURL(RENDERER_FILE).href, ...(DEV_URL ? [DEV_URL] : [])];
const isAppUrl = (url: string) => APP_URL_PREFIXES.some((p) => url.startsWith(p));

let win: BrowserWindow | null = null;
let storage!: Storage;
let proxies!: Proxies;
let windowSize: { width: number; height: number } | null = null;
let openFiles = Promise.resolve<PickedPath[]>([]);

function queueOpenFiles(args: string[], cwd: string): void {
  const paths = args.flatMap((arg) => {
    if (!arg || arg.startsWith('-') || arg.includes('\0')) return [];
    try {
      const path = /^file:/i.test(arg) ? fileURLToPath(arg) : resolve(cwd, arg);
      return isVideoPath(path) ? [path] : [];
    } catch {
      return [];
    }
  });
  if (!paths.length) return;
  openFiles = openFiles.then(async (pending) => {
    const files = await Promise.all([...new Set(paths)].map(async (path): Promise<PickedPath | null> => {
      try {
        const info = await stat(path);
        return info.isFile() ? { path, name: basename(path), size: info.size } : null;
      } catch {
        return null;
      }
    }));
    return [...pending, ...files.filter((file) => file !== null)];
  });
  win?.webContents.send('rp:open-videos');
}

/** Electron may put Chromium switches before the app path in development. */
function videoArguments(args: string[]): string[] {
  const first = args.slice(1);
  if (app.isPackaged) return first;
  const appArg = first.findIndex((arg) => !arg.startsWith('-'));
  return appArg < 0 ? [] : first.slice(appArg + 1);
}

/* ── 3. window ────────────────────────────────────────────────────────────── */

function createWindow(): void {
  const minWidth = 960;
  const minHeight = 600;
  const { workAreaSize } = screen.getPrimaryDisplay();
  win = new BrowserWindow({
    width: Math.max(minWidth, Math.min(windowSize?.width ?? 1440, workAreaSize.width)),
    height: Math.max(minHeight, Math.min(windowSize?.height ?? 900, workAreaSize.height)),
    minWidth,
    minHeight,
    title: 'Reaction Player',
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    show: false,
    // Packaged builds take their icon from the installer / .desktop file; in development use the source icon.
    ...(app.isPackaged ? {} : { icon: join(import.meta.dirname, '../../build/icon.png') }),
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      // The sync loop must keep its rhythm while the window is covered or unfocused.
      backgroundThrottling: false,
      // The player starts and syncs several media elements itself; the browser's autoplay rules would silence the extra audio.
      autoplayPolicy: 'no-user-gesture-required'
    }
  });

  const w = win;
  w.once('ready-to-show', () => w.show());
  w.on('close', () => {
    const { width, height } = w.getNormalBounds();
    windowSize = { width, height };
    void storage.writeWindowSize(windowSize).catch((error) => console.error('Could not save window size:', error));
  });
  w.on('closed', () => {
    win = null;
  });
  const sendFullscreen = (on: boolean) => w.webContents.send('rp:fullscreen', on);
  w.on('enter-full-screen', () => sendFullscreen(true));
  w.on('leave-full-screen', () => sendFullscreen(false));

  // The page never navigates away, and nothing it opens becomes a window of ours.
  w.webContents.on('will-navigate', (e, url) => {
    if (isAppUrl(url)) return;
    e.preventDefault();
    openExternal(url);
  });
  w.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: 'deny' };
  });

  if (DEV_URL) void w.loadURL(DEV_URL);
  else void w.loadFile(RENDERER_FILE);
}

function openExternal(url: string): void {
  if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
}

/* ── 4. IPC ───────────────────────────────────────────────────────────────── */

/** Only our own window, showing our own page, may call in. */
function trusted(e: IpcMainInvokeEvent): boolean {
  return !!win && e.sender === win.webContents && isAppUrl(e.senderFrame?.url ?? '');
}

function handle<A extends unknown[], R>(channel: string, fn: (e: IpcMainInvokeEvent, ...args: A) => R | Promise<R>): void {
  ipcMain.handle(channel, (e, ...args) => {
    if (!trusted(e)) throw new Error(`Blocked ${channel}: untrusted sender.`);
    return fn(e, ...(args as A));
  });
}

const str = (v: unknown, max = 4096): string => {
  if (typeof v !== 'string' || v.length > max) throw new Error('Invalid argument.');
  return v;
};

const proxyVideoPath = (value: unknown): string => {
  const path = str(value);
  if (!isAbsolute(path) || path.includes('\0') || !isVideoPath(path)) throw new Error('Invalid video request.');
  return path;
};

/** Subtitle files are often Windows-1252 rather than UTF-8: try UTF-8, then fall back. */
function decodeText(buf: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

async function readSubtitleFile(path: string): Promise<string | null> {
  if (!isSubtitlePath(path)) return null;
  try {
    if ((await stat(path)).size > 10_000_000) return null;
    return decodeText(await readFile(path));
  } catch {
    return null;
  }
}

/** Subtitle files beside a video: `episode.srt`, `episode.en.srt`… (same name up to the first dot after the video's name). */
async function findSidecars(videoPath: string): Promise<{ path: string; name: string }[]> {
  const stem = basename(videoPath, extname(videoPath)).toLowerCase();
  try {
    return (await readdir(dirname(videoPath)))
      .filter((n) => isSubtitlePath(n) && n.toLowerCase().startsWith(stem) && /^[.\-_ ]|^\.[a-z]/i.test(n.slice(stem.length) || '.'))
      .slice(0, 20)
      .map((n) => ({ path: join(dirname(videoPath), n), name: n }));
  } catch {
    return [];
  }
}

function registerIpc(): void {
  handle('rp:open-videos:take', () => {
    const pending = openFiles;
    openFiles = Promise.resolve([]);
    return pending;
  });

  handle('rp:quit', () => {
    app.quit();
  });

  handle('rp:fullscreen:set', (_e, on: boolean) => {
    win?.setFullScreen(!!on);
    return !!on;
  });
  handle('rp:fullscreen:get', () => win?.isFullScreen() ?? false);

  handle('rp:ontop:set', (_e, on: boolean) => {
    if (!win) return { on: false };
    // 'floating' keeps a video window above ordinary windows without covering system menus; on macOS it also follows the user across spaces and over fullscreen apps.
    win.setAlwaysOnTop(!!on, 'floating');
    if (process.platform === 'darwin') win.setVisibleOnAllWorkspaces(!!on, { visibleOnFullScreen: !!on, skipTransformProcessType: true });
    const actual = win.isAlwaysOnTop();
    const wayland = process.platform === 'linux' && (process.env['XDG_SESSION_TYPE'] === 'wayland' || !!process.env['WAYLAND_DISPLAY']);
    return !!on && !actual && wayland
      ? { on: false, note: 'Wayland leaves this to the compositor. Pin the window there instead (in Hyprland: hyprctl dispatch pin).' }
      : { on: actual };
  });
  handle('rp:ontop:get', () => win?.isAlwaysOnTop() ?? false);

  handle('rp:pick-videos', async (_e, multiple: boolean, defaultPath?: string): Promise<PickedPath[]> => {
    if (!win) return [];
    const safeDefault = typeof defaultPath === 'string' && defaultPath.length <= 4096 ? defaultPath : undefined;
    const res = await dialog.showOpenDialog(win, {
      title: 'Choose a video',
      defaultPath: safeDefault,
      properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
      filters: [{ name: 'Video', extensions: [...VIDEO_EXTENSIONS] }]
    });
    if (res.canceled) return [];
    const out: PickedPath[] = [];
    for (const path of res.filePaths) {
      try {
        out.push({ path, name: basename(path), size: (await stat(path)).size });
      } catch {
        /* vanished between the dialog and now */
      }
    }
    return out;
  });

  handle('rp:pick-folder', async (_e, defaultPath?: string): Promise<string | null> => {
    if (!win) return null;
    const safeDefault = typeof defaultPath === 'string' && defaultPath.length <= 4096 ? defaultPath : undefined;
    const res = await dialog.showOpenDialog(win, {
      title: 'Choose default video folder',
      defaultPath: safeDefault,
      properties: ['openDirectory']
    });
    return res.canceled ? null : (res.filePaths[0] ?? null);
  });

  handle('rp:stat', async (_e, path: string) => {
    try {
      const info = await stat(str(path));
      return info.isFile() ? { size: info.size, mtimeMs: info.mtimeMs } : null;
    } catch {
      return null;
    }
  });

  handle('rp:save-json', async (_e, defaultName: string, text: string): Promise<SaveOutcome> => {
    if (!win) return 'failed';
    try {
      const res = await dialog.showSaveDialog(win, {
        title: 'Export session',
        defaultPath: basename(str(defaultName, 200)),
        filters: [{ name: 'Reaction Player session', extensions: ['json'] }]
      });
      if (res.canceled || !res.filePath) return 'declined';
      await writeFileAtomic(res.filePath, str(text, 50_000_000));
      return 'saved';
    } catch {
      return 'failed';
    }
  });

  handle('rp:open-json', async () => {
    if (!win) return null;
    const res = await dialog.showOpenDialog(win, {
      title: 'Load a session file',
      properties: ['openFile'],
      filters: [{ name: 'Reaction Player session', extensions: ['json'] }]
    });
    const path = res.filePaths[0];
    if (res.canceled || !path) return null;
    if ((await stat(path)).size > 20_000_000) throw new Error('That file is too large to be a session.');
    return { name: basename(path), text: await readFile(path, 'utf8') };
  });

  handle('rp:copy-image', async (_e, dataUrl: string) => {
    if (!/^data:image\/(png|jpeg);base64,/.test(str(dataUrl, 200_000_000))) throw new Error('Not an image.');
    const image = nativeImage.createFromDataURL(dataUrl);
    if (image.isEmpty()) throw new Error('The image could not be read.');
    // Electron 45's clipboard is the W3C one: write a ClipboardItem. The native image has re-encoded the picture as a clean PNG.
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(image.toPNG())], { type: 'image/png' }) })]);
  });

  /* ── tracks and subtitles ── */

  handle('rp:sub:probe', async (_e, path: string) => {
    if (!isVideoPath(str(path))) return { audio: [], subtitles: [], sidecars: [] };
    return { ...(await probeTracks(path)), sidecars: await findSidecars(path) };
  });
  handle('rp:sub:extract', async (_e, path: string, track: number) => (isVideoPath(str(path)) && Number.isInteger(track) ? extractSubtitles(path, track) : []));
  handle('rp:sub:read', (_e, path: string) => readSubtitleFile(str(path)));
  handle('rp:sub:pick', async () => {
    if (!win) return null;
    const res = await dialog.showOpenDialog(win, { title: 'Choose a subtitle file', properties: ['openFile'], filters: [{ name: 'Subtitles', extensions: [...SUBTITLE_EXTENSIONS] }] });
    const path = res.filePaths[0];
    if (res.canceled || !path) return null;
    const text = await readSubtitleFile(path);
    return text === null ? null : { path, name: basename(path), text };
  });

  handle('rp:proxy:audio', async (e, path: string, index: number) => {
    if (!isVideoPath(str(path)) || !Number.isInteger(index) || index < 0 || index > 64) throw new Error('Invalid audio request.');
    const file = await proxies.audio(path, index, (fraction) => {
      if (!e.sender.isDestroyed()) e.sender.send('rp:proxy-progress', { kind: 'audio', path, index, fraction });
    });
    return { url: toMediaUrl(file) };
  });

  handle('rp:proxy:video', async (e, value: unknown, rebuild: unknown = false) => {
    const path = proxyVideoPath(value);
    if (typeof rebuild !== 'boolean') throw new Error('Invalid video request.');
    try {
      const file = await proxies.video(path, (fraction) => {
        if (!e.sender.isDestroyed()) e.sender.send('rp:proxy-progress', { kind: 'video', path, index: 0, fraction });
      }, rebuild);
      return { url: toMediaUrl(file) };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return null;
      throw err;
    }
  });

  handle('rp:proxy:cancel-video', (_e, path: unknown) => proxies.cancelVideo(proxyVideoPath(path)));

  handle('rp:proxy:video-cached', async (_e, path: unknown) => {
    const file = await proxies.cachedVideo(proxyVideoPath(path));
    return file ? { url: toMediaUrl(file) } : null;
  });

  handle('rp:gpu', async () => {
    const status = app.getGPUFeatureStatus() as unknown as Record<string, string>;
    let renderer = '';
    try {
      const info = (await app.getGPUInfo('basic')) as { gpuDevice?: { active?: boolean; deviceString?: string; vendorString?: string }[] };
      const gpu = info.gpuDevice?.find((g) => g.active) ?? info.gpuDevice?.[0];
      renderer = [gpu?.vendorString, gpu?.deviceString].filter(Boolean).join(' ');
    } catch {
      /* unknown */
    }
    return { videoDecode: status.video_decode ?? 'unknown', rasterization: status.rasterization ?? 'unknown', renderer };
  });

  handle('rp:reveal-data', async () => {
    await shell.openPath(storage.root);
  });

  handle('rp:storage:path', () => storage.root);
  handle('rp:storage:read-settings', () => storage.readSettings());
  handle('rp:storage:write-settings', (_e, data: Record<string, unknown>) => storage.writeSettings(data));
  handle('rp:storage:list-sessions', () => storage.listSessions());
  handle('rp:storage:read-session', (_e, id: string) => storage.readSession(str(id, 100)));
  handle('rp:storage:write-session', (_e, id: string, s: unknown) => storage.writeSession(str(id, 100), s));
  handle('rp:storage:delete-session', (_e, id: string) => storage.deleteSession(str(id, 100)));
  handle('rp:storage:read-presets', () => storage.readPresets());
  handle('rp:storage:write-presets', (_e, list: unknown[]) => storage.writePresets(Array.isArray(list) ? list : []));
  handle('rp:storage:read-wallpaper', () => storage.readWallpaper());
  handle('rp:storage:write-wallpaper', (_e, w: StoredWallpaper) => storage.writeWallpaper(w));
  handle('rp:storage:delete-wallpaper', () => storage.deleteWallpaper());
  handle('rp:storage:clear', () => storage.clearAll());
}

/* ── 5. remote video without CORS errors ──────────────────────────────────── */

/**
 * A `<video crossorigin="anonymous">` only keeps the canvas clean when the host
 * answers with permissive CORS headers, and many hosts do not. Rewriting them on
 * media responses lets “Copy frame” and the Alignment Studio read remote pixels.
 */
function relaxMediaCors(): void {
  session.defaultSession.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    const headers = details.responseHeaders ?? {};
    const type = Object.entries(headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1]?.[0] ?? '';
    // Images too: the wallpaper's colors are read from its pixels, which a canvas allows only for a picture its host permits.
    if (details.resourceType !== 'media' && details.resourceType !== 'image' && !type.toLowerCase().startsWith('video/')) return callback({});
    const next = { ...headers };
    for (const key of Object.keys(next)) {
      if (/^(access-control-allow-origin|access-control-allow-credentials|cross-origin-resource-policy)$/i.test(key)) delete next[key];
    }
    next['Access-Control-Allow-Origin'] = ['*'];
    next['Cross-Origin-Resource-Policy'] = ['cross-origin'];
    callback({ responseHeaders: next });
  });
}

/* ── lifecycle ────────────────────────────────────────────────────────────── */

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('will-quit', () => proxies?.dispose());
  queueOpenFiles(videoArguments(process.argv), process.cwd());
  app.on('open-file', (event, path) => {
    event.preventDefault();
    queueOpenFiles([path], process.cwd());
  });

  app.on('second-instance', (_event, args, cwd) => {
    queueOpenFiles(videoArguments(args), cwd);
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  void app.whenReady().then(async () => {
    storage = new Storage(app.getPath('userData'));
    windowSize = await storage.readWindowSize();
    const cache = join(app.getPath('userData'), 'cache');
    proxies = new Proxies(join(cache, 'audio'), join(cache, 'video'));
    await proxies.prune();
    protocol.handle(MEDIA_SCHEME, (request) => handleMediaRequest(request));
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    relaxMediaCors();
    registerIpc();

    // Windows and Linux have no use for a menu bar; macOS needs one for Quit, Copy and Paste.
    Menu.setApplicationMenu(
      process.platform === 'darwin'
        ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }])
        : null
    );

    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => app.quit());

  // Let queued writes (the session's last playhead, the settings) land before the process ends.
  let flushed = false;
  app.on('before-quit', (e) => {
    if (flushed || !storage) return;
    e.preventDefault();
    flushed = true;
    win?.close();
    void storage.idle().finally(() => app.quit());
  });
}
