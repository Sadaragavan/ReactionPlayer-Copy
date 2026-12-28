<script lang="ts">
  /**
   * Preferences: how playback, sync and the controls behave, and the data the
   * app keeps on this computer. Every control writes straight through to `settings`, so there
   * is no Save button; the player reads the same values live.
   */
  import { FolderOpen, Keyboard, RotateCcw, Trash, X } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Modal from '$lib/components/ui/Modal.svelte';
  import NumberField from '$lib/components/ui/NumberField.svelte';
  import Segmented from '$lib/components/ui/Segmented.svelte';
  import Slider from '$lib/components/ui/Slider.svelte';
  import Switch from '$lib/components/ui/Switch.svelte';
  import { CANVAS_ASPECTS } from '$lib/constants';
  import { setKeepOnTop } from '$lib/engine/appActions';
  import { playback as playbackEngine } from '$lib/engine/playback.svelte';
  import { desktop } from '$lib/platform';
  import { clearAllLocalData } from '$lib/stores/persistence';
  import { presets } from '$lib/stores/presets.svelte';
  import { session } from '$lib/stores/session.svelte';
  import { settings } from '$lib/stores/settings.svelte';
  import { ui } from '$lib/stores/ui.svelte';
  import type { CanvasAspect, HardwareAcceleration, LayoutType, MasterAudioPolicy } from '$lib/types';
  import SettingRow from './SettingRow.svelte';
  import Section from './Section.svelte';

  const p = $derived(settings.playback);

  const MASTER: { value: MasterAudioPolicy; label: string }[] = [
    { value: 'source', label: 'Source' },
    { value: 'reaction', label: 'Reaction' }
  ];
  const ACCEL: { value: HardwareAcceleration; label: string }[] = [
    { value: 'auto', label: 'Auto' },
    { value: 'on', label: 'On' },
    { value: 'off', label: 'Off' }
  ];
  const LAYOUTS: { value: Exclude<LayoutType, 'custom'>; label: string }[] = [
    { value: 'split', label: 'Side by side' },
    { value: 'grid', label: 'Stacked' },
    { value: 'pip', label: 'Corner' }
  ];
  let gpu = $state<{ videoDecode: string; rasterization: string; renderer: string } | null>(null);
  const hardwareDecode = $derived(!!gpu && gpu.videoDecode.startsWith('enabled'));
  /** A failed or unavailable capability query leaves that profile unknown. */
  let hevcMain = $state<boolean | null>(null);
  let hevcMain10 = $state<boolean | null>(null);
  const hevcHint = $derived(
    hevcMain === false && hevcMain10 === false
      ? ' HEVC (H.265) can’t be decoded here, so the player offers to convert those videos to H.264.'
      : hevcMain === false
        ? ' HEVC Main (8-bit) videos can be converted to H.264.'
        : hevcMain10 === false
          ? ' HEVC Main 10 (10-bit) videos can be converted to H.264.'
          : ''
  );
  const decodeHint = $derived(
    (hardwareDecode
      ? 'The graphics chip decodes video, leaving the processor free for syncing.'
      : 'The processor is decoding video, so two videos at once can stutter on a laptop. Updating your graphics driver usually turns on hardware decoding.') +
      hevcHint
  );
  onMount(() => {
    void desktop?.gpuStatus().then((g) => (gpu = g)).catch(() => undefined);
    const probe = (codec: string) => navigator.mediaCapabilities
      ?.decodingInfo({ type: 'file', video: { contentType: `video/mp4; codecs="${codec}"`, width: 1920, height: 1080, bitrate: 8_000_000, framerate: 24 } });
    void probe('hvc1.1.6.L93.B0')?.then((info) => (hevcMain = info.supported)).catch(() => undefined);
    void probe('hvc1.2.4.L93.B0')?.then((info) => (hevcMain10 = info.supported)).catch(() => undefined);
  });

  const SEEK = [1, 2, 5, 10, 30].map((s) => ({ value: s, label: `${s} s` }));
  const HIDE = [
    { value: 1500, label: '1.5 s' },
    { value: 2500, label: '2.5 s' },
    { value: 4000, label: '4 s' },
    { value: 8000, label: '8 s' }
  ];

  let confirm = $state<'reset' | 'wipe' | null>(null);

  async function pickDefaultFolder() {
    const picked = await desktop?.pickFolder(settings.settings.defaultFolder ?? undefined);
    if (picked) settings.setDefaultFolder(picked);
  }

  function reset() {
    confirm = null;
    // The open session (if any) keeps its own placement; only app-wide preferences return to defaults.
    settings.resetSettings();
    ui.toast('Preferences are back to their defaults.', 'success');
  }

  async function wipe() {
    confirm = null;
    playbackEngine.release();
    await session.close();
    await clearAllLocalData();
    // Everything in memory is stale now: start from a clean page.
    location.hash = '#/';
    location.reload();
  }
