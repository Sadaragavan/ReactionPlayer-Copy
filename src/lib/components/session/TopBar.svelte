<script lang="ts">
  /**
   * The top HUD bar, glued to the window edge with no gap. Home keeps its word on wide
   * windows, the active button on the right slides its name out in the label strip left of
   * the row, and the session's name turns into a field on double-click.
   * It fades with the rest of the HUD (see hud.svelte.ts) and, in theater mode,
   * floats over the picture instead of pushing it down.
   */
  import { Check, House, Keyboard, Lock, LockOpen, Maximize, Minimize, PanelRight, Pin, PinOff, RectangleHorizontal, Save, SlidersHorizontal, TriangleAlert } from '@lucide/svelte';
  import IconButton from '$lib/components/ui/IconButton.svelte';
  import { saveLayoutAsPreset, setKeepOnTop } from '$lib/engine/appActions';
  import { desktop } from '$lib/platform';
  import { playback } from '$lib/engine/playback.svelte';
  import { router } from '$lib/stores/router.svelte';
  import { session } from '$lib/stores/session.svelte';
  import { ui } from '$lib/stores/ui.svelte';
  import { isFullscreen, onFullscreenChange, toggleFullscreen } from '$lib/utils/fullscreen';
  import { onMount } from 'svelte';
  import { TOP_H } from './metrics';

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
  const revealLabels = $derived<Record<RevealKey, string>>({
    lock: locked ? 'Locked' : 'Unlocked',
    layers: 'Layers',
    save: 'Save',
    onTop: 'On top',
    shortcuts: 'Shortcuts',
    theater: 'Theater',
    fullscreen: 'Fullscreen'
  });
  let hoveredReveal = $state<RevealKey | null>(null);
  let focusedReveal = $state<RevealKey | null>(null);
  let lastReveal = $state('');
  const activeReveal = $derived(hoveredReveal ?? focusedReveal);
  const revealText = $derived(activeReveal ? revealLabels[activeReveal] : lastReveal);
  $effect(() => {
    if (activeReveal) lastReveal = revealLabels[activeReveal];
  });

  function revealKeyOf(target: EventTarget | null): RevealKey | null {
    if (!(target instanceof Element)) return null;
    const key = target.closest<HTMLElement>('[data-reveal-key]')?.dataset.revealKey;
    return key && key in revealLabels ? (key as RevealKey) : null;
  }
  function onRevealPointerOver(e: PointerEvent) {
    if (e.pointerType !== 'touch') hoveredReveal = revealKeyOf(e.target);
  }
  function onRevealPointerOut(e: PointerEvent) {
    if (e.pointerType !== 'touch') hoveredReveal = revealKeyOf(e.relatedTarget);
  }
  function onRevealFocusIn(e: FocusEvent) {
    const target = e.target;
    focusedReveal = target instanceof HTMLElement && target.matches(':focus-visible') ? revealKeyOf(target) : null;
  }
  function onRevealFocusOut() {
    focusedReveal = null;
  }

  onMount(() => {
    fullscreen = isFullscreen();
    return onFullscreenChange((on) => (fullscreen = on));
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

<div
  class="hud-bar absolute inset-x-0 top-0 z-40 flex items-center gap-0.5 border-b border-line px-1.5 {overlay ? 'bg-black/90' : 'bg-black'}"
  style="height:{TOP_H}px"
  data-show={visible}
  data-edge="top"
  role="toolbar"
  aria-label="Session"
  tabindex="-1"
  onpointerenter={() => onhover(true)}
  onpointerleave={() => onhover(false)}
  onpointerover={onRevealPointerOver}
  onpointerout={onRevealPointerOut}
  onfocusin={onRevealFocusIn}
  onfocusout={onRevealFocusOut}
>
  <IconButton icon={House} text="Home" label="Home" side="bottom" onclick={onhome} />
  <span class="mx-1 h-5 w-px bg-line"></span>

  {#if editing}
    <input
      class="input h-8 max-w-[320px] min-w-0 flex-1 text-[13.5px]"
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
      class="min-w-0 truncate rounded-md px-2.5 py-1 text-left text-[13.5px] text-fg-2 transition-colors hover:bg-hover hover:text-fg"
      title="Double-click to rename"
      ondblclick={startRename}
    >
      {s?.name ?? ''}
    </button>
  {/if}

  <span class="relative min-w-20 flex-1 self-stretch overflow-hidden">
    <span class="topbar-reveal" data-show={activeReveal !== null} aria-hidden="true">{revealText}</span>
  </span>

  <div class="flex shrink-0 items-center gap-0.5 [&>button]:size-[40px]">
    <IconButton
      icon={locked ? Lock : LockOpen}
      label={locked ? 'Viewports locked: click to unlock' : 'Lock viewports'}
      reveal={revealLabels.lock}
      data-reveal-key="lock"
      side="bottom"
      active={locked}
      onclick={() => session.toggleLocked()}
    />
    <IconButton icon={PanelRight} label="Layers" reveal={revealLabels.layers} data-reveal-key="layers" kbd="Ctrl L" side="bottom" active={panelOpen} onclick={ontogglepanel} />
    <span class="mx-1 h-5 w-px bg-line"></span>
    <IconButton
      icon={saved === 'ok' ? Check : saved === 'failed' ? TriangleAlert : Save}
      label={saved === 'failed' ? 'Couldn’t save' : saved === 'ok' ? 'Saved' : 'Save'}
      reveal={revealLabels.save}
      data-reveal-key="save"
      side="bottom"
      active={saved === 'ok'}
      onclick={openSaveMenu}
    />
    {#if desktop}
      <IconButton
        icon={ui.onTop ? PinOff : Pin}
        label={ui.onTop ? 'Stop keeping the window on top' : (ui.onTopNote ?? 'Keep the window on top')}
        reveal={revealLabels.onTop}
        data-reveal-key="onTop"
        kbd="A"
        side="bottom"
        active={ui.onTop}
        onclick={() => void setKeepOnTop(!ui.onTop)}
      />
    {/if}
    <IconButton icon={Keyboard} label="Keyboard shortcuts" reveal={revealLabels.shortcuts} data-reveal-key="shortcuts" kbd="?" side="bottom" onclick={() => (ui.shortcutsOpen = true)} />
    <IconButton
      icon={RectangleHorizontal}
      label={s?.isTheaterMode ? 'Leave theater mode' : 'Theater mode'}
      kbd="T"
      side="bottom"
      active={!!s?.isTheaterMode}
      reveal={revealLabels.theater}
      data-reveal-key="theater"
      onclick={() => s && session.setTheater(!s.isTheaterMode)}
    />
    <IconButton
      icon={fullscreen ? Minimize : Maximize}
      label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
      kbd="F"
      side="bottom"
      reveal={revealLabels.fullscreen}
      data-reveal-key="fullscreen"
      onclick={() => void toggleFullscreen()}
    />
  </div>
</div>

<style>
  /* The name emerges from the right edge of the strip, next to the button row, without resizing any button. */
  .topbar-reveal {
    position: absolute;
    inset-block: 0;
    right: 0;
    display: flex;
    align-items: center;
    padding-right: 0.625rem;
    color: var(--color-fg);
    font-size: 12.5px;
    line-height: 1;
    white-space: nowrap;
    pointer-events: none;
    opacity: 0;
    transform: translateX(100%);
    transition:
      opacity var(--duration-exit) var(--ease-exit),
      transform var(--duration-exit) var(--ease-exit);
  }
  .topbar-reveal[data-show='true'] {
    opacity: 1;
    transform: none;
    transition-timing-function: var(--ease-enter);
    transition-duration: var(--duration-enter);
  }
</style>
