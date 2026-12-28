<script lang="ts">
  /**
   * The workhorse control: an icon with no visible label. The label is the
   * tooltip and the accessible name, so nothing is ever unexplained.
   * `active` paints the icon yellow — reserved for “on” states such as linked.
   * `text` keeps a word beside the icon on wide windows; `morph` renders a
   * prerendered Manim symbol-to-text morph scrubbed by `morphProgress` (0..1).
   */
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import { tip, type TipSide } from '$lib/actions/tooltip';
  import {
    ICON_STROKE,
    TOPBAR_MORPHS,
    buttonWidthForProgress,
    interpolatePairPath,
    morphStyle,
    pairProgress,
    type MorphDirection,
    type TopbarMorphId
  } from '$lib/components/session/topbarMorph';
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
    /** Prerendered Manim symbol-to-text morph id (replaces dual icon + text). */
    morph?: TopbarMorphId;
    /** Continuous morph progress from symbol (0) to text (1). */
    morphProgress?: number;
    /** Extra width (px) added by neighboring buttons' morph ripple. */
    morphExtra?: number;
    /** Wave direction: `1` sweeps left-to-right, `-1` sweeps right-to-left. */
    morphDir?: MorphDirection;
  }

  let { icon: Icon, label, kbd, side = 'top', active = false, size = 'md', stroke = 1.75, class: cls = '', text, morph, morphProgress = 0, morphExtra = 0, morphDir = 1, ...rest }: Props = $props();

  const box = $derived(
    morph
      ? { sm: 'h-8', md: 'h-[40px]', lg: 'h-12' }[size]
      : { sm: 'size-8', md: 'size-10', lg: 'size-12' }[size]
  );
  const px = $derived({ sm: 16, md: 18, lg: 22 }[size]);
  const spec = $derived(morph ? TOPBAR_MORPHS[morph] : null);
  const p = $derived(morphProgress <= 0 ? 0 : morphProgress >= 1 ? 1 : morphProgress);
  const morphW = $derived(morph ? buttonWidthForProgress(morph, p) + Math.max(0, morphExtra) : 0);
  const morphItems = $derived.by(() => {
    if (!spec || p <= 0.001 || p >= 0.999) return [];
    const total = spec.pairs.length;
    return spec.pairs.map((pair, idx) => {
      const localP = pairProgress(p, idx, total, morphDir);
      return {
        d: interpolatePairPath(pair, localP),
        style: morphStyle(localP)
      };
    });
  });
  // A tooltip that only repeats the visible word adds nothing; one with a longer description or a key still does.
  const tipText = $derived(spec && label === spec.label && !kbd ? '' : label);
</script>

<button
  type="button"
  aria-label={label}
  aria-pressed={active ? true : undefined}
  use:tip={{ text: tipText, kbd, side }}
  class="flex shrink-0 items-center justify-center {text ? 'gap-1.5 lg:w-auto lg:px-2.5' : ''} rounded-md transition-colors duration-150 {spec ? '' : 'hover:bg-hover'} active:bg-press disabled:pointer-events-none disabled:opacity-35 {box} {active
    ? 'text-accent'
    : 'text-fg-2 hover:text-fg'} {cls}"
  class:morph-btn={!!spec}
  style={spec ? `width:${morphW.toFixed(2)}px` : undefined}
  {...rest}
>
  {#if spec}
    <svg
      class="pointer-events-none shrink-0 overflow-visible"
      width={spec.svgW}
      height={spec.svgH}
      viewBox="{-spec.svgW / 2} {-spec.svgH / 2} {spec.svgW} {spec.svgH}"
      aria-hidden="true"
    >
      {#if p <= 0.001}
        {#each spec.rest as d, i (i)}
          <path {d} fill="none" stroke="currentColor" stroke-width={ICON_STROKE} stroke-linecap="round" stroke-linejoin="round" />
        {/each}
      {:else if p >= 0.999}
        {#each spec.done as d, i (i)}
          <path {d} fill="currentColor" fill-rule="evenodd" stroke="none" />
        {/each}
      {:else}
        {#each morphItems as item, i (i)}
          <path
            d={item.d}
            transform="translate(0 {item.style.liftY.toFixed(2)})"
            fill="currentColor"
            fill-opacity={item.style.fillOpacity.toFixed(3)}
            fill-rule="evenodd"
            stroke="currentColor"
            stroke-opacity={item.style.strokeOpacity.toFixed(3)}
            stroke-width={item.style.strokeWidth.toFixed(3)}
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        {/each}
      {/if}
    </svg>
  {:else}
    <Icon size={px} strokeWidth={stroke} class="shrink-0" />
    {#if text}<span class="text-[12.5px] whitespace-nowrap max-lg:hidden">{text}</span>{/if}
  {/if}
</button>

<style>
  .morph-btn {
    padding: 0;
  }
</style>
