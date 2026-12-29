<script lang="ts">
  /**
   * The player. A black window with the canvas in the middle and a HUD glued to
   * the top and bottom borders. Everything that moves is plain data in the
   * stores; this page only wires the pieces together:
   *
   *   Stage       the canvas and its layers, stacked by their zIndex
   *   TopBar      icon-only commands, fades out after the pointer rests
   *   Transport   the bottom dock; per-video lanes that morph into one master bar
   *   LayersPanel numeric editor for the selected layer (right edge)
   *
   * Theater mode removes the insets, so the canvas takes the whole window and the
   * bars float over it. Keyboard: see SHORTCUTS in constants.ts.
   */
  import { LoaderCircle } from '@lucide/svelte';
  import { onDestroy, onMount } from 'svelte';
  import Stage from '$lib/components/player/Stage.svelte';
  import { Hud } from '$lib/components/session/hud.svelte';
  import LayersPanel from '$lib/components/session/LayersPanel.svelte';
  import { PANEL_W, TOP_H, dockHeight, laneCount } from '$lib/components/session/metrics';
  import TopBar from '$lib/components/session/TopBar.svelte';
  import Transport from '$lib/components/session/Transport.svelte';
  import { playback } from '$lib/engine/playback.svelte';
  import { audioProxy } from '$lib/engine/audioProxy.svelte';
  import { mediaTracks, preferredAudioTrack } from '$lib/engine/mediaTracks.svelte';
  import { PLAYBACK_RATES, SUBTITLE_NUDGE_MS, SYNC_NUDGE_MS, VOLUME_STEP } from '$lib/constants';
  import { cycleTrack } from '$lib/components/player/menus';
  import { subtitles } from '$lib/engine/subtitles.svelte';
  import type { ID } from '$lib/types';
  import { commandFor } from '$lib/engine/keymap';
  import type { ZOp } from '$lib/engine/zorder';
  import { router } from '$lib/stores/router.svelte';
  import { session } from '$lib/stores/session.svelte';
  import { settings } from '$lib/stores/settings.svelte';
  import { ui } from '$lib/stores/ui.svelte';
  import { setKeepOnTop } from '$lib/engine/appActions';
  import { desktop } from '$lib/platform';
  import { isFullscreen, onFullscreenChange, toggleFullscreen } from '$lib/utils/fullscreen';

  // Must run before the <video> elements mount: resets the engine to this session's saved place.
  const sessionId = session.current?.id;
  playback.bind();

  const hud = new Hud();
  hud.keepWhile = () => !!timeTarget || (settings.playback.keepHudWhilePaused && !playback.anyRunning);

  let panelOpen = $state(false);
  let timeTarget = $state<{ id: ID | null } | null>(null);

  const s = $derived(session.current);
  const theater = $derived(!!s?.isTheaterMode);
  const linked = $derived(!!s?.isLinked);
  const dockH = $derived(dockHeight(laneCount(s?.videos.length ?? 2, linked)));
  const nextEpisode = $derived.by(() => {
    const source = session.sourceVideo;
    return source?.sources?.slice((source.sourceIndex ?? 0) + 1).find((item) => !item.skipped);
  });

  $effect(() => {
    const path = nextEpisode?.filePath;
    if (!desktop || !nextEpisode || !path) return;
    const { id, audioTrack } = nextEpisode;
    let current = true;
    void mediaTracks.prefetch(id, path).then((probe) => {
      const track = preferredAudioTrack(probe?.audio ?? [], audioTrack);
      if (current && track && !track.playable) void audioProxy.prefetch(path, track.index);
    });
    return () => { current = false; };
  });

  $effect(() => {
    if (navigator.mediaSession) navigator.mediaSession.playbackState = playback.anyRunning ? 'playing' : 'paused';
  });

  // Space the HUD occupies. The stage is inset by exactly this, so alignments stay pixel-true at any window size.
  const inset = $derived({
    top: theater ? 0 : TOP_H,
    right: !theater && panelOpen ? PANEL_W : 0,
    bottom: theater ? 0 : dockH
  });

  // Pushes volume, mute and speed from the store onto the <video> elements whenever they change.
  $effect(() => {
    playback.applyProps();
  });

  // Theater mode is for watching: nothing selected, no panel.
  $effect(() => {
    if (theater) {
      panelOpen = false;
      session.select(null);
    }
  });

  /** Fullscreen is for watching: it also hides the controls, and leaving it puts them back as they were. */
  let theaterBeforeFullscreen: boolean | null = null;
  onMount(() => {
    hud.poke();
    // Nothing pops up over the video while the player is open.
    ui.quiet = true;
    ui.toasts = [];
    const media = navigator.mediaSession;
    const actions: Partial<Record<MediaSessionAction, () => void>> = {
      play: () => { if (!linked || !playback.playing) void playback.play(); },
      pause: () => playback.pause(),
      stop: () => playback.stop(),
      nexttrack: () => playback.nextSource(),
      previoustrack: () => playback.previousSource()
    };
    const registered: MediaSessionAction[] = [];
    for (const [name, handler] of Object.entries(actions)) {
      const action = name as MediaSessionAction;
      try {
        if (media) {
          media.setActionHandler(action, handler);
          registered.push(action);
        }
      } catch {
        /* Some browsers expose only a subset of Media Session actions. */
      }
    }
    const stopFullscreen = onFullscreenChange((on) => {
      const cur = session.current;
      if (!cur) return;
      if (on && settings.playback.fullscreenTheater) {
        theaterBeforeFullscreen = cur.isTheaterMode;
        session.setTheater(true);
      } else if (!on && theaterBeforeFullscreen !== null) {
        session.setTheater(theaterBeforeFullscreen);
        theaterBeforeFullscreen = null;
      }
    });
    return () => {
      for (const action of registered) media.setActionHandler(action, null);
      if (media) media.playbackState = 'none';
      ui.quiet = false;
      stopFullscreen();
      hud.destroy();
    };
  });

  onDestroy(() => {
    if (session.current?.id === sessionId) playback.release();
  });

  /* ── HUD visibility ── */

  let lastMove = 0;
  function onpointermove() {
    const now = performance.now();
    if (hud.visible && now - lastMove < 120) return;
    lastMove = now;
    hud.poke();
  }

  /** Home: stop, store the exact place and a fresh thumbnail, then go. */
  async function leave() {
    const thumb = playback.thumbnail();
    playback.release();
    if (thumb) session.setThumbnail(thumb);
    await session.save();
    router.go('home');
  }

  function togglePanel() {
    if (theater) session.setTheater(false);
    panelOpen = !panelOpen;
  }

  /* ── Keyboard ── */

  function typing(t: EventTarget | null): boolean {
    const el = t as HTMLElement | null;
    return !!el && (el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName));
  }

  function goToTime(id?: ID) {
    const target = linked ? null : (id ?? session.activeVideo?.id ?? null);
    if (!linked && !target) return;
    timeTarget = { id: target };
    hud.poke();
  }

  function onkeydown(e: KeyboardEvent) {
    hud.poke();
    if (!s || e.defaultPrevented) return;
    if (timeTarget && e.key === 'Escape') {
      e.preventDefault();
      timeTarget = null;
      return;
    }
    if (typing(e.target) || ui.menu || ui.shortcutsOpen || ui.newSessionOpen || ui.addSourceOpen) return;
    const cmd = commandFor(e, settings.playback.seekStepSec);
    if (!cmd) return;
    // Linked, keys act on the whole frame. Unlinked, on the active clip (the last one clicked or selected).
    const clip = s.isLinked ? null : (session.activeVideo?.id ?? null);
    const target = session.video(clip ?? session.master?.id ?? '');
    e.preventDefault();
    switch (cmd.do) {
      case 'toggle':
        if (clip) playback.toggleVideo(clip);
        else playback.toggle();
        break;
      case 'stop':
        playback.stop(clip ?? undefined);
        break;
      case 'next':
        playback.nextSource();
        break;
      case 'previous':
        playback.previousSource();
        break;
      case 'jump':
        playback.skip(cmd.seconds, clip ?? undefined);
        break;
      case 'goToTime':
        goToTime();
        break;
      case 'syncOffset': {
        const layer = session.syncTarget;
        if (layer && linked) playback.nudgeOffset(layer.id, cmd.dir * SYNC_NUDGE_MS);
        else if (layer) playback.skip(cmd.dir * SYNC_NUDGE_MS / 1000, layer.id);
        break;
      }
      case 'subtitleDelay': {
        const layer = session.activeVideo;
        if (layer) subtitles.nudge(layer.id, cmd.dir * SUBTITLE_NUDGE_MS);
        break;
      }
      case 'audioTrack':
      case 'subtitleTrack': {
        const layer = session.activeVideo;
        if (layer) cycleTrack(layer.id, cmd.do === 'audioTrack' ? 'audio' : 'subtitle');
        break;
      }
      case 'frame':
        void playback.step(cmd.dir, clip ?? undefined);
        break;
      case 'volume':
        if (target) session.setVolume(target.id, (target.muted ? 0 : target.volume) + cmd.dir * VOLUME_STEP);
        break;
      case 'mute':
        if (target) session.toggleMute(target.id);
        break;
      case 'rate': {
        if (!target) break;
        const i = PLAYBACK_RATES.findIndex((r) => r >= target.playbackRate);
        const next = PLAYBACK_RATES[Math.min(PLAYBACK_RATES.length - 1, Math.max(0, i + cmd.dir))];
        session.setRate(target.id, cmd.dir === 0 ? 1 : next);
        break;
      }
      case 'layer': {
        const op: ZOp = cmd.dir > 0 ? (cmd.all ? 'front' : 'forward') : cmd.all ? 'back' : 'backward';
        if (session.selectedId && !session.isLocked) session.reorderLayer(session.selectedId, op);
        break;
      }
      case 'link':
        timeTarget = null;
        playback.setLinked(!s.isLinked);
        break;
      case 'theater':
        session.setTheater(!s.isTheaterMode);
        break;
      case 'fullscreen':
        void toggleFullscreen();
        break;
      case 'panel':
        togglePanel();
        break;
      case 'onTop':
        if (desktop) void setKeepOnTop(!ui.onTop);
        break;
      case 'escape':
        if (isFullscreen()) void toggleFullscreen();
        else if (s.isTheaterMode) session.setTheater(false);
        else if (session.selectedId) session.select(null);
        else panelOpen = false;
        break;
    }
  }

  // A focused button would otherwise also "click" on the Space key's release.
  function onkeyup(e: KeyboardEvent) {
    if (e.key === ' ' && !typing(e.target)) e.preventDefault();
  }
