<script lang="ts">
  import { Volume2, VolumeX } from '@lucide/svelte';
  import IconButton from '$lib/components/ui/IconButton.svelte';
  import Slider from '$lib/components/ui/Slider.svelte';
  import { session } from '$lib/stores/session.svelte';
  import type { SessionVideo } from '$lib/types';

  let { video, label, showLabel = false, kbd }: { video: SessionVideo; label: string; showLabel?: boolean; kbd?: string } = $props();
</script>

<div class="flex min-w-0 items-center" role="group" aria-label="{label} audio">
  <IconButton
    size="sm"
    icon={video.muted || video.volume === 0 ? VolumeX : Volume2}
    label="{video.muted ? 'Unmute' : 'Mute'} {label}"
    {kbd}
    onclick={() => session.toggleMute(video.id)}
  />
  {#if showLabel}<span class="mr-2 shrink-0 text-[11px] text-fg-2">{label}</span>{/if}
  <Slider class="min-w-[24px]" tone="plain" thumb="hover" label="{label} volume" value={video.muted ? 0 : video.volume} oninput={(volume) => session.setVolume(video.id, volume)} />
</div>
