<script lang="ts">
  /**
   * The top HUD bar, glued to the window edge with no gap. Home keeps its word on wide
   * windows, the buttons on the right sit flush and dynamically morph their symbols into
   * text (prerendered with Manim) as the pointer scrubs across each resting hover zone,
   * and the session's name turns into a field on double-click.
   * It fades with the rest of the HUD (see hud.svelte.ts) and, in theater mode,
   * floats over the picture instead of pushing it down.
   */
  import { Check, House, Keyboard, Lock, LockOpen, Maximize, Minimize, PanelRight, Pin, PinOff, RectangleHorizontal, Save, SlidersHorizontal, TriangleAlert } from '@lucide/svelte';
  import IconButton from '$lib/components/ui/IconButton.svelte';
  import { saveLayoutAsPreset, setKeepOnTop } from '$lib/engine/appActions';
  import { desktop } from '$lib/platform';
  import { playback } from '$lib/engine/playback.svelte';
  import { session } from '$lib/stores/session.svelte';
  import { ui } from '$lib/stores/ui.svelte';
  import { isFullscreen, onFullscreenChange, toggleFullscreen } from '$lib/utils/fullscreen';
  import { onMount } from 'svelte';
  import { TOP_H } from './metrics';
  import {
    LEFT_LEAD_IN_PX,
    REST_SLOT,
    buttonWidthForProgress,
    computeRevealProgress,
    computeRippleExtraWidths,
    computeRowLeft,
    type MorphDirection,
    type TopbarMorphId
  } from './topbarMorph';

  interface Props {
    visible: boolean;
    /** Over the video (theater mode): translucent instead of solid. */
    overlay?: boolean;
    panelOpen: boolean;
    ontogglepanel: () => void;
    onhover: (on: boolean) => void;
    onhome: () => void;
  }
  let { visible, overlay = false, panelOpen, ontogglepanel, onhover, onhome }: Props = $props();

  const s = $derived(session.current);
  const locked = $derived(session.isLocked);
  let fullscreen = $state(false);
  let editing = $state(false);
  let draft = $state('');

  type RevealKey = 'lock' | 'layers' | 'save' | 'onTop' | 'shortcuts' | 'theater' | 'fullscreen';
  // Single source of truth for resting slot count, button order, and hover math.
  const revealKeys = $derived<RevealKey[]>(
    desktop
      ? ['lock', 'layers', 'save', 'onTop', 'shortcuts', 'theater', 'fullscreen']
      : ['lock', 'layers', 'save', 'shortcuts', 'theater', 'fullscreen']
  );
  const revealKeySet = $derived(new Set<RevealKey>(revealKeys));
  let pointerInside = $state(false);
  let pointerTargets = $state<number[]>([]);
  let morphValues = $state<Record<RevealKey, number>>({
    lock: 0,
    layers: 0,
    save: 0,
    onTop: 0,
    shortcuts: 0,
    theater: 0,
    fullscreen: 0
  });
  let focusedReveal = $state<RevealKey | null>(null);
  const morphIdFor = (key: RevealKey): TopbarMorphId => {
    if (key === 'lock') return locked ? 'lock-closed' : 'lock-open';
    if (key === 'save') return saved === 'ok' ? 'save-ok' : saved === 'failed' ? 'save-failed' : 'save';
    if (key === 'onTop') return ui.onTop ? 'onTop-active' : 'onTop';
    if (key === 'fullscreen') return fullscreen ? 'fullscreen-exit' : 'fullscreen';
    return key;
  };
  const rowMetrics = $derived.by(() => {
    const progress = revealKeys.map((k) => morphValues[k]);
    const extras = computeRippleExtraWidths(progress);
    const widths = revealKeys.map((k, i) => buttonWidthForProgress(morphIdFor(k), progress[i]) + extras[i]);
    return {
      extras: Object.fromEntries(revealKeys.map((k, i) => [k, extras[i]])) as Partial<Record<RevealKey, number>>,
      left: computeRowLeft(widths)
    };
  });
  const rippleExtras = $derived(rowMetrics.extras);
  const glowVars = $derived(revealKeys.map((k) => `--g-${k}:${morphValues[k].toFixed(3)}`).join(';'));
  const rowLeft = $derived(rowMetrics.left);
  let rowEl: HTMLElement | null = $state(null);
  let barEl: HTMLElement | null = $state(null);
  let rowRect: DOMRect | null = null;
  let barRect: DOMRect | null = null;
  let glowActive = $state(false);
  let glowX = $state(0);
  let glowY = $state(0);
  let morphDir = $state<MorphDirection>(1);
  let lastPointerX: number | null = null;
  let rafId = 0;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let lastFrame = 0;
  const GLOW_SIZE = 180;

  const prefersReducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function revealKeyOf(target: EventTarget | null): RevealKey | null {
    if (!(target instanceof Element)) return null;
    const key = target.closest<HTMLElement>('[data-reveal-key]')?.dataset.revealKey;
    return key && revealKeySet.has(key as RevealKey) ? (key as RevealKey) : null;
  }

  function targetFor(key: RevealKey, idx: number): number {
    if (focusedReveal) return Number(focusedReveal === key);
    return pointerInside ? (pointerTargets[idx] ?? 0) : 0;
  }

  function stopRaf() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastFrame = 0;
  }

  function snapAll() {
    stopRaf();
    const keys = revealKeys;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      morphValues[k] = targetFor(k, i);
    }
  }

  /** Smoothly ease buttons toward their target when entering/leaving the row or focusing by keyboard;
   *  stops automatically as soon as every button settles. */
  function stepMorph(now: number) {
    rafId = 0;
    const dt = lastFrame ? Math.min(50, now - lastFrame) : 16.7;
    lastFrame = now;
    const keys = revealKeys;
    let moving = false;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const target = targetFor(k, i);
      const cur = morphValues[k];
      const diff = target - cur;
      if (Math.abs(diff) <= 0.004) {
        if (cur !== target) morphValues[k] = target;
        continue;
      }
      // Exponential ease matching ~180 ms enter and ~130 ms exit without abrupt stops.
      const tau = diff > 0 ? 48 : 36;
      const factor = 1 - Math.exp(-dt / tau);
      morphValues[k] = cur + diff * factor;
      moving = true;
    }
    if (moving) rafId = requestAnimationFrame(stepMorph);
    else lastFrame = 0;
  }

  function scheduleMorph() {
    if (prefersReducedMotion()) {
      snapAll();
      return;
    }
    if (!rafId) rafId = requestAnimationFrame(stepMorph);
  }

  function updateGlow(e: PointerEvent) {
    if (!barRect && barEl) barRect = barEl.getBoundingClientRect();
    if (!barRect) return;
    glowX = e.clientX - barRect.left;
    glowY = e.clientY - barRect.top;
  }

  function trackDirection(x: number, fallbackMovementX = 0) {
    if (lastPointerX === null) {
      lastPointerX = x;
      if (fallbackMovementX > 0.75) morphDir = 1;
      else if (fallbackMovementX < -0.75) morphDir = -1;
      return;
    }
    const dx = x - lastPointerX;
    if (dx > 0.75) {
      morphDir = 1;
      lastPointerX = x;
    } else if (dx < -0.75) {
      morphDir = -1;
      lastPointerX = x;
    }
  }

  function settleAt(x: number) {
    clearTimeout(settleTimer);
    const nearest = Math.min(revealKeys.length - 1, Math.max(0, Math.floor(x / REST_SLOT)));
    const settle = () => {
      pointerTargets = revealKeys.map((_, i) => Number(i === nearest));
      scheduleMorph();
    };
    if (prefersReducedMotion()) settle();
    else settleTimer = setTimeout(settle, 110);
  }

  function onRevealPointerEnter(e: PointerEvent) {
    if (e.pointerType === 'touch') return;
    rowRect = rowEl?.getBoundingClientRect() ?? null;
    barRect = barEl?.getBoundingClientRect() ?? null;
    if (!rowRect) return;
    pointerInside = true;
    glowActive = true;
    lastPointerX = null;
    trackDirection(e.clientX, e.movementX);
    updateGlow(e);
    pointerTargets = computeRevealProgress(e.clientX - rowRect.left, revealKeys.length, REST_SLOT);
    settleAt(e.clientX - rowRect.left);
    scheduleMorph();
  }

  function onRevealPointer(e: PointerEvent) {
    if (e.pointerType === 'touch') return;
    if (!rowRect && rowEl) rowRect = rowEl.getBoundingClientRect();
    if (!rowRect) return;
    trackDirection(e.clientX, e.movementX);
    const next = computeRevealProgress(e.clientX - rowRect.left, revealKeys.length, REST_SLOT);
    const wasInside = pointerInside;
    pointerInside = true;
    glowActive = true;
    updateGlow(e);
    pointerTargets = next;
    settleAt(e.clientX - rowRect.left);
    if (prefersReducedMotion()) return;
    // While actively scrubbing across the resting row, track the cursor directly so partial
    // morphs lock 1:1 to pointer position (no lag or overshoot).
    if (wasInside && !rafId) {
      const keys = revealKeys;
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        morphValues[k] = targetFor(k, i);
      }
    } else {
      scheduleMorph();
    }
  }

  function onRevealPointerLeave() {
    clearTimeout(settleTimer);
    rowRect = null;
    barRect = null;
    lastPointerX = null;
    pointerInside = false;
    glowActive = false;
    pointerTargets = [];
    scheduleMorph();
  }

  function onRevealFocusIn(e: FocusEvent) {
    const target = e.target;
    focusedReveal = target instanceof HTMLElement && target.matches(':focus-visible') ? revealKeyOf(target) : null;
    scheduleMorph();
  }

  function onRevealFocusOut() {
    focusedReveal = null;
    scheduleMorph();
  }

  onMount(() => {
    fullscreen = isFullscreen();
    const offFullscreen = onFullscreenChange((on) => (fullscreen = on));
    return () => {
      clearTimeout(settleTimer);
      stopRaf();
      offFullscreen();
    };
  });

  function startRename() {
    if (!s) return;
    draft = s.name;
    editing = true;
  }

  function commitRename() {
    if (!editing) return;
    editing = false;
    if (s && draft.trim() && draft.trim() !== s.name) void session.rename(s.id, draft);
  }

  function focusSelect(el: HTMLInputElement) {
    el.focus();
    el.select();
  }

  /** What the Save button shows after it was used: a tick, or a warning. Nothing pops up over the video. */
  let saved = $state<'ok' | 'failed' | null>(null);
  let savedTimer: ReturnType<typeof setTimeout> | undefined;
  function flash(result: 'ok' | 'failed') {
    saved = result;
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => (saved = null), result === 'ok' ? 1600 : 4000);
  }

  async function saveNow() {
    const thumb = playback.thumbnail();
    if (thumb) session.setThumbnail(thumb);
    flash((await session.save()) ? 'ok' : 'failed');
  }

  /** Save: the session (listed under Continue and Load session), or its layout as a preset. */
  function openSaveMenu(e: MouseEvent & { currentTarget: HTMLElement }) {
    ui.openMenuAt(e.currentTarget, [
      { id: 'save-session', label: 'Save session', icon: Save, onSelect: () => void saveNow() },
      {
        id: 'save-preset',
        label: session.current?.presetId ? 'Update layout preset' : 'Save layout as preset',
        icon: SlidersHorizontal,
        onSelect: async () => flash((await saveLayoutAsPreset()) ? 'ok' : 'failed')
      }
    ]);
  }
