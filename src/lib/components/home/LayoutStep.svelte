<script lang="ts">
  /**
   * Step 2 of New Session: the three primary layouts, a collapsible horizontally
   * scrollable strip of presets with hover-revealing names, canvas shape, and
   * timeline linking. Picking a preset locks the viewports where it puts them.
   */
  import { ChevronDown } from '@lucide/svelte';
  import { CANVAS_ASPECTS } from '$lib/constants';
  import { buildLayout } from '$lib/engine/layouts';
  import { presets } from '$lib/stores/presets.svelte';
  import type { CanvasAspect, LayoutType, Preset } from '$lib/types';
  import LayoutPreview from '../ui/LayoutPreview.svelte';
  import Segmented from '../ui/Segmented.svelte';
  import Switch from '../ui/Switch.svelte';

  type Basic = Exclude<LayoutType, 'custom'>;

  interface Props {
    /** How many videos the session will have (2–4). */
    count: number;
    layout: Basic;
    preset: Preset | null;
    canvas: CanvasAspect;
    linked: boolean;
    name: string;
    placeholder: string;
  }

  let {
    count,
    layout = $bindable(),
    preset = $bindable(),
    canvas = $bindable(),
    linked = $bindable(),
    name = $bindable(),
    placeholder
  }: Props = $props();

  const ratio = $derived(CANVAS_ASPECTS.find((a) => a.value === canvas)?.ratio ?? 16 / 9);
  const layouts = $derived<{ value: Basic; label: string }[]>([
    { value: 'split', label: 'Side by side' },
    { value: 'grid', label: count > 2 ? 'Grid' : 'Stacked' },
    { value: 'pip', label: 'Corner' }
  ]);
  const shapes = CANVAS_ASPECTS.map((a) => ({ value: a.value, label: a.value === 'fill' ? 'Fill' : a.value }));
  const choices = $derived(presets.forCount(count).filter((p) => p.slots.length === count || !p.builtIn));
  let presetsOpen = $state(false);
</script>

<div class="space-y-6">
  <section aria-label="Layout">
    <div class="grid grid-cols-3 gap-3">
      {#each layouts as l (l.value)}
        {@const on = !preset && layout === l.value}
        <button
          type="button"
          aria-pressed={on}
          class="border p-2.5 text-left transition-colors {on ? 'border-accent' : 'border-line hover:border-fg-3'}"
          onclick={() => {
            layout = l.value;
            preset = null;
          }}
        >
          <LayoutPreview slots={buildLayout(l.value, count)} {ratio} />
          <span class="mt-2 block text-[13px] {on ? 'text-fg' : 'text-fg-2'}">{l.label}</span>
        </button>
      {/each}
    </div>

    {#if choices.length}
      <div class="mt-4">
        <button
          type="button"
          aria-expanded={presetsOpen}
          class="flex w-full items-center justify-between gap-3 border border-line px-3 py-2 text-left text-[13px] text-fg-2 transition-colors hover:border-fg-3 hover:text-fg"
          onclick={() => (presetsOpen = !presetsOpen)}
        >
          <span class="flex min-w-0 items-center gap-2">
            <span>Presets</span>
            <span class="num text-[12px] text-fg-3">{choices.length}</span>
            {#if preset}
              <span class="truncate text-[12px] text-accent">{preset.name}</span>
            {/if}
          </span>
          <ChevronDown
            size={15}
            strokeWidth={1.8}
            class="shrink-0 text-fg-3 transition-transform duration-150 {presetsOpen ? 'rotate-180' : ''}"
          />
        </button>

        {#if presetsOpen}
          <div class="mt-2.5">
            <p class="mb-2 text-[12px] text-fg-3">Viewports from a preset begin locked.</p>
            <div class="flex gap-2.5 overflow-x-auto pb-1.5">
              {#each choices as p (p.id)}
                {@const on = preset?.id === p.id}
                <button
                  type="button"
                  aria-pressed={on}
                  aria-label={p.name}
                  title={p.name}
                  class="preset-tile relative w-40 shrink-0 overflow-hidden border bg-black text-left transition-colors {on ? 'border-accent' : 'border-line hover:border-fg-3'}"
                  onclick={() => {
                    preset = on ? null : p;
                    // A preset only lines up on the canvas shape it was made on.
                    if (!on && p.canvasAspect) canvas = p.canvasAspect;
                  }}
                >
                  {#if p.thumbnail}
                    <img src={p.thumbnail} alt="" class="block w-full object-contain" style="aspect-ratio:{ratio}" draggable="false" />
                  {:else}
                    <LayoutPreview slots={p.slots} {ratio} class="border-0" />
                  {/if}
                  <span
                    class="tile-caption pointer-events-none absolute inset-x-0 bottom-0 truncate border-t border-line bg-black/90 px-2 py-1 text-[12px] {on ? 'text-accent' : 'text-fg'}"
                    aria-hidden="true"
                  >
                    {p.name}
                  </span>
                </button>
              {/each}
            </div>
          </div>
        {/if}
      </div>
    {/if}
  </section>

  <section class="space-y-5 border-t border-line pt-5">
    <div class="flex items-center justify-between gap-4">
      <span class="text-[13.5px]">Canvas shape</span>
      <Segmented size="sm" label="Canvas shape" options={shapes} value={canvas} onchange={(v) => (canvas = v)} />
    </div>

    <div class="flex items-center justify-between gap-6">
      <div>
        <span class="block text-[13.5px]">Link the timelines</span>
        <span class="block text-[12.5px] text-fg-3">Play and scrub everything as one video. Off lets you line each one up by eye first.</span>
      </div>
      <Switch label="Link the timelines" bind:checked={linked} />
    </div>

    <label class="block">
      <span class="mb-1.5 block text-[13.5px]">Name</span>
      <input class="input" bind:value={name} {placeholder} maxlength="80" />
    </label>
  </section>
</div>

<style>
  .tile-caption {
    opacity: 0;
    transform: translateY(4px);
    transition:
      opacity var(--duration-exit) var(--ease-exit),
      transform var(--duration-exit) var(--ease-exit);
  }
  .preset-tile:hover .tile-caption,
  .preset-tile:focus-visible .tile-caption,
  .preset-tile[aria-pressed='true'] .tile-caption {
    opacity: 1;
    transform: none;
    transition:
      opacity var(--duration-enter) var(--ease-enter),
      transform var(--duration-enter) var(--ease-enter);
  }
</style>
