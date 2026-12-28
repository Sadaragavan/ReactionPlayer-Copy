<script lang="ts">
  /**
   * One video on the black canvas, drawn only: the Stage handles the pointer.
   *
   * The outer box carries the eight resize grips of the selected layer (they are
   * the one part that takes the pointer). The inner box clips the picture
   * (`overflow: hidden`), which is what makes a crop pixel-true, and it alone takes
   * the layer's opacity so the grips stay solid. A hidden layer keeps playing, in
   * sync, at zero opacity: the video stays composited, so its frames keep coming.
   */
  import { FilePlus2, Film, Layers, Lock, TriangleAlert, UserRound, Volume2 } from '@lucide/svelte';
  import { playableUrl } from '$lib/engine/demo';
  import { pickVideoFiles } from '$lib/engine/media';
  import { desktop } from '$lib/platform';
  import { playback } from '$lib/engine/playback.svelte';
  import { audioProxy } from '$lib/engine/audioProxy.svelte';
  import { videoProxy } from '$lib/engine/videoProxy.svelte';
  import { mediaTracks, videoCodecName } from '$lib/engine/mediaTracks.svelte';
  import { subtitles } from '$lib/engine/subtitles.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import { session } from '$lib/stores/session.svelte';
  import { settings } from '$lib/stores/settings.svelte';
  import type { ID, IconComponent, SessionVideo, VideoRole } from '$lib/types';
  import { HANDLES, rectToStyle, videoPlacement } from '$lib/utils/geometry';
  import SubtitleOverlay from './SubtitleOverlay.svelte';

  interface Props {
    video: SessionVideo;
    /** The CSS stacking value for this layer: its rank in the stack, spaced out so overlays can sit between layers. */
    z: number;
  }

  let { video, z }: Props = $props();

  const ROLE_ICON: Record<VideoRole, IconComponent> = { source: Film, reaction: UserRound, extra: Layers };

  const Icon = $derived(ROLE_ICON[video.role]);
  const t = $derived(session.current?.alignment.coordinates[video.id]);
  const locked = $derived(session.isLocked);
  const selected = $derived(!locked && session.selectedId === video.id);
  const isMaster = $derived(session.current?.masterId === video.id);
  /** Unlinked, the keyboard acts on this clip. */
  const active = $derived(!!session.current && !session.current.isLinked && session.activeVideo?.id === video.id);
  const failed = $derived(!!playback.failed[video.id]);

  /** Compositing hint from Preferences: `on` always promotes the layer to the GPU, `auto` only while something plays. */
  const gpu = $derived(
    settings.playback.hardwareAcceleration === 'on' || (settings.playback.hardwareAcceleration === 'auto' && playback.anyRunning)
  );

  // `session.missing` is reactive, the file registry behind `playableUrl` is not: reading it keeps the URL fresh after a relink.
  /** The local file this layer plays on the desktop: the one an H.264 copy can stand in for. */
  const path = $derived(desktop ? video.filePath : undefined);
  const converted = $derived(path ? videoProxy.urls[path] : undefined);
  const src = $derived.by(() => {
    void session.missing;
    return converted ?? playableUrl({ id: session.mediaIdOf(video), kind: video.kind, url: video.url });
  });
  const needsFile = $derived(video.kind === 'file' && !src);
  const codec = $derived(videoCodecName(mediaTracks.probes[session.mediaIdOf(video)]?.videoCodec));
  const hevc = $derived(codec.startsWith('HEVC'));
  const conversion = $derived(path ? videoProxy.status[path] : undefined);
  const converting = $derived(!!conversion && !conversion.error);
  /** Whether an earlier copy has been looked for, so a layer shows the answer instead of offering a copy that exists. */
  const lookedUp = $derived(!path || !!videoProxy.checked[path]);
  const advice = $derived(
    hevc && desktop?.platform === 'win32'
      ? 'Install “HEVC Video Extensions” from the Microsoft Store, or convert it to H.264.'
      : path
        ? 'Convert it to H.264 to see the picture. Your file isn’t changed.'
        : hevc
          ? 'Use an H.264 copy of the file.'
          : 'MP4 (H.264) and WebM play everywhere.'
  );
  // A copy made earlier takes over as soon as the layer finds it cannot show the file.
  $effect(() => {
    if (failed && path) void videoProxy.lookup(path);
  });

  /** Layer box in px, measured by the clip box below. */
  let bw = $state(0);
  let bh = $state(0);
  const place = $derived.by(() => {
    const d = playback.dims[video.id];
    return t ? videoPlacement({ w: bw, h: bh }, d?.w ?? 0, d?.h ?? 0, t.crop, t.fit) : null;
  });

  // Look for the subtitle tracks stored in this video, and load the cues the layer is set to show.
  $effect(() => {
    void mediaTracks.prefetch(session.mediaIdOf(video), video.filePath);
  });
  $effect(() => {
    void subtitles.sync({ id: video.id, filePath: video.filePath, subtitle: video.subtitle });
  });

  async function chooseFile() {
    const [picked] = await pickVideoFiles(false, settings.settings.defaultFolder ?? undefined);
    if (picked) session.relink(session.mediaIdOf(video), picked);
  }

  /** Registers the element with the sync engine for as long as the layer exists. */
  function attach(el: HTMLVideoElement, id: ID) {
    return { destroy: playback.attach(id, el) };
  }

  /**
   * Remote clips, and local files served by `local-media://` on desktop, are first requested with CORS so a frame can be
   * read back without tainting the canvas; if the host refuses, play without it.
   */
  let corsRefused = $state(false);
  const cors = $derived((video.kind === 'url' || !!desktop) && !corsRefused);
  function onerror(e: Event) {
    if (!cors) return;
    corsRefused = true;
    const el = e.currentTarget as HTMLVideoElement;
    queueMicrotask(() => el.load());
  }