</script>

<svelte:window onresize={() => { rowRect = null; barRect = null; }} />

<div
  bind:this={barEl}
  class="hud-bar absolute inset-x-0 top-0 z-40 flex items-center gap-0.5 border-b border-line pr-12 pl-1.5 {overlay ? 'bg-black/90' : 'bg-black'}"
  style="height:{TOP_H}px"
  data-show={visible}
  data-edge="top"
  role="toolbar"
  aria-label="Session"
  tabindex="-1"
  onpointerenter={() => onhover(true)}
  onpointerleave={() => {
    onRevealPointerLeave();
    onhover(false);
  }}
  onfocusin={onRevealFocusIn}
  onfocusout={onRevealFocusOut}
>
  <div class="pointer-events-none absolute inset-0 z-0 overflow-hidden" aria-hidden="true">
    <div
      class="reveal-glow"
      style="width:{GLOW_SIZE}px;height:{GLOW_SIZE}px;opacity:{glowActive ? 1 : 0};transform:translate3d({(glowX - GLOW_SIZE / 2).toFixed(1)}px,{(glowY - GLOW_SIZE / 2).toFixed(1)}px,0)"
    ></div>
  </div>

  <IconButton class="relative z-10" icon={House} text="Home" label="Home" side="bottom" onclick={onhome} />
  <span class="relative z-10 mx-1 h-5 w-px bg-line"></span>

  {#if editing}
    <input
      class="input relative z-10 h-8 max-w-[320px] min-w-0 flex-1 text-[13.5px]"
      aria-label="Session name"
      bind:value={draft}
      use:focusSelect
      onblur={commitRename}
      onkeydown={(e) => {
        if (e.key === 'Enter') commitRename();
        if (e.key === 'Escape') editing = false;
        e.stopPropagation();
      }}
    />
  {:else}
    <button
      class="relative z-10 min-w-0 truncate rounded-md px-2.5 py-1 text-left text-[13.5px] text-fg-2 transition-colors hover:bg-hover hover:text-fg"
      title="Double-click to rename"
      ondblclick={startRename}
    >
      {s?.name ?? ''}
    </button>
  {/if}

  <span class="min-w-0 flex-1"></span>

  <div
    bind:this={rowEl}
    class="relative z-10 flex h-full shrink-0 items-center"
    style="contain: layout style"
    role="group"
    aria-label="Player controls"
    onpointerenter={onRevealPointerEnter}
    onpointermove={onRevealPointer}
    onpointerleave={onRevealPointerLeave}
  >
    <!-- Left lead-in hover zone so approaching the first button from the left activates it smoothly. -->
    <span
      class="pointer-events-auto absolute inset-y-0 z-0"
      style="left:-{LEFT_LEAD_IN_PX}px;width:{LEFT_LEAD_IN_PX}px"
      aria-hidden="true"
    ></span>
    <!-- Holds the row at its resting width so revealed names grow out without shifting the hover zones. -->
    <div class="reveal-row invisible flex items-center" aria-hidden="true">
      {#each revealKeys as key (key)}
        <span class="h-[40px]" style="width:{REST_SLOT}px"></span>
      {/each}
    </div>
    <div
      class="reveal-row absolute inset-y-0 z-10 flex items-center [&>button]:h-[40px]"
      style="left:{rowLeft.toFixed(2)}px;{glowVars}"
    >
      <IconButton
        icon={locked ? Lock : LockOpen}
        label={locked ? 'Viewports locked: click to unlock' : 'Lock viewports'}
        side="bottom"
        morph={locked ? 'lock-closed' : 'lock-open'}
        morphProgress={morphValues.lock}
        morphExtra={rippleExtras.lock ?? 0}
        {morphDir}
        data-reveal-key="lock"
        active={locked}
        onclick={() => session.toggleLocked()}
      />
      <IconButton
        icon={PanelRight}
        morph="layers"
        morphProgress={morphValues.layers}
        morphExtra={rippleExtras.layers ?? 0}
        {morphDir}
        data-reveal-key="layers"
        label="Layers"
        kbd="Ctrl L"
        side="bottom"
        active={panelOpen}
        onclick={ontogglepanel}
      />
      <IconButton
        icon={saved === 'ok' ? Check : saved === 'failed' ? TriangleAlert : Save}
        label={saved === 'failed' ? 'Couldn’t save' : saved === 'ok' ? 'Saved' : 'Save'}
        side="bottom"
        active={saved === 'ok'}
        morph={saved === 'ok' ? 'save-ok' : saved === 'failed' ? 'save-failed' : 'save'}
        morphProgress={morphValues.save}
        morphExtra={rippleExtras.save ?? 0}
        {morphDir}
        data-reveal-key="save"
        onclick={openSaveMenu}
      />
      {#if desktop}
        <IconButton
          icon={ui.onTop ? PinOff : Pin}
          morph={ui.onTop ? 'onTop-active' : 'onTop'}
          morphProgress={morphValues.onTop}
          morphExtra={rippleExtras.onTop ?? 0}
          {morphDir}
          data-reveal-key="onTop"
          label={ui.onTop ? 'Stop keeping the window on top' : (ui.onTopNote ?? 'Keep the window on top')}
          kbd="A"
          side="bottom"
          active={ui.onTop}
          onclick={() => void setKeepOnTop(!ui.onTop)}
        />
      {/if}
      <IconButton
        icon={Keyboard}
        morph="shortcuts"
        morphProgress={morphValues.shortcuts}
        morphExtra={rippleExtras.shortcuts ?? 0}
        {morphDir}
        data-reveal-key="shortcuts"
        label="Keyboard shortcuts"
        kbd="?"
        side="bottom"
        onclick={() => (ui.shortcutsOpen = true)}
      />
      <IconButton
        icon={RectangleHorizontal}
        label={s?.isTheaterMode ? 'Leave theater mode' : 'Theater mode'}
        kbd="T"
        side="bottom"
        active={!!s?.isTheaterMode}
        morph="theater"
        morphProgress={morphValues.theater}
        morphExtra={rippleExtras.theater ?? 0}
        {morphDir}
        data-reveal-key="theater"
        onclick={() => s && session.setTheater(!s.isTheaterMode)}
      />
      <IconButton
        icon={fullscreen ? Minimize : Maximize}
        label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
        kbd="F"
        side="bottom"
        morph={fullscreen ? 'fullscreen-exit' : 'fullscreen'}
        morphProgress={morphValues.fullscreen}
        morphExtra={rippleExtras.fullscreen ?? 0}
        {morphDir}
        data-reveal-key="fullscreen"
        onclick={() => void toggleFullscreen()}
      />
    </div>
  </div>
</div>

<style>
  .reveal-glow {
    position: absolute;
    top: 0;
    left: 0;
    border-radius: 9999px;
    pointer-events: none;
    will-change: transform, opacity;
    background: radial-gradient(
      circle,
      rgb(255 255 255 / 0.14) 0%,
      rgb(255 255 255 / 0.06) 36%,
      rgb(255 255 255 / 0.02) 58%,
      transparent 72%
    );
    transition: opacity var(--duration-exit) var(--ease-morph);
  }

  /* Each control's icon glows in the accent colour as its name reveals (pointer position, keyboard focus) and while its state is on.
     :hover would miss it, because the reveal follows where the pointer is along the row, not which button it is over. */
  .reveal-row :global([data-reveal-key='lock']) { --g: var(--g-lock); }
  .reveal-row :global([data-reveal-key='layers']) { --g: var(--g-layers); }
  .reveal-row :global([data-reveal-key='save']) { --g: var(--g-save); }
  .reveal-row :global([data-reveal-key='onTop']) { --g: var(--g-onTop); }
  .reveal-row :global([data-reveal-key='shortcuts']) { --g: var(--g-shortcuts); }
  .reveal-row :global([data-reveal-key='theater']) { --g: var(--g-theater); }
  .reveal-row :global([data-reveal-key='fullscreen']) { --g: var(--g-fullscreen); }
  .reveal-row :global(button[aria-pressed='true']) { --on: 1; }
  .reveal-row :global(button svg) {
    --k: max(var(--g, 0), var(--on, 0));
    filter: drop-shadow(0 0 calc(var(--k) * 5px) color-mix(in srgb, var(--color-accent) calc(var(--k) * 65%), transparent));
  }
</style>
