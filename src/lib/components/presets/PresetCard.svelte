<script lang="ts">
  /**
   * One preset in the library: how it lays out the canvas, how many videos it
   * needs, and what you can do with it. Standard presets are read-only, so
   * their edit button makes a copy to work on; your own presets edit in place.
   */
  import { Copy, Film, Pencil, Play, Trash2 } from '@lucide/svelte';
  import { CANVAS_ASPECTS } from '$lib/constants';
  import { canvasRatio } from '$lib/engine/capture';
  import type { Preset } from '$lib/types';
  import { plural, timeAgo } from '$lib/utils/format';
  import Button from '../ui/Button.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import LayoutPreview from '../ui/LayoutPreview.svelte';

  interface Props {
    preset: Preset;
    onuse: () => void;
    onedit: () => void;
    /** Only your own presets can be deleted. */
    ondelete?: () => void;
  }

  let { preset: p, onuse, onedit, ondelete }: Props = $props();

  const ratio = $derived(canvasRatio(p.canvasAspect ?? '16:9'));
  const shape = $derived(p.canvasAspect ? CANVAS_ASPECTS.find((a) => a.value === p.canvasAspect)?.label : 'Fits any canvas shape');
</script>

<article class="group flex flex-col border border-line transition-colors duration-150 hover:border-line-strong">
  <button
    type="button"
    class="relative block aspect-video w-full overflow-hidden border-b border-line bg-black text-left"
    aria-label="Use {p.name}"
    title={p.name}
    onclick={onuse}
  >
    <span class="absolute inset-0 grid place-items-center" style="container-type:size">
      {#if p.thumbnail}
        <img src={p.thumbnail} alt="" class="size-full object-contain" draggable="false" />
      {:else}
        <span class="block" style="width:min(86cqw, calc(86cqh * {ratio}))">
          <LayoutPreview slots={p.slots} {ratio} />
        </span>
      {/if}
    </span>

    <span
      class="reveal-caption pointer-events-none absolute inset-x-0 bottom-0 border-t border-line bg-black/90 px-3 py-2"
      aria-hidden="true"
    >
      <span class="block truncate text-[13.5px] font-semibold text-fg">{p.name}</span>
      <span class="mt-0.5 flex items-center justify-between gap-2 text-[11.5px] text-fg-2">
        <span class="flex min-w-0 items-center gap-2.5">
          <span class="flex shrink-0 items-center gap-1"><Film size={12} strokeWidth={1.8} />{plural(p.slots.length, 'video')}</span>
          <span class="truncate">{shape}</span>
        </span>
        {#if !p.builtIn}<span class="shrink-0 text-fg-3">{timeAgo(p.updatedAt)}</span>{/if}
      </span>
    </span>
  </button>

  <div class="flex items-center gap-0.5 px-2.5 py-2">
    <Button size="sm" variant="secondary" class="mr-auto" onclick={onuse}>
      <Play size={13} strokeWidth={2} fill="currentColor" class="text-accent" />Use
    </Button>
    <IconButton size="sm" icon={p.builtIn ? Copy : Pencil} label={p.builtIn ? 'Make a copy to edit' : 'Edit'} onclick={onedit} />
    {#if ondelete}
      <IconButton size="sm" icon={Trash2} label="Delete" class="hover:!text-danger" onclick={ondelete} />
    {/if}
  </div>
</article>

<style>
  .reveal-caption {
    opacity: 0;
    transform: translateY(6px);
    transition:
      opacity var(--duration-exit) var(--ease-exit),
      transform var(--duration-exit) var(--ease-exit);
  }
  article:hover .reveal-caption,
  article:focus-within .reveal-caption {
    opacity: 1;
    transform: none;
    transition:
      opacity var(--duration-enter) var(--ease-enter),
      transform var(--duration-enter) var(--ease-enter);
  }
</style>
