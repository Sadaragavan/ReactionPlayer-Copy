<script lang="ts">
  /**
   * The top HUD bar, glued to the window edge with no gap. Home keeps its word on wide
   * windows, the buttons on the right slide their names out beside their icons around a
   * fixed row centre, and the session's name turns into a field on double-click.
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
  // Keep in step with the top-right controls below: the two groups must have the same count.
  const controlSlots = $derived(Array.from({ length: desktop ? 7 : 6 }, (_, i) => i));
  let fullscreen = $state(false);
  let editing = $state(false);
  let draft = $state('');

  type RevealKey = 'lock' | 'layers' | 'save' | 'onTop' | 'shortcuts' | 'theater' | 'fullscreen';
  const revealKeys = new Set<RevealKey>(['lock', 'layers', 'save', 'onTop', 'shortcuts', 'theater', 'fullscreen']);
  let pointerReveal = $state<RevealKey | null>(null);
  let focusedReveal = $state<RevealKey | null>(null);
  const activeReveal = $derived(pointerReveal ?? focusedReveal);

  function revealKeyOf(target: EventTarget | null): RevealKey | null {
    if (!(target instanceof Element)) return null;
    const key = target.closest<HTMLElement>('[data-reveal-key]')?.dataset.revealKey;
    return key && revealKeys.has(key as RevealKey) ? (key as RevealKey) : null;
  }

  /**
   * Keep the last name open while the pointer crosses the gaps in the control row, so
   * entering the next control crossfades from one name to the other instead of blinking.
   */
  function onRevealPointer(e: PointerEvent) {
    if (e.pointerType === 'touch') return;
    const key = revealKeyOf(e.target);
    if (key) {
      pointerReveal = key;
      return;
    }
    if (!pointerReveal || !(e.currentTarget instanceof Element)) return;
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    for (const button of e.currentTarget.querySelectorAll<HTMLElement>('[data-reveal-key]')) {
      const r = button.getBoundingClientRect();
      left = Math.min(left, r.left);
      right = Math.max(right, r.right);
      top = Math.min(top, r.top);
      bottom = Math.max(bottom, r.bottom);
    }
    const inRow = e.clientX >= left && e.clientX <= right && e.clientY >= top && e.clientY <= bottom;
    if (!inRow) pointerReveal = null;
  }

  function onRevealFocusIn(e: FocusEvent) {
    const target = e.target;
    focusedReveal = target instanceof HTMLElement && target.matches(':focus-visible') ? revealKeyOf(target) : null;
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
  class="hud-bar absolute inset-x-0 top-0 z-40 flex items-center gap-0.5 border-b border-line pr-12 pl-1.5 {overlay ? 'bg-black/90' : 'bg-black'}"
  style="height:{TOP_H}px"
  data-show={visible}
  data-edge="top"
  role="toolbar"
  aria-label="Session"
  tabindex="-1"
  onpointerenter={() => onhover(true)}
  onpointerleave={() => {
    pointerReveal = null;
    onhover(false);
  }}
  onpointerover={onRevealPointer}
  onpointermove={onRevealPointer}
  onfocusin={onRevealFocusIn}
  onfocusout={() => (focusedReveal = null)}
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

  <span class="min-w-0 flex-1"></span>

  <div class="relative shrink-0">
    <!-- Holds the row at its resting width so a revealed name grows out to both sides. -->
    <div class="invisible flex items-center gap-2.5" aria-hidden="true">
      {#each controlSlots as slot (slot)}
        <span class="h-[40px] w-[40px]"></span>
      {/each}
    </div>
    <div class="absolute inset-0 flex items-center justify-center gap-2.5 [&>button]:h-[40px] [&>button]:min-w-[40px]">
      <IconButton
        icon={locked ? Lock : LockOpen}
        label={locked ? 'Viewports locked: click to unlock' : 'Lock viewports'}
        side="bottom"
        reveal={locked ? 'Locked' : 'Unlocked'}
        revealOpen={activeReveal === 'lock'}
        data-reveal-key="lock"
        active={locked}
        onclick={() => session.toggleLocked()}
      />
      <IconButton
        icon={PanelRight}
        reveal="Layers"
        revealOpen={activeReveal === 'layers'}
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
        reveal="Save"
        revealOpen={activeReveal === 'save'}
        data-reveal-key="save"
        onclick={openSaveMenu}
      />
      {#if desktop}
        <IconButton
          icon={ui.onTop ? PinOff : Pin}
          reveal="On top"
          revealOpen={activeReveal === 'onTop'}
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
        reveal="Shortcuts"
        revealOpen={activeReveal === 'shortcuts'}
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
        reveal="Theater"
        revealOpen={activeReveal === 'theater'}
        data-reveal-key="theater"
        onclick={() => s && session.setTheater(!s.isTheaterMode)}
      />
      <IconButton
        icon={fullscreen ? Minimize : Maximize}
        label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
        kbd="F"
        side="bottom"
        reveal="Fullscreen"
        revealOpen={activeReveal === 'fullscreen'}
        data-reveal-key="fullscreen"
        onclick={() => void toggleFullscreen()}
      />
    </div>
  </div>
</div>
