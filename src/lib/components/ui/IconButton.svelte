<script lang="ts">
  /**
   * The workhorse control: an icon with no visible label. The label is the
   * tooltip and the accessible name, so nothing is ever unexplained.
   * `active` paints the icon yellow — reserved for “on” states such as linked.
   * `text` keeps a word beside the icon on wide windows; `reveal` names the word
   * that slides out beside the icon while `revealOpen` keeps it open.
   */
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import { tip, type TipSide } from '$lib/actions/tooltip';
  import type { IconComponent } from '$lib/types';

  interface Props extends Omit<HTMLButtonAttributes, 'class'> {
    icon: IconComponent;
    label: string;
    kbd?: string;
    side?: TipSide;
    active?: boolean;
    size?: 'sm' | 'md' | 'lg';
    stroke?: number;
    class?: string;
    /** Words shown beside the icon on wide windows. */
    text?: string;
    /** Words that slide out beside the icon while `revealOpen` is set. */
    reveal?: string;
    /** Keeps the revealing button open; a toolbar can hand this from one button to the next for a crossfade. */
    revealOpen?: boolean;
  }

  let { icon: Icon, label, kbd, side = 'top', active = false, size = 'md', stroke = 1.75, class: cls = '', text, reveal, revealOpen = false, ...rest }: Props = $props();

  // A revealing button is as wide as its icon until the name slides out, so it has a minimum width, not a fixed one.
  const box = $derived(
    reveal
      ? { sm: 'h-8 min-w-8 px-2', md: 'h-10 min-w-10 px-[11px]', lg: 'h-12 min-w-12 px-[13px]' }[size]
      : { sm: 'size-8', md: 'size-10', lg: 'size-12' }[size]
  );
  const px = $derived({ sm: 16, md: 18, lg: 22 }[size]);
  // A tooltip that only repeats the visible name adds nothing; one with a longer description or a key still does.
  const tipText = $derived(reveal && label === reveal && !kbd ? '' : label);
</script>

<button
  type="button"
  aria-label={label}
  aria-pressed={active ? true : undefined}
  data-reveal-open={reveal && revealOpen ? 'true' : undefined}
  use:tip={{ text: tipText, kbd, side }}
  class="flex shrink-0 items-center justify-center {text ? 'gap-1.5 lg:w-auto lg:px-2.5' : ''} rounded-md transition-colors duration-150 hover:bg-hover active:bg-press disabled:pointer-events-none disabled:opacity-35 {box} {active
    ? 'text-accent'
    : 'text-fg-2 hover:text-fg'} {cls}"
  {...rest}
>
  <Icon size={px} strokeWidth={stroke} />
  {#if text}<span class="text-[12.5px] whitespace-nowrap max-lg:hidden">{text}</span>{/if}
  {#if reveal}<span class="reveal text-[12.5px] whitespace-nowrap" aria-hidden="true"><span>{reveal}</span></span>{/if}
</button>

<style>
  /* The name slides out beside the icon and the buttons around it make room. */
  .reveal {
    display: grid;
    grid-template-columns: 0fr;
    margin-left: 0;
    opacity: 0;
    transition:
      grid-template-columns var(--duration-exit) var(--ease-exit),
      margin-left var(--duration-exit) var(--ease-exit),
      opacity var(--duration-exit) var(--ease-exit);
  }
  .reveal > span {
    min-width: 0;
    overflow: hidden;
  }
  button[data-reveal-open='true'] .reveal {
    grid-template-columns: 1fr;
    margin-left: 0.375rem;
    opacity: 1;
    transition-timing-function: var(--ease-enter);
    transition-duration: var(--duration-enter);
  }
</style>
