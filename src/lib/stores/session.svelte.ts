/**
 * sessionStore — the single source of truth for what is open, what is saved
 * and how the layers are laid out.
 *
 *   current   the session being played (deep reactive)
 *   saved     plain snapshots of every stored session, newest first
 *
 * Mutations go through the methods below; each one schedules a debounced save.
 * Playhead positions arrive from the playback engine via `recordTimes`.
 */
import { LS_LAST_SESSION, MAX_VIDEOS } from '../constants';
import { usesDemoClips, warmDemoClips } from '../engine/demo';
import { parseConfig } from '../engine/importConfig';
import { buildLayout, slotsToCoordinates } from '../engine/layouts';
import { type FsFileHandle, type PickedFile, aliasMedia, fileFor, forget, mediaItems, registerFile, restoreSessionMedia } from '../engine/media';
import { anchorItem, gapForStart, mirrorCurrentItem, sourceSpans, type Span, undoCuts } from '../engine/playlist';
import { migrateSession } from '../engine/migrate';
import { type NewSessionInput, buildSession, cloneSession, exportConfig } from '../engine/sessionFactory';
import { offsetsFromLocals, rebaseOffsets } from '../engine/timeline';
import { type ZOp, reorder, canReorder, zFromTopFirst } from '../engine/zorder';
import { isHevcCodec, mediaTracks } from '../engine/mediaTracks.svelte';
import { videoProxy } from '../engine/videoProxy.svelte';
import { desktop } from '../platform';
import type { ID, LayerTransform, LayoutType, Preset, Session, SessionVideo, SourceItem, SubtitleSetting } from '../types';
import { uid } from '../utils/format';
import { saveJSON, slugify, type SaveOutcome } from '../utils/file';
import { idbDelete, idbGet, idbGetAll, idbPut, lsGet, lsRemove, lsSet } from './persistence';
import { settings } from './settings.svelte';
import { ui } from './ui.svelte';

const byRecent = (a: Session, b: Session) => b.lastModified - a.lastModified;
const clone = <T>(v: T): T => structuredClone($state.snapshot(v)) as T;

class SessionStore {
  current = $state<Session | null>(null);
  saved = $state<Session[]>([]);
  lastId = $state<ID | null>(null);
  /** The layer the user last touched (transient). */
  selectedId = $state<ID | null>(null);
  /**
   * The clip the keyboard acts on while the timelines are unlinked: the last layer that was clicked or selected.
   * Linked, the shortcuts act on the whole frame and this is ignored.
   */
  activeId = $state<ID | null>(null);
  /** Local-file videos in the open session that still need a file. */
  missing = $state<ID[]>([]);
  ready = $state(false);

  #timer: ReturnType<typeof setTimeout> | null = null;

  /* ── derived ── */

  get canContinue(): boolean {
    return !!this.lastId && this.saved.some((s) => s.id === this.lastId);
  }
  get lastSession(): Session | null {
    return this.saved.find((s) => s.id === this.lastId) ?? null;
  }
  get master(): SessionVideo | null {
    const s = this.current;
    return s ? (s.videos.find((v) => v.id === s.masterId) ?? s.videos[0] ?? null) : null;
  }
  get isLocked(): boolean {
    return this.current?.alignment.locked ?? false;
  }
  video(id: ID): SessionVideo | undefined {
    return this.current?.videos.find((v) => v.id === id);
  }

  async init(): Promise<void> {
    // Read here, not when the store is created: on desktop the settings file is loaded first (see initPersistence).
    this.lastId = lsGet<ID | null>(LS_LAST_SESSION, null);
    this.saved = (await idbGetAll<Session>('sessions')).map(migrateSession).sort(byRecent);
    this.ready = true;
  }

  /* ── lifecycle ── */

  /** Builds, registers and opens a new session. Videos beyond the fourth are dropped. */
  create(input: NewSessionInput): Session {
    const videos = input.videos.slice(0, MAX_VIDEOS);
    const { session, files } = buildSession({ ...input, videos });
    for (const f of files) registerFile(f.id, f.picked);
    this.current = session;
    this.selectedId = null;
    this.activeId = null;
    this.missing = [];
    this.#remember(session.id);
    void this.save();
    void this.#preConvert(mediaItems(session));
    return session;
  }

