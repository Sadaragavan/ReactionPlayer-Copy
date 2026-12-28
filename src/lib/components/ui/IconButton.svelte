<script lang="ts">
  /**
   * The workhorse control: an icon with no visible label. The label is the
   * tooltip and the accessible name, so nothing is ever unexplained.
   * `active` paints the icon yellow — reserved for “on” states such as linked.
   * `text` keeps a word beside the icon on wide windows; `reveal` names the word
   * that fades in beside the icon while `revealOpen` keeps it open.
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
    /** Words that fade in beside the icon while `revealOpen` is set. */
    reveal?: string;
    /** Keeps the revealing button open; a toolbar can hand this from one button to the next for a crossfade. */
    revealOpen?: boolean;
  }

  let { icon: Icon, label, kbd, side = 'top', active = false, size = 'md', stroke = 1.75, class: cls = '', text, reveal, revealOpen = false, ...rest }: Props = $props();

  // A revealing button is as wide as its icon until the name appears, so it has a minimum width, not a fixed one.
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
  /* The name fades and lifts into place beside the icon while the button opens to make room.
     Prerendered for the compositor (will-change) so the morph/lift transition stays cheap. */
  .reveal {
    display: grid;
    grid-template-columns: 0fr;
    opacity: 0;
    transform: translateY(0.1875rem);
    pointer-events: none;
    will-change: opacity, transform;
    transition:
      grid-template-columns var(--duration-exit) var(--ease-exit),
      opacity var(--duration-exit) var(--ease-morph),
      transform var(--duration-exit) var(--ease-morph);
  }
  .reveal > span {
    min-width: 0;
    text-indent: 0.375rem;
  }
  button[data-reveal-open='true'] .reveal {
    grid-template-columns: 1fr;
    opacity: 1;
    transform: none;
    transition:
      grid-template-columns var(--duration-enter) var(--ease-enter),
      opacity var(--duration-enter) var(--ease-morph),
      transform var(--duration-enter) var(--ease-morph);
  }
</style>