</script>

<svelte:window {onkeydown} {onkeyup} />

{#if s}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="root fixed inset-0 overflow-hidden bg-black" data-idle={theater && !hud.visible} {onpointermove} onpointerdown={() => hud.poke()}>
    <Stage chrome={hud.visible} {theater} {inset} />

    {#if playback.buffering}
      <div class="pointer-events-none absolute inset-0 z-20 grid place-items-center" style="top:{inset.top}px;bottom:{inset.bottom}px;right:{inset.right}px">
        <LoaderCircle size={30} strokeWidth={1.6} class="animate-spin text-accent" />
      </div>
    {/if}

    <TopBar
      visible={hud.visible}
      overlay={theater}
      {panelOpen}
      ontogglepanel={togglePanel}
      onhover={(on) => hud.hover(on)}
      onhome={leave}
    />

    <LayersPanel
      open={panelOpen && !theater}
      top={hud.visible ? TOP_H : 0}
      bottom={hud.visible ? dockH : 0}
      onclose={() => (panelOpen = false)}
    />

    <Transport visible={hud.visible} overlay={theater} onhover={(on) => hud.hover(on)} {timeTarget} ongototime={goToTime} onclosetime={() => (timeTarget = null)} />
  </div>
{/if}

<style>
  /* Cinema mode: when the HUD has faded in theater, the pointer goes with it. */
  .root[data-idle='true'],
  .root[data-idle='true'] :global(*) {
    cursor: none !important;
  }
</style>