  /** If background HEVC pre-conversion is on, start converting HEVC files as they join the session. Skips files that already have a copy or a conversion in progress. */
  async #preConvert(items: Pick<SessionVideo, 'id' | 'filePath'>[]): Promise<void> {
    if (!settings.playback.preConvertHevc || !desktop) return;
    for (const { id, filePath } of items) {
      if (!filePath || videoProxy.urls[filePath] || videoProxy.status[filePath]) continue;
      const probe = await mediaTracks.prefetch(id, filePath);
      if (isHevcCodec(probe?.videoCodec)) videoProxy.enqueue(filePath);
    }
  }

  /** Opens a saved session. Viewports always start locked so nothing moves by accident. */
  async open(id: ID): Promise<boolean> {
    const found = this.saved.find((s) => s.id === id) ?? (await idbGet<Session>('sessions', id));
    if (!found) return false;
    const s = migrateSession(clone(found));
    s.alignment.locked = true;
    s.isTheaterMode = false;
    if (usesDemoClips(s)) await warmDemoClips();
    this.current = s;
    this.selectedId = null;
    this.activeId = null;
    this.#remember(id);
    this.missing = await restoreSessionMedia(s);
    void this.#preConvert(mediaItems(s));
    return true;
  }

  resume(): Promise<boolean> {
    return this.lastId ? this.open(this.lastId) : Promise.resolve(false);
  }

  /** Writes the session to disk. Resolves false when it could not be written. */
  async save(): Promise<boolean> {
    const s = this.current;
    if (!s) return false;
    this.#clearTimer();
    s.updatedAt = Date.now();
    const snap = clone(s);
    this.saved = [snap, ...this.saved.filter((x) => x.id !== snap.id)].sort(byRecent);
    const stored = await idbPut('sessions', snap);
    return stored !== undefined;
  }

  /** Persists on the next quiet moment. `reset: false` keeps an already-pending timer (used while playing). */
  schedule(delay = 600, reset = true): void {
    if (!this.current) return;
    if (this.#timer && !reset) return;
    this.#clearTimer();
    this.#timer = setTimeout(() => void this.save(), delay);
  }

  touch(): void {
    if (this.current) this.current.lastModified = Date.now();
    this.schedule();
  }

  async close(): Promise<void> {
    await this.save();
    this.current = null;
    this.selectedId = null;
    this.activeId = null;
    this.missing = [];
  }

  /* ── library actions ── */

  async duplicate(id: ID): Promise<Session | null> {
    const src = this.current?.id === id ? clone(this.current) : this.saved.find((s) => s.id === id);
    if (!src) return null;
    const { session, idMap } = cloneSession(clone(src));
    for (const [oldId, newId] of Object.entries(idMap)) {
      const file = fileFor(oldId);
      const path = mediaItems(src).find((m) => m.id === oldId)?.filePath;
      if (file || path) registerFile(newId, { file, path, name: file?.name ?? '', size: file?.size ?? 0 });
      else {
        const handle = await idbGet<FsFileHandle>('handles', oldId);
        if (handle) await idbPut('handles', handle, newId);
      }
    }
    this.saved = [session, ...this.saved].sort(byRecent);
    await idbPut('sessions', clone(session));
    return session;
  }

  async remove(id: ID): Promise<void> {
    const target = this.saved.find((s) => s.id === id) ?? (this.current?.id === id ? this.current : undefined);
    this.saved = this.saved.filter((s) => s.id !== id);
    await idbDelete('sessions', id);
    if (target) forget(mediaItems(target).map((v) => v.id));
    if (this.current?.id === id) {
      this.#clearTimer();
      this.current = null;
    }
    if (this.lastId === id) this.#remember(this.saved[0]?.id ?? null);
  }

  async rename(id: ID, name: string): Promise<void> {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (this.current?.id === id) {
      this.current.name = trimmed;
      await this.save();
      return;
    }
    const s = this.saved.find((x) => x.id === id);
    if (!s) return;
    s.name = trimmed;
    s.updatedAt = Date.now();
    await idbPut('sessions', clone(s));
  }

  /** Offers the session's layout and sync as a `.json` file. Null when there is no such session. */
  async exportJSON(id: ID): Promise<SaveOutcome | null> {
    const s = this.current?.id === id ? clone(this.current) : this.saved.find((x) => x.id === id);
    return s ? saveJSON(exportConfig(clone(s)), `${slugify(s.name)}.reaction-session.json`) : null;
  }

  /**
   * Adds a session from the text of an exported config. The result is saved, not
   * opened. Local videos play again if their saved path still exists; otherwise they come back as “choose file” prompts.
   */
  async importConfig(text: string): Promise<Session | { error: string }> {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return { error: 'That isn’t a Reaction Player session file.' };
    }
    const imported = parseConfig(raw);
    if (!imported) return { error: 'That isn’t a Reaction Player session file.' };
    this.saved = [imported, ...this.saved].sort(byRecent);
    await idbPut('sessions', clone(imported));
    return imported;
  }

  /* ── videos ── */

  updateVideo(id: ID, patch: Partial<SessionVideo>): void {
    const v = this.video(id);
    if (!v) return;
    Object.assign(v, patch);
    this.schedule();
  }

  setDuration(id: ID, duration: number): void {
    const v = this.video(id);
    const item = v?.sources?.[v.sourceIndex ?? 0];
    // A playlist layer's own duration may be cut short; compare with the episode's real length.
    if (!v || !Number.isFinite(duration) || Math.abs((item?.duration ?? v.duration) - duration) <= 0.001) return;
    if (item) {
      item.duration = duration;
      this.#mirror(v);
    } else v.duration = duration;
  }

  /** Chooses an audio track and/or subtitles for a layer (and for the playlist episode it is showing). */
  setTrackChoice(id: ID, patch: { audioTrack?: number; subtitle?: SubtitleSetting | null }): void {
    const v = this.video(id);
    if (!v) return;
    const item = v.sources?.[v.sourceIndex ?? 0];
    if ('audioTrack' in patch) {
      v.audioTrack = patch.audioTrack;
      if (item) item.audioTrack = patch.audioTrack;
    }
    if ('subtitle' in patch) {
      v.subtitle = patch.subtitle ?? undefined;
      if (item) item.subtitle = patch.subtitle ?? undefined;
    }
    this.schedule();
  }

  /* ── source playlist ── */

  /** The source layer: the one a playlist lives in. */
  get sourceVideo(): SessionVideo | undefined {
    return this.current?.videos.find((v) => v.role === 'source');
  }

  /** Whether there is another episode to play after the one on screen (or one on screen waiting to be started). */
  get hasNextSource(): boolean {
    const v = this.sourceVideo;
    return !!v?.sources && (!!v.waiting || (v.sourceIndex ?? 0) < v.sources.length - 1);
  }

  /** Where each item of a playlist sits on the timeline. */
  spansOf(v: SessionVideo): Span[] {
    return v.sources ? sourceSpans(v.sources, v.firstOffsetMs ?? 0) : [];
  }

  /** The id under which a layer's media is registered: the current playlist item's, else the layer's own. */
  mediaIdOf(v: Pick<SessionVideo, 'id' | 'sources' | 'sourceIndex'>): ID {
    return v.sources?.[v.sourceIndex ?? 0]?.id ?? v.id;
  }

  #mirror(v: SessionVideo): void {
    mirrorCurrentItem(v);
  }

  /** Two or more sources play in one layer, and a playlist needs a clock that does not restart: the reaction takes it. */
  #ensureSteadyMaster(source: SessionVideo): void {
    const s = this.current;
    if (!s || s.masterId !== source.id) return;
    const other = s.videos.find((v) => v.role === 'reaction') ?? s.videos.find((v) => v.id !== source.id);
    if (other) this.setMaster(other.id, false);
  }

  /** Adds an episode to the end of the source playlist (making one if the source was alone). Returns its id. */
  addSource(input: { title: string; kind: SourceItem['kind']; url: string; duration?: number; picked?: PickedFile; fileName?: string; fileSize?: number; filePath?: string }): ID | null {
    const v = this.sourceVideo;
    if (!v || this.current?.videos.length === 1) return null;
    if (!v.sources) {
      this.#ensureSteadyMaster(v);
      v.sources = [{ id: v.id, title: v.title, kind: v.kind, url: v.url, filePath: v.filePath, fileName: v.fileName, fileSize: v.fileSize, duration: v.duration, audioTrack: v.audioTrack, subtitle: v.subtitle, gapMs: null }];
      v.sourceIndex = 0;
      v.firstOffsetMs = v.offsetMs;
    }
    const id = uid('vid');
    if (input.picked) registerFile(id, input.picked);
    const item: SourceItem = {
      id,
      title: input.title,
      kind: input.kind,
      url: input.kind === 'file' ? '' : input.url,
      filePath: input.picked?.path ?? input.filePath,
      fileName: input.picked?.name ?? input.fileName,
      fileSize: input.picked?.size ?? input.fileSize,
      duration: input.duration ?? 0,
      gapMs: null
    };
    v.sources.push(item);
    this.#mirror(v);
    this.schedule();
    void this.#preConvert([item]);
    return id;
  }

  removeSource(itemId: ID): void {
    const v = this.sourceVideo;
    if (!v?.sources || !v.sources.some((x) => x.id === itemId)) return;
    const was = v.sources[v.sourceIndex ?? 0]?.id;
    v.sources = v.sources.filter((x) => x.id !== itemId);
    if (v.sources.length === 1) {
      // Back to a single source: it takes over the layer, with its media kept under the layer's own id.
      const [only] = v.sources;
      if (only.id !== v.id) aliasMedia(only.id, v.id);
      const offset = v.firstOffsetMs ?? 0;
      v.sources = undefined;
      v.sourceIndex = undefined;
      v.firstOffsetMs = undefined;
      v.waiting = false;
      Object.assign(v, { title: only.title, kind: only.kind, url: only.url, filePath: only.filePath, fileName: only.fileName, fileSize: only.fileSize, duration: only.duration, offsetMs: offset });
    } else {
      v.sourceIndex = Math.max(0, v.sources.findIndex((x) => x.id === was));
      this.#mirror(v);
    }
    // The first episode shares the layer's id, which stays in use; any other episode's media can go.
    if (itemId !== v.id) forget([itemId]);
    this.schedule();
  }

  /** Drag and drop in the playlist: moves an episode to `toIndex`. The one on screen stays on screen. */
  moveSource(itemId: ID, toIndex: number): void {
    const v = this.sourceVideo;
    if (!v?.sources) return;
    const was = v.sources[v.sourceIndex ?? 0]?.id;
    const moving = v.sources.find((x) => x.id === itemId);
    if (!moving) return;
    const list = v.sources.filter((x) => x.id !== itemId);
    list.splice(Math.max(0, Math.min(list.length, toIndex)), 0, moving);
    v.sources = list;
    v.sourceIndex = Math.max(0, list.findIndex((x) => x.id === was));
    this.#mirror(v);
    this.schedule();
  }

  /** The break before an episode in ms, or null to make it wait until it is started by hand. */
  setSourceGap(itemId: ID, gapMs: number | null): void {
    const v = this.sourceVideo;
    const item = v?.sources?.find((x) => x.id === itemId);
    if (!v || !item) return;
    delete item.cutGapMs;
    item.gapMs = gapMs === null ? null : Math.max(0, Math.round(gapMs));
    this.#mirror(v);
    this.schedule();
  }

  /** Shows playlist item `index` in the layer. Used by the engine when the previous one ends, and by clicking an episode. */
  activateSource(index: number): void {
    const v = this.sourceVideo;
    if (!v?.sources || index === v.sourceIndex || index < 0 || index >= v.sources.length) return;
    v.sourceIndex = index;
    v.currentTime = 0; // the new episode starts from its first frame
    this.#mirror(v);
    this.schedule();
  }

  /** Starts the waiting episode at timeline time `clock`: the time it waited becomes its break. False when there is nothing to start. */
  startSource(clock: number): boolean {
    const v = this.sourceVideo;
    if (!v?.sources || !v.waiting) return false;
    const i = v.sourceIndex ?? 0;
    const gap = gapForStart(this.spansOf(v), i, clock);
    if (gap === null) return false;
    v.sources[i].gapMs = gap;
    this.#mirror(v);
    this.schedule();
    return true;
  }

  /**
   * Writes an offset onto a layer. For a playlist: the first episode moves the whole chain; a later one changes its break, or,
   * when it would have to start before the one before it ends (or it was never started), moves the chain so it lines up.
   */
  #writeOffset(v: SessionVideo, ms: number): void {
    const rounded = Math.round(ms);
    const items = v.sources;
    if (!items) {
      v.offsetMs = rounded;
      return;
    }
    const i = v.sourceIndex ?? 0;
    if (i > 0 && !v.waiting && items[i].gapMs !== null) {
      // A later start (a smaller offset) means a longer break.
      const gap = items[i].gapMs! - (rounded - v.offsetMs);
      if (gap >= 0) {
        items[i].gapMs = Math.round(gap);
        this.#mirror(v);
        return;
      }
    }
    const { firstOffsetMs, gaps } = anchorItem(items, i, -rounded / 1000);
    v.firstOffsetMs = firstOffsetMs;
    gaps.forEach((g, j) => {
      if (j > 0 && j <= i) items[j].gapMs = g;
    });
    this.#mirror(v);
  }

  /**
   * Plays a later episode now, in place of the current one: the current one is cut where it is, any between are skipped, and the
   * chosen one starts at timeline time `clock`. False when there is nothing later to play.
   */
  playSourceNow(index: number, clock: number): boolean {
    const v = this.sourceVideo;
    const items = v?.sources;
    const cur = v?.sourceIndex ?? 0;
    if (!v || !items || index <= cur || index >= items.length) return false;
    const start = this.spansOf(v)[cur]?.start;
    if (v.waiting || start === null || start === undefined) items[cur].skipped = true;
    else if (items[cur].duration <= 0 || clock - start < items[cur].duration) items[cur].endsAt = Math.max(0.05, clock - start);
    for (let j = cur + 1; j < index; j++) items[j].skipped = true;
    if (items[index].cutGapMs === undefined) items[index].cutGapMs = items[index].gapMs;
    Object.assign(items[index], { skipped: false, endsAt: undefined, gapMs: 0 });
    v.sourceIndex = index;
    v.currentTime = 0;
    this.#mirror(v);
    this.schedule();
    return true;
  }

  /** Goes back to an earlier episode, undoing any cuts and skips made from it onwards. */
  restoreSources(index: number): boolean {
    const v = this.sourceVideo;
    const items = v?.sources;
    const cur = v?.sourceIndex ?? 0;
    if (!v || !items || index < 0 || index >= cur) return false;
    undoCuts(items, index, cur);
    v.sourceIndex = index;
    v.currentTime = 0;
    this.#mirror(v);
    this.schedule();
    return true;
  }

  /** Called by the engine; saves lazily so playback never thrashes storage. */
  recordTimes(locals: Record<ID, number>, clock?: number): void {
    const s = this.current;
    if (!s) return;
    for (const v of s.videos) {
      const t = locals[v.id];
      if (Number.isFinite(t)) v.currentTime = t;
    }
    if (clock !== undefined && Number.isFinite(clock)) s.clock = clock;
    s.lastModified = Date.now();
    this.schedule(4000, false);
  }

  setVolume(id: ID, volume: number): void {
    this.updateVideo(id, { volume: Math.min(1, Math.max(0, volume)), muted: volume <= 0 });
  }

  toggleMute(id: ID): void {
    const v = this.video(id);
    if (v) this.updateVideo(id, { muted: !v.muted });
  }

  /** Linked timelines share one speed; unlinked ones are set per video. */
  setRate(id: ID, rate: number): void {
    const s = this.current;
    if (!s) return;
    for (const v of s.videos) if (s.isLinked || v.id === id) v.playbackRate = rate;
    this.schedule();
  }

  setOffset(id: ID, ms: number): void {
    if (id === this.current?.masterId) return;
    const v = this.video(id);
    if (!v) return;
    this.#writeOffset(v, ms);
    this.schedule();
  }

  nudgeOffset(id: ID, deltaMs: number): void {
    const v = this.video(id);
    if (v) this.setOffset(id, v.offsetMs + deltaMs);
  }

  /** Makes `id` the clock and the only audible video; offsets are re-based so nothing shifts on screen. */
  setMaster(id: ID, solo = true): void {
    const s = this.current;
    if (!s || s.masterId === id) return;
    const offsets = rebaseOffsets(s.videos, id);
    for (const v of s.videos) {
      const shift = offsets[v.id] - v.offsetMs;
      v.offsetMs = offsets[v.id];
      if (solo) v.muted = v.id !== id;
      // A playlist moves as one: its first episode takes the same shift.
      if (v.sources) {
        v.firstOffsetMs = (v.firstOffsetMs ?? 0) + shift;
        this.#mirror(v);
      }
    }
    s.masterId = id;
    this.schedule();
  }

  /** Linking captures the alignment dialled in while unlinked as per-video offsets. */
  setLinked(on: boolean, locals?: Record<ID, number>): void {
    const s = this.current;
    if (!s) return;
    if (on && locals) {
      const offsets = offsetsFromLocals(s.masterId, locals, s.videos.map((v) => v.id));
      for (const v of s.videos) this.#writeOffset(v, offsets[v.id]);
    }
    s.isLinked = on;
    if (on) for (const v of s.videos) v.playbackRate = s.videos.find((m) => m.id === s.masterId)?.playbackRate ?? 1;
    this.schedule();
  }

  /** A local file for a layer that had none (after a reload, or a fresh pick). */
  relink(id: ID, picked: PickedFile): void {
    // `id` names media: a layer's, or one episode of a source playlist.
    const owner = this.current?.videos.find((v) => v.id === id || v.sources?.some((x) => x.id === id));
    const saved = owner?.sources?.find((x) => x.id === id) ?? owner;
    const differs = !!saved?.fileName && (saved.fileName !== picked.name || (!!saved.fileSize && saved.fileSize !== picked.size));
    registerFile(id, picked);
    const patch = { kind: 'file' as const, fileName: picked.name, fileSize: picked.size, filePath: picked.path };
    if (owner?.sources) {
      const item = owner.sources.find((x) => x.id === id);
      if (item) Object.assign(item, patch);
      this.#mirror(owner);
      this.schedule();
    } else this.updateVideo(id, patch);
    this.missing = this.missing.filter((m) => m !== id);
    void this.#preConvert([{ id, filePath: picked.path }]);
    if (differs) ui.toast(`“${picked.name}” isn’t the file saved with this layer (“${saved?.fileName}”). Check that it lines up.`, 'info');
  }

  /* ── layout ── */

  select(id: ID | null): void {
    this.selectedId = id;
    if (id) this.activeId = id;
  }

  /** Makes a layer the clip the keyboard acts on (while unlinked) without selecting it. */
  activate(id: ID): void {
    this.activeId = id;
  }

  /** The clip the unlinked shortcuts act on: the active layer, else the master. */
  get activeVideo(): SessionVideo | null {
    return (this.activeId ? this.video(this.activeId) : undefined) ?? this.master;
  }

  /** The layer to nudge: the active non-master, otherwise the source or first follower. */
  get syncTarget(): SessionVideo | undefined {
    const master = this.current?.masterId;
    const active = this.activeVideo;
    if (active && active.id !== master) return active;
    const source = this.sourceVideo;
    return source && source.id !== master ? source : this.current?.videos.find((v) => v.id !== master);
  }

  setLayer(id: ID, patch: Partial<LayerTransform>): void {
    const s = this.current;
    const t = s?.alignment.coordinates[id];
    if (!s || !t) return;
    Object.assign(t, patch);
    if ('x' in patch || 'y' in patch || 'w' in patch || 'h' in patch || 'crop' in patch) s.alignment.layoutType = 'custom';
    this.schedule();
  }

  resetLayer(id: ID): void {
    const s = this.current;
    if (!s) return;
    const i = s.videos.findIndex((v) => v.id === id);
    const slot = s.alignment.base?.[i] ?? buildLayout('split', s.videos.length)[i];
    const cur = s.alignment.coordinates[id];
    if (i < 0 || !slot || !cur) return;
    // Placement goes back to its slot; the stacking, hiding and locking are the user's and stay.
    s.alignment.coordinates[id] = { ...slot, crop: { ...slot.crop }, zIndex: cur.zIndex, hidden: cur.hidden, locked: cur.locked };
    this.schedule();
  }

  /* ── stacking ── */

  /** Moves a layer in the stack; every layer is re-numbered 0…n-1. */
  reorderLayer(id: ID, op: ZOp): void {
    const s = this.current;
    if (!s || !s.alignment.coordinates[id]) return;
    const ids = s.videos.map((v) => v.id);
    const z = reorder(ids, this.#zMap(), id, op);
    for (const vid of ids) s.alignment.coordinates[vid].zIndex = z[vid];
    this.schedule();
  }

  canReorderLayer(id: ID, op: ZOp): boolean {
    const s = this.current;
    return !!s && !s.alignment.locked && canReorder(s.videos.map((v) => v.id), this.#zMap(), id, op);
  }

  /** The Layers panel's drag and drop: the list, top layer first, becomes the stack. */
  setStackOrder(topFirstIds: ID[]): void {
    const s = this.current;
    if (!s || topFirstIds.length !== s.videos.length) return;
    const z = zFromTopFirst(topFirstIds);
    for (const v of s.videos) if (z[v.id] !== undefined) s.alignment.coordinates[v.id].zIndex = z[v.id];
    this.schedule();
  }

  #zMap(): Record<ID, number> {
    const s = this.current;
    return Object.fromEntries((s?.videos ?? []).map((v) => [v.id, s!.alignment.coordinates[v.id].zIndex]));
  }

  applyLayout(type: Exclude<LayoutType, 'custom'>): void {
    const s = this.current;
    if (!s) return;
    const slots = buildLayout(type, s.videos.length);
    s.alignment.coordinates = slotsToCoordinates(s.videos, slots);
    s.alignment.base = slots;
    s.alignment.layoutType = type;
    s.presetId = undefined;
    this.schedule();
  }

  /** Applying a preset hard-locks the viewports at its coordinates. */
  applyPreset(preset: Preset): void {
    const s = this.current;
    if (!s) return;
    const slots = clone(preset.slots);
    s.alignment.coordinates = slotsToCoordinates(s.videos, slots);
    s.alignment.base = slots;
    s.alignment.layoutType = preset.layoutType;
    s.alignment.locked = true;
    s.presetId = preset.id;
    if (preset.canvasAspect) s.canvasAspect = preset.canvasAspect;
    this.schedule();
  }

  setLocked(locked: boolean): void {
    if (!this.current) return;
    this.current.alignment.locked = locked;
    if (locked) this.selectedId = null;
    this.schedule();
  }

  toggleLocked(): void {
    this.setLocked(!this.isLocked);
  }

  setTheater(on: boolean): void {
    if (this.current) this.current.isTheaterMode = on;
  }

  setCanvasAspect(aspect: Session['canvasAspect']): void {
    if (!this.current) return;
    this.current.canvasAspect = aspect;
    this.schedule();
  }

  setThumbnail(dataUrl: string): void {
    if (this.current) this.current.thumbnail = dataUrl;
  }

  /* ── internals ── */

  #remember(id: ID | null): void {
    this.lastId = id;
    if (id) lsSet(LS_LAST_SESSION, id);
    else lsRemove(LS_LAST_SESSION);
  }

  #clearTimer(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }
}

export const session = new SessionStore();