</script>

{#if t}
  <div
    class="layer pointer-events-none absolute"
    data-layer={video.id}
    data-role={video.role}
    data-selected={selected}
    data-active={active}
    style="{rectToStyle(t)};z-index:{z}"
  >
    <div class="absolute inset-0 overflow-hidden bg-black" style="opacity:{t.hidden ? 0 : t.opacity}" bind:clientWidth={bw} bind:clientHeight={bh}>
      <!-- svelte-ignore a11y_media_has_caption -->
      <video
        use:attach={video.id}
        crossorigin={cors ? 'anonymous' : undefined}
        {src}
        {onerror}
        playsinline
        preload="auto"
        draggable="false"
        class="pointer-events-none absolute max-w-none select-none"
        class:gpu
        style={place ? `left:${place.left}px;top:${place.top}px;width:${place.width}px;height:${place.height}px` : 'visibility:hidden'}
      ></video>

      {#if video.subtitle && !needsFile}
        <SubtitleOverlay layerId={video.id} time={playback.times[video.id] ?? 0} height={bh} delayMs={video.subtitle.delayMs ?? 0} frame={place} />
      {/if}

      {#if needsFile}
        <div class="absolute inset-0 grid place-items-center bg-black p-3 text-center">
          <button class="pointer-events-auto flex max-w-full flex-col items-center gap-2 text-fg-2 transition-colors hover:text-fg" onclick={(e) => (e.stopPropagation(), chooseFile())} onpointerdown={(e) => e.stopPropagation()}>
            <FilePlus2 size={22} strokeWidth={1.6} class="text-accent" />
            <span class="max-w-full truncate text-[12.5px]">Choose “{video.fileName ?? video.title}”</span>
          </button>
        </div>
      {:else if converting || (failed && lookedUp)}
        <div class="absolute inset-0 grid place-items-center bg-black p-3 text-center">
          <div class="flex max-w-full flex-col items-center gap-1.5 text-fg-2">
            {#if path && conversion && !conversion.error}
              <span class="text-[12.5px]">{conversion.canceling ? 'Canceling conversion…' : `Converting to H.264… ${Math.round(conversion.fraction * 100)}%`}</span>
              <span class="block h-0.5 w-32 bg-line"><span class="block h-full bg-accent" style="width:{conversion.fraction * 100}%"></span></span>
              <Button size="sm" class="pointer-events-auto mt-1" disabled={conversion.canceling} onclick={(e) => (e.stopPropagation(), void videoProxy.cancel(path))} onpointerdown={(e) => e.stopPropagation()}>Cancel</Button>
            {:else}
              <TriangleAlert size={20} strokeWidth={1.6} class="text-danger" />
              <span class="text-[12.5px]">{conversion?.error ? 'The conversion failed.' : converted ? 'Can’t play the H.264 copy.' : hevc ? 'Can’t decode HEVC (H.265) video here.' : codec ? `Can’t decode the ${codec} video in this file.` : 'This video can’t be shown here.'}</span>
              <span class="line-clamp-3 text-[11.5px] text-fg-3 [overflow-wrap:anywhere]">{conversion?.error ?? (converted ? 'Try making a new copy. Your file isn’t changed.' : advice)}</span>
              {#if path}
                <Button size="sm" class="pointer-events-auto mt-1" onclick={(e) => (e.stopPropagation(), void videoProxy.convert(path))} onpointerdown={(e) => e.stopPropagation()}>
                  {conversion?.error || converted ? 'Try again' : 'Convert to H.264'}
                </Button>
              {/if}
            {/if}
          </div>
        </div>
      {/if}
    </div>

    <!-- Outline + role badge: drawn above the clip so nothing crops them; only visible while the HUD is. -->
    <div class="frame pointer-events-none absolute inset-0"></div>
    {#if !t.hidden}
      <div class="badge pointer-events-none absolute top-1.5 left-1.5 flex items-center gap-1 bg-black px-1.5 py-1 text-fg-2">
        <Icon size={12} strokeWidth={2} class={video.role === 'source' ? 'text-accent' : ''} />
        {#if isMaster}<Volume2 size={12} strokeWidth={2} />{/if}
        {#if t.locked}<Lock size={12} strokeWidth={2} />{/if}
      </div>
    {/if}

    {#if audioProxy.status[video.id]}
      {@const st = audioProxy.status[video.id]}
      <div class="pointer-events-none absolute bottom-1.5 left-1.5 bg-black px-2 py-1 text-[11.5px] text-fg-2">
        {st.error ? 'No sound: audio conversion failed' : `Preparing audio… ${Math.round(st.fraction * 100)}%`}
      </div>
    {/if}

    {#if selected}
      {#each HANDLES as h (h)}
        <span class="grip" data-handle={h}></span>
      {/each}
    {/if}
  </div>
{/if}

<style>
  /* Preferences → Hardware acceleration: ask the browser to composite this picture on the GPU. */
  .gpu {
    will-change: transform;
    transform: translateZ(0);
  }

  /* Outline and badge belong to the HUD: they fade in and out with it. */
  .frame,
  .badge {
    opacity: 0;
    transition: opacity 180ms ease-out;
  }
  :global([data-chrome='true']) .frame,
  :global([data-chrome='true']) .badge,
  .layer[data-selected='true'] .frame,
  .layer[data-active='true'] .frame {
    opacity: 1;
  }
  :global([data-chrome='true']) .badge {
    opacity: 0.9;
  }
  .frame {
    outline: 1px solid rgb(255 255 255 / 0.18);
    outline-offset: -1px;
  }
  .layer[data-role='source'] .frame {
    outline-color: var(--color-accent-line);
  }
  .layer[data-active='true'] .frame {
    outline: 1.5px dotted rgb(255 255 255 / 0.85);
  }
  .layer[data-selected='true'] .frame {
    outline: 1.5px dashed rgb(255 255 255 / 0.85);
  }
  .layer[data-selected='true'][data-role='source'] .frame {
    outline: 2px solid var(--color-accent);
  }

  /* Eight grips: 10 px squares with a generous invisible hit area. */
  .grip {
    pointer-events: auto;
    position: absolute;
    width: 10px;
    height: 10px;
    background: #fff;
    border: 1px solid #000;
  }
  .grip::after {
    content: '';
    position: absolute;
    inset: -7px;
  }
  .layer[data-role='source'] .grip {
    background: var(--color-accent);
  }
  .grip[data-handle='nw'] { left: -5px; top: -5px; cursor: nwse-resize; }
  .grip[data-handle='n'] { left: calc(50% - 5px); top: -5px; cursor: ns-resize; }
  .grip[data-handle='ne'] { right: -5px; top: -5px; cursor: nesw-resize; }
  .grip[data-handle='e'] { right: -5px; top: calc(50% - 5px); cursor: ew-resize; }
  .grip[data-handle='se'] { right: -5px; bottom: -5px; cursor: nwse-resize; }
  .grip[data-handle='s'] { left: calc(50% - 5px); bottom: -5px; cursor: ns-resize; }
  .grip[data-handle='sw'] { left: -5px; bottom: -5px; cursor: nesw-resize; }
  .grip[data-handle='w'] { left: -5px; top: calc(50% - 5px); cursor: ew-resize; }
</style>
