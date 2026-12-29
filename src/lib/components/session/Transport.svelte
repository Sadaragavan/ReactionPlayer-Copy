<script lang="ts">
  import { untrack } from 'svelte';
  /**
   * The bottom dock, glued to the window edge with no gap.
   *
   *   Unlinked  one lane per video — own play button, scrubber, volume — so
   *             offsets can be dialled in by eye, frame by frame.
   *   Linked    the lanes slide up into each other and fuse into one master bar
   *             that drives every stream as if it were a single video.
   *
   * The morph is plain CSS: every lane is absolutely positioned and parked at
   * `translateY(index × lane)`; linking sets that to 0 and fades the lanes out
   * while the master bar fades in, and the dock's own height eases down by the
   * same amount (the stage's inset follows with the same timing).
   * Link stays put in the top row of the rail so it can be toggled back and
   * forth without moving the pointer.
   */
  import { Link, Unlink } from '@lucide/svelte';
  import IconButton from '$lib/components/ui/IconButton.svelte';
  import { playback } from '$lib/engine/playback.svelte';
  import { session } from '$lib/stores/session.svelte';
  import { layerLabel } from '$lib/engine/sessionFactory';
  import { formatTime, parseTime } from '$lib/utils/format';
  import LayerVolume from '../player/LayerVolume.svelte';
  import type { ID } from '$lib/types';
  import Lane from '../player/Lane.svelte';
  import MasterLane from './MasterLane.svelte';
  import SyncOffset from './SyncOffset.svelte';
  import { LANE_H, dockHeight, laneCount } from './metrics';

  interface Props {
    visible: boolean;
    /** Over the video (theater mode): translucent instead of solid. */
    overlay?: boolean;
    onhover: (on: boolean) => void;
    timeTarget: { id: ID | null } | null;
    ongototime: (id?: ID) => void;
    onclosetime: () => void;
  }
  let { visible, overlay = false, onhover, timeTarget, ongototime, onclosetime }: Props = $props();

  const s = $derived(session.current);
  const linked = $derived(!!s?.isLinked);
  const videos = $derived(s?.videos ?? []);
  const height = $derived(dockHeight(laneCount(videos.length, linked)));

  let timeText = $state('');
  let timeInput: HTMLInputElement | undefined = $state();
  const seekTime = $derived(parseTime(timeText));

  $effect(() => {
    if (!timeTarget || !timeInput) return;
    const input = timeInput;
    const id = timeTarget.id;
    const position = untrack(() => id ? playback.element(id)?.currentTime ?? 0 : playback.clock - playback.range.start);
    timeText = formatTime(position, true);
    input.focus();
    input.select();
  });

  function submitTime(event: SubmitEvent) {
    event.preventDefault();
    if (!timeTarget || seekTime === null) return;
    if (timeTarget.id) playback.seekVideo(timeTarget.id, seekTime);
    else playback.seek(playback.range.start + seekTime);
    onclosetime();
  }
</script>

<div
  class="dock hud-bar absolute inset-x-0 bottom-0 z-40 overflow-hidden border-t border-line {overlay ? 'bg-black/90' : 'bg-black'}"
  data-show={visible}
  data-edge="bottom"
  data-linked={linked}
  style="--h:{height}px;--lane:{LANE_H}px"
  role="toolbar"
  aria-label="Transport"
  tabindex="-1"
  onpointerenter={() => onhover(true)}
  onpointerleave={() => onhover(false)}
>
  <div class="flex h-full">
    {#if videos.length > 1}<div class="w-[4.5rem] shrink-0 border-r border-line lg:w-28">
      <div class="grid h-[var(--lane)] place-items-center">
        <IconButton
          size="sm"
          icon={linked ? Link : Unlink}
          label={linked ? 'Unlink timelines' : 'Link timelines'}
          kbd="L"
          text={linked ? 'Linked' : 'Unlinked'}
          side="right"
          active={linked}
          onclick={() => { onclosetime(); playback.setLinked(!linked); }}
        />
      </div>
      <div class="rail-play grid h-[var(--lane)] place-items-center" inert={linked}>
        <button type="button" class="h-7 border border-line px-1.5 text-[11px] text-fg-2 hover:bg-hover hover:text-fg" onclick={() => playback.toggle()}>
          {playback.anyRunning ? 'Pause all' : 'Play all'}
        </button>
      </div>
    </div>{/if}

    <div class="relative min-w-0 flex-1 overflow-hidden">
      {#each videos as v, i (v.id)}
        <div class="lane" style="--i:{i}" inert={linked || !!timeTarget}><Lane video={v} ongototime={() => ongototime(v.id)} /></div>
      {/each}
      <div class="master" inert={!linked || !!timeTarget}>
        <MasterLane {ongototime} />
        {#if videos.length > 1}
          <div class="flex h-[var(--lane)] items-center border-t border-line" aria-label="Linked audio and sync" role="group">
            <div class="flex h-full min-w-0 flex-1 items-center overflow-x-auto px-2">
            {#each videos as video (video.id)}
              <div class="min-w-[6.75rem] flex-1 pr-2 lg:max-w-56">
                <LayerVolume {video} label={layerLabel(video, videos)} showLabel kbd={video.id === s?.masterId ? 'M' : undefined} />
              </div>
            {/each}
            </div>
            <SyncOffset />
          </div>
        {/if}
      </div>
      {#if timeTarget}
        <form class="absolute inset-0 z-10 flex items-center gap-2 bg-black px-3 text-[12px]" onsubmit={submitTime}>
          <label class="shrink-0" for="go-to-time">Go to a time</label>
          <input id="go-to-time" class="input num h-7 w-32 min-w-0" bind:this={timeInput} bind:value={timeText} placeholder="h:mm:ss" aria-invalid={seekTime === null} />
          <button type="submit" class="h-7 border border-line px-2 text-accent disabled:opacity-40" disabled={seekTime === null}>Go</button>
          <button type="button" class="h-7 px-2 text-fg-2 hover:text-fg" onclick={onclosetime}>Cancel</button>
        </form>
      {/if}
    </div>
  </div>
</div>

<style>
  .dock {
    --dock-morph: 380ms var(--ease-morph);
    height: var(--h);
    transition:
      height var(--dock-morph),
      opacity var(--hud-duration) var(--hud-ease),
      transform var(--hud-duration) var(--hud-ease),
      visibility 0s linear var(--hud-visibility-delay);
  }

  /* Unlinked: each lane rests on its own row. */
  .lane {
    position: absolute;
    inset-inline: 0;
    top: 0;
    height: var(--lane);
    transform: translateY(calc(var(--i) * var(--lane)));
    transition:
      transform var(--dock-morph),
      opacity var(--dock-morph);
  }
  /* Linked: every lane slides onto the first row and fades as the master bar fades in. */
  .dock[data-linked='true'] .lane {
    transform: translateY(0);
    opacity: 0;
  }

  .master {
    position: absolute;
    inset-inline: 0;
    top: 0;
    height: var(--lane);
    opacity: 0;
    transition: opacity var(--dock-morph);
  }
  .dock[data-linked='true'] .master {
    opacity: 1;
  }

  .rail-play {
    transition: opacity var(--dock-morph);
  }
  .dock[data-linked='true'] .rail-play {
    opacity: 0;
  }
</style>