</script>

<Section title="Sync" intro="How closely the videos are kept together.">
  <SettingRow
    title="Sync tolerance"
    hint="How far a video can drift from the shared clock before it is corrected. Lower is tighter but adjusts speed more often."
  >
    <div class="w-40 max-sm:flex-1">
      <Slider label="Sync tolerance in milliseconds" min={5} max={200} step={5} value={p.syncToleranceMs} oninput={(v) => settings.patchPlayback({ syncToleranceMs: v })} />
    </div>
    <NumberField
      class="w-24"
      caption="±"
      label="Sync tolerance in milliseconds"
      unit="ms"
      value={p.syncToleranceMs}
      min={5}
      max={500}
      step={5}
      digits={0}
      onchange={(v) => settings.patchPlayback({ syncToleranceMs: v })}
    />
  </SettingRow>
</Section>

<Section title="Audio" intro="Which sound you hear.">
  <SettingRow
    title="Master video"
    hint="Which video provides the clock in a new session, and the sound if “Mute the other videos” is on. Change it later with “Use as master” in a video’s right-click menu."
  >
    <Segmented label="Master audio" options={MASTER} value={p.masterAudio} onchange={(v) => settings.patchPlayback({ masterAudio: v })} />
  </SettingRow>

  <SettingRow title="Mute the other videos" hint="Off: every video is heard, including the reaction. On: new sessions play only the master’s audio (change it any time from a video’s menu).">
    <Switch label="Mute every video but the master in new sessions" checked={p.muteOthers} onchange={(v) => settings.patchPlayback({ muteOthers: v })} />
  </SettingRow>

  <SettingRow
    title="Keep the sound going"
    hint="If the master video is shorter or starts later, you hear the next video with footage until the master picks up again."
  >
    <Switch label="Keep the sound going without the master" checked={p.audioFollowsFootage} onchange={(v) => settings.patchPlayback({ audioFollowsFootage: v })} />
  </SettingRow>
</Section>

