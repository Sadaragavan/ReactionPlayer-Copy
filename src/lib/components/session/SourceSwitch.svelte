<script lang="ts">
  /** Previous, which source is on screen (opens the list), and Next. Shown only for a playlist. */
  import { ChevronUp, SkipBack, SkipForward } from '@lucide/svelte';
  import IconButton from '$lib/components/ui/IconButton.svelte';
  import { playback } from '$lib/engine/playback.svelte';
  import { session } from '$lib/stores/session.svelte';
  import { ui } from '$lib/stores/ui.svelte';

  const v = $derived(session.sourceVideo);
  const items = $derived(v?.sources ?? []);
  const i = $derived(v?.sourceIndex ?? 0);

  function list(e: MouseEvent & { currentTarget: HTMLElement }) {
    ui.openMenuAt(
      e.currentTarget,
      items.map((it, n) => ({ id: it.id, label: `${n + 1}. ${it.title}`, checked: n === i, onSelect: () => playback.openSource(n) })),
      true
    );
  }
</script>

{#if items.length > 1}
  <div class="flex shrink-0 items-center rounded-md border border-line" role="group" aria-label="Source">
    <IconButton size="sm" icon={SkipBack} label="Previous source" kbd="P" onclick={() => playback.previousSource()} />
    <button type="button" class="num flex h-8 items-center gap-1 px-2 text-[12.5px] whitespace-nowrap text-fg hover:bg-hover" title={items[i]?.title} onclick={list}>
      <span class="max-lg:hidden">Source</span> {i + 1} of {items.length}
      <ChevronUp size={13} aria-hidden="true" />
    </button>
    <IconButton size="sm" icon={SkipForward} label={v?.waiting ? 'Start this source' : 'Next source'} kbd="N" active={!!v?.waiting} disabled={!v?.waiting && i === items.length - 1} onclick={() => playback.nextSource()} />
  </div>
{/if}
