<script lang="ts">
  import { untrack } from 'svelte';
  import { pickVideoFiles, pickedUrl, releasePickedUrl, type PickedFile } from '$lib/engine/media';
  import { playback } from '$lib/engine/playback.svelte';
  import { probeVideo } from '$lib/engine/probe';
  import { session } from '$lib/stores/session.svelte';
  import { settings } from '$lib/stores/settings.svelte';
  import { ui } from '$lib/stores/ui.svelte';
  import { titleFromFileName } from '$lib/utils/file';
  import Button from '../ui/Button.svelte';
  import Modal from '../ui/Modal.svelte';
  import VideoSlot, { type SlotData } from '../home/VideoSlot.svelte';

  type Entry = { id: number; slot: SlotData | null; picked?: PickedFile };
  let entries = $state<Entry[]>([]);
  let nextId = 0;
  const empty = (): Entry => ({ id: ++nextId, slot: null });

  $effect(() => {
    if (ui.addSourceOpen) untrack(() => { entries = [empty()]; });
  });

  const close = () => (ui.addSourceOpen = false);
  const filled = $derived(entries.filter((entry) => entry.slot !== null));
  const ready = $derived(filled.length > 0 && filled.every(({ slot }) => !slot?.busy && !slot?.error));

  async function load(entry: Entry, base: SlotData, src: string, picked?: PickedFile) {
    entry.slot = { ...base, busy: true };
    entry.picked = picked;
    const request = entry.slot;
    try {
      const r = await probeVideo(src, { path: picked?.path });
      if (entry.slot === request) entry.slot = { ...base, duration: r.duration, width: r.width, height: r.height, thumb: r.thumb };
    } catch (err) {
      if (entry.slot === request) entry.slot = { ...base, error: err instanceof Error ? err.message : 'Couldn’t read this video.' };
    } finally {
      if (picked) releasePickedUrl(picked, src);
    }
  }

  function setFiles(entry: Entry, files: PickedFile[]) {
    const index = entries.indexOf(entry);
    if (index < 0 || !files.length) return;
    if (files.length > 1) entries.splice(index + 1, 0, ...files.slice(1).map(empty));
    files.forEach((file, i) => void load(entries[index + i], {
      title: titleFromFileName(file.name), kind: 'file', url: '', fileName: file.name, fileSize: file.size
    }, pickedUrl(file), file));
  }

  async function setUrl(entry: Entry, raw: string) {
    try {
      const url = new URL(raw);
      if (!/^https?:$/.test(url.protocol)) throw new Error('protocol');
      const tail = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() ?? '') || url.hostname;
      await load(entry, { title: titleFromFileName(tail), kind: 'url', url: url.href }, url.href);
    } catch {
      entry.slot = { title: raw, kind: 'url', url: raw, error: 'Enter a web link starting with https:// or http://.' };
    }
  }

  async function choose(entry: Entry) {
    const files = await pickVideoFiles(true, settings.settings.defaultFolder ?? undefined);
    if (ui.addSourceOpen) setFiles(entry, files);
  }

  function clear(entry: Entry) {
    entries = entries.filter((item) => item !== entry);
    if (!entries.length) entries = [empty()];
  }

  function add() {
    const current = session.current;
    const source = session.sourceVideo;
    if (!ready || !current || !source || current.videos.length < 2) return;
    // If the source had the clock, rebase it before turning that layer into a playlist.
    if (current.masterId === source.id) {
      const nextMaster = current.videos.find((v) => v.role === 'reaction') ?? current.videos.find((v) => v.id !== source.id);
      if (nextMaster) playback.setMaster(nextMaster.id, false);
    }
    for (const { slot, picked } of filled) {
      if (slot) session.addSource({ title: slot.title, kind: slot.kind, url: slot.url, duration: slot.duration, picked });
    }
    close();
  }
</script>

<Modal open={ui.addSourceOpen} onclose={close} title="Add sources" width="max-w-lg">
  <div class="space-y-3 p-5">
    {#each entries as entry, index (entry.id)}
      <VideoSlot
        role="source"
        label="Next source {entries.length > 1 ? index + 1 : ''}"
        hint="Choose or drop episode files. They play in this order and wait for you to start them (N)."
        slot={entry.slot}
        multiple
        onchoose={() => choose(entry)}
        onfiles={(files) => setFiles(entry, files)}
        onurl={(url) => setUrl(entry, url)}
        onclear={() => clear(entry)}
      />
    {/each}
    {#if filled.length === entries.length}
      <Button variant="ghost" size="sm" onclick={() => entries.push(empty())}>Add another source</Button>
    {/if}
  </div>
  {#snippet footer()}
    <Button variant="ghost" onclick={close}>Cancel</Button>
    <Button variant="primary" disabled={!ready} onclick={add}>Add to sources</Button>
  {/snippet}
</Modal>
