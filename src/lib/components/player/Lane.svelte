<script lang="ts">
  /**
   * One video's own transport, shown while the timelines are *unlinked*:
   * play, a private scrubber, frame steps and a private volume. The offset read-out
   * is how far this playhead sits from the master's — exactly the number that
   * becomes `offsetMs` the moment the transport is linked.
   */
  import { ChevronLeft, ChevronRight, Pause, Play } from '@lucide/svelte';
  import SourceSwitch from '$lib/components/session/SourceSwitch.svelte';
  import IconButton from '$lib/components/ui/IconButton.svelte';
  import { playback } from '$lib/engine/playback.svelte';
  import { layerLabel } from '$lib/engine/sessionFactory';
  import { session } from '$lib/stores/session.svelte';
  import { settings } from '$lib/stores/settings.svelte';
  import { ui } from '$lib/stores/ui.svelte';
  import type { SessionVideo } from '$lib/types';
  import { DRIFT_WARN_MS } from '$lib/constants';
  import { driftSeverity } from '$lib/engine/drift';
  import { formatSignedSeconds, formatTime } from '$lib/utils/format';
  import Scrubber from './Scrubber.svelte';
  import { videoMenu } from './menus';
  import LayerVolume from './LayerVolume.svelte';

  let { video, ongototime }: { video: SessionVideo; ongototime: () => void } = $props();

  const label = $derived(layerLabel(video, session.current?.videos ?? []));
  const role = $derived(label.toLowerCase());
  const time = $derived(playback.times[video.id] ?? video.currentTime);
  const running = $derived(!!playback.running[video.id]);
  const isMaster = $derived(session.current?.masterId === video.id);
  /** Offset from the master, locked in while both run (it follows the playheads while either is paused), and the drift since. */
  const sync = $derived(playback.sync[video.id]);
  const severity = $derived(driftSeverity(sync?.drift, DRIFT_WARN_MS));

  /** Scrubbing pauses the video and resumes it afterwards, like any player. */
  let resume = false;
  function onscrub(active: boolean) {
    const el = playback.element(video.id);
    if (!el) return;
    if (active) {
      resume = !el.paused;
      el.pause();
    } else if (resume) {
      resume = false;
      void el.play().catch(() => {});
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="flex h-[var(--lane)] items-center gap-1 px-3"
  role="group"
  aria-label="{role} video"
  oncontextmenu={(e) => (e.preventDefault(), ui.openMenu(e.clientX, e.clientY, videoMenu(video.id)))}
>
  <IconButton
    size="sm"
    icon={running ? Pause : Play}
    label="{running ? 'Pause' : 'Play'} {role}"
    class={video.role === 'source' ? 'text-accent' : ''}
    onclick={() => { session.activate(video.id); playback.toggleVideo(video.id); }}
  />
  <span class="w-14 shrink-0 truncate text-[11px] text-fg-2" title={video.title}>{label}</span>

  <Scrubber
    class="mx-1 min-w-0 flex-1"
    label="{role} position"
    value={video.duration > 0 ? time / video.duration : 0}
    fill={video.role === 'source' ? 'accent' : 'white'}
    disabled={video.duration <= 0}
    format={(p) => formatTime(p * video.duration, true)}
    onseek={(p) => { session.activate(video.id); playback.seekVideo(video.id, p * video.duration); }}
    {onscrub}
    onstep={(dir, fine) => (fine ? void playback.step(dir, video.id) : playback.seekVideo(video.id, time + dir * settings.playback.seekStepSec))}
  />

  <button type="button" class="num h-8 w-[92px] shrink-0 text-right text-[12.5px] text-fg-2 hover:text-accent max-md:w-[64px]" title="Go to a time (Ctrl+T)" aria-label="Go to a time in {role} (Ctrl+T)" onclick={ongototime}>{formatTime(time, true)}</button>

  <span
    class="num flex w-[150px] shrink-0 items-baseline justify-end text-[12px] max-md:hidden"
    title={isMaster ? '' : 'Time difference from the master, locked in once both videos play, then how far they have drifted from it.'}
  >
    {#if !isMaster && sync}
      <span class="text-accent">{formatSignedSeconds(sync.base)}</span>
      {#if sync.drift !== null}
        <span
          class="text-fg-3 transition-colors duration-200"
          style:color={severity > 0 ? `color-mix(in oklab, var(--color-danger) ${Math.round(severity * 100)}%, var(--color-fg-3))` : undefined}
        >{formatSignedSeconds(sync.drift)}</span>
      {/if}
    {/if}
  </span>

  {#if video.role === 'source'}<SourceSwitch />{/if}

  <div class="flex shrink-0 max-md:hidden">
    <IconButton size="sm" icon={ChevronLeft} label="Back one frame ({role})" onclick={() => void playback.step(-1, video.id)} />
    <IconButton size="sm" icon={ChevronRight} label="Forward one frame ({role})" onclick={() => void playback.step(1, video.id)} />

  </div>

  <div class="w-[132px] shrink-0 max-md:hidden">
    <LayerVolume {video} {label} />
  </div>
</div>
