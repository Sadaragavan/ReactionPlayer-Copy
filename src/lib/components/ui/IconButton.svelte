<script lang="ts">
  /**
   * The workhorse control: an icon with no visible label. The label is the
   * tooltip and the accessible name, so nothing is ever unexplained.
   * `active` paints the icon yellow — reserved for “on” states such as linked.
   * `text` keeps a word beside the icon on wide windows. `reveal` names the
   * short label a containing toolbar can slide out while this button is active.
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
    /** Short name shown by a toolbar's shared slide-out label while this button is active. */
    reveal?: string;
  }

  let { icon: Icon, label, kbd, side = 'top', active = false, size = 'md', stroke = 1.75, class: cls = '', text, reveal, ...rest }: Props = $props();

  const box = $derived({ sm: 'size-8', md: 'size-10', lg: 'size-12' }[size]);
  const px = $derived({ sm: 16, md: 18, lg: 22 }[size]);
  // A tooltip that only repeats the visible name adds nothing; one with a longer description or a key still does.
  const tipText = $derived(reveal && label === reveal && !kbd ? '' : label);
</script>

<button
  type="button"
  aria-label={label}
  aria-pressed={active ? true : undefined}
  use:tip={{ text: tipText, kbd, side }}
  class="flex shrink-0 items-center justify-center {text ? 'gap-1.5 lg:w-auto lg:px-2.5' : ''} rounded-md transition-colors duration-150 hover:bg-hover active:bg-press disabled:pointer-events-none disabled:opacity-35 {box} {active
    ? 'text-accent'
    : 'text-fg-2 hover:text-fg'} {cls}"
  {...rest}
>
  <Icon size={px} strokeWidth={stroke} />
  {#if text}<span class="text-[12.5px] whitespace-nowrap max-lg:hidden">{text}</span>{/if}
</button>
