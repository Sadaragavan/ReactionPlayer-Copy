<script lang="ts">
  import { ChevronLeft, ChevronRight } from '@lucide/svelte';
  import IconButton from '$lib/components/ui/IconButton.svelte';
  import { SYNC_NUDGE_MS } from '$lib/constants';
  import { playback } from '$lib/engine/playback.svelte';
  import { session } from '$lib/stores/session.svelte';
  import { formatOffset } from '$lib/utils/format';
  import { layerLabel } from '$lib/engine/sessionFactory';

  const layer = $derived(session.syncTarget);
  const label = $derived(layer ? layerLabel(layer, session.current?.videos ?? []) : '');
</script>

{#if layer}
  <div class="flex shrink-0 items-center border-l border-line px-1" role="group" aria-label="{label} sync offset">
    <IconButton size="sm" icon={ChevronLeft} label="Decrease {label} sync offset" kbd="J" onclick={() => playback.nudgeOffset(layer.id, -SYNC_NUDGE_MS)} />
    <div class="grid min-w-[4.25rem] justify-items-center leading-none" title={layer.title}>
      <span class="text-[10px] text-fg-2">{label} sync</span>
      <output class="num mt-0.5 text-[11px] text-accent">{formatOffset(layer.offsetMs)}</output>
    </div>
    <IconButton size="sm" icon={ChevronRight} label="Increase {label} sync offset" kbd="K" onclick={() => playback.nudgeOffset(layer.id, SYNC_NUDGE_MS)} />
  </div>
{/if}