<Section title="Video" intro="How video is drawn and decoded.">
  <SettingRow
    title="Hardware acceleration"
    hint="Composites each layer on the GPU. Auto does it only while something plays. The video decoder is always chosen by Chromium."
  >
    <Segmented label="Hardware acceleration" options={ACCEL} value={p.hardwareAcceleration} onchange={(v) => settings.patchPlayback({ hardwareAcceleration: v })} />
  </SettingRow>

  {#if gpu}
  <SettingRow
      title="Video decoding"
      hint={decodeHint}
    >
      <span class="text-[13px] {hardwareDecode ? 'text-fg-2' : 'text-accent'}">{hardwareDecode ? 'Hardware' : 'Software'}{gpu.renderer ? ` · ${gpu.renderer}` : ''}</span>
    </SettingRow>
  {/if}

  <SettingRow title="Pre-convert HEVC videos" hint="Convert HEVC (H.265) videos to H.264 in the background when they join a session, so the picture is ready without waiting. Takes minutes per episode and uses disk space.">
    <Switch label="Convert HEVC in the background" checked={p.preConvertHevc} onchange={(v) => settings.patchPlayback({ preConvertHevc: v })} />
  </SettingRow>
</Section>

<Section title="New session" intro="Default choices when starting a new session.">
  {#if desktop}
    <SettingRow title="Default video folder" hint="Folder opened when choosing videos in New session, similar to a browser’s download location.">
      <div class="flex max-w-full min-w-0 items-center gap-2">
        <span class="max-w-52 truncate text-[12.5px] text-fg-2" title={settings.settings.defaultFolder ?? 'Ask every time'}>
          {settings.settings.defaultFolder ?? 'Ask every time'}
        </span>
        <Button size="sm" variant="secondary" icon={FolderOpen} onclick={() => void pickDefaultFolder()}>Choose</Button>
        {#if settings.settings.defaultFolder}
          <Button size="sm" variant="ghost" icon={X} aria-label="Clear default video folder" onclick={() => settings.setDefaultFolder(null)}>Clear</Button>
        {/if}
      </div>
    </SettingRow>
  {/if}

  <SettingRow title="Default layout" hint="How the viewports are arranged unless a preset is selected.">
    <Segmented label="Default layout" options={LAYOUTS} value={settings.settings.defaultLayout} onchange={(v) => settings.setDefaultLayout(v)} />
  </SettingRow>

  <SettingRow title="Default preset" hint="Optional preset pre-selected when it matches the session’s video count.">
    <select
      class="input h-8 w-48 text-[12.5px]"
      aria-label="Default preset"
      value={settings.settings.defaultPresetId ?? ''}
      onchange={(e) => settings.setDefaultPresetId(e.currentTarget.value || null)}
    >
      <option value="">None (use layout)</option>
      {#if presets.builtIn.length}
        <optgroup label="Standard">
          {#each presets.builtIn as preset (preset.id)}
            <option value={preset.id}>{preset.name}</option>
          {/each}
        </optgroup>
      {/if}
      {#if presets.custom.length}
        <optgroup label="Yours">
          {#each presets.custom as preset (preset.id)}
            <option value={preset.id}>{preset.name}</option>
          {/each}
        </optgroup>
      {/if}
    </select>
  </SettingRow>

  <SettingRow title="Canvas shape" hint="Starting shape of the black canvas when no preset overrides it.">
    <select
      class="input h-8 w-48 text-[12.5px]"
      aria-label="Default canvas shape"
      value={settings.settings.defaultCanvasAspect}
      onchange={(e) => settings.setDefaultCanvasAspect(e.currentTarget.value as CanvasAspect)}
    >
      {#each CANVAS_ASPECTS as a (a.value)}
        <option value={a.value}>{a.label}</option>
      {/each}
    </select>
  </SettingRow>

  <SettingRow title="Start linked" hint="One shared timeline for every video. Unlink to line each one up separately.">
    <Switch label="Start new sessions linked" checked={p.autoLink} onchange={(v) => settings.patchPlayback({ autoLink: v })} />
  </SettingRow>
</Section>

<Section title="Playback" intro="How sessions play.">
  <SettingRow title="Loop" hint="Start over when the shared timeline reaches its end.">
    <Switch label="Loop" checked={p.loop} onchange={(v) => settings.patchPlayback({ loop: v })} />
  </SettingRow>

  <SettingRow title="Arrow-key seek" hint="Left and Right jump this far. With Shift, Alt or Ctrl they jump 3 s, 10 s or 1 min.">
    <Segmented label="Arrow-key seek distance" options={SEEK} value={p.seekStepSec} onchange={(v) => settings.patchPlayback({ seekStepSec: v })} />
  </SettingRow>

  <SettingRow title="Ask about another source" hint="The Sources panel says so when the reaction runs this many minutes past the source. 0 turns it off.">
    <NumberField class="w-24" caption="min" label="Minutes past the source before the notice" value={p.sourcePromptMinutes} min={0} max={600} step={1} digits={0} onchange={(v) => settings.patchPlayback({ sourcePromptMinutes: Math.round(v) })} />
  </SettingRow>
</Section>

<Section title="Controls" intro="The bars docked to the window edges while a session plays.">
  <SettingRow title="Hide after" hint="How long the mouse can sit still before the controls fade away.">
    <Segmented label="Hide controls after" options={HIDE} value={p.hudAutoHideMs} onchange={(v) => settings.patchPlayback({ hudAutoHideMs: v })} />
  </SettingRow>

  <SettingRow title="Stay while paused" hint="Keep the controls on screen whenever nothing is playing.">
    <Switch label="Keep controls visible while paused" checked={p.keepHudWhilePaused} onchange={(v) => settings.patchPlayback({ keepHudWhilePaused: v })} />
  </SettingRow>

  <SettingRow title="Fullscreen hides the controls" hint="Going fullscreen also switches on theater mode. Leaving it brings the controls back as they were.">
    <Switch label="Fullscreen hides the controls" checked={p.fullscreenTheater} onchange={(v) => settings.patchPlayback({ fullscreenTheater: v })} />
  </SettingRow>

  {#if desktop}
    <SettingRow title="Keep the window on top" hint="Floats the window above others, like picture-in-picture. Also on the player's top bar (A).">
      <Switch label="Keep the window on top" checked={ui.onTop} onchange={(v) => void setKeepOnTop(v)} />
    </SettingRow>
  {/if}

  <SettingRow title="Keyboard shortcuts" hint="They follow VLC where the player has the same action. Press ? anywhere to see them.">
    <Button variant="secondary" icon={Keyboard} onclick={() => (ui.shortcutsOpen = true)}>Show shortcuts</Button>
  </SettingRow>
</Section>

<Section title="This computer" intro={desktop ? 'Sessions, presets, settings and the wallpaper are files in the app’s data folder. Nothing leaves this computer.' : 'Sessions, presets and settings live in this browser only.'}>
  {#if desktop}
    <SettingRow title="Data folder" hint="Where settings.json, presets.json and your sessions are kept.">
      <Button variant="secondary" icon={FolderOpen} onclick={() => void desktop?.revealDataFolder()}>Open folder</Button>
    </SettingRow>
  {/if}
  <SettingRow title="Reset settings" hint="Puts every preference above back to its default. Sessions and presets stay.">
    <Button variant="secondary" icon={RotateCcw} onclick={() => (confirm = 'reset')}>Reset settings</Button>
  </SettingRow>

  <SettingRow title="Clear all data" hint="Deletes every saved session and preset, the wallpaper and your settings from this computer. Your video files are not touched.">
    <Button variant="danger" icon={Trash} onclick={() => (confirm = 'wipe')}>Clear all data</Button>
  </SettingRow>
</Section>

<Modal
  open={confirm !== null}
  onclose={() => (confirm = null)}
  title={confirm === 'wipe' ? 'Clear all data' : 'Reset settings'}
  width="max-w-md"
>
  <p class="p-5 text-fg-2">
    {#if confirm === 'wipe'}
      This removes everything Reaction Player has stored on this computer and cannot be undone. Export any session you want to keep first.
    {:else}
      Every preference on this page returns to its default. Your wallpaper, sessions and presets are kept.
    {/if}
  </p>
  {#snippet footer()}
    <Button variant="ghost" data-autofocus onclick={() => (confirm = null)}>Cancel</Button>
    {#if confirm === 'wipe'}
      <Button variant="danger" onclick={wipe}>Delete everything</Button>
    {:else}
      <Button variant="primary" onclick={reset}>Reset settings</Button>
    {/if}
  {/snippet}
</Modal>
