<!--
  @component
  Show how the length of the title or description in an SEO field compares with the recommended
  range, below its input. It’s only a piece of advice: a text out of the range can be saved.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import {
    getLengthStatus,
    getTextLength,
    isLengthRange,
  } from '$lib/services/contents/fields/seo/length';

  /**
   * @import { SeoPropertyField } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {SeoPropertyField} fieldConfig Field configuration.
   * @property {string | undefined} currentValue Field value.
   * @property {string} [placeholder] Text the site uses if there’s no value, which is measured
   * instead.
   */

  /** @type {Props} */
  let { fieldConfig, currentValue, placeholder = '' } = $props();

  // An invalid range is reported by the configuration parser
  const range = $derived(isLengthRange(fieldConfig.length) ? fieldConfig.length : undefined);
  const count = $derived(getTextLength(String(currentValue || placeholder)));
</script>

{#if range}
  {const [min, max] = $derived(range)}
  {const status = $derived(getLengthStatus(count, range))}
  <div role="none" class="length-meter {status}">
    <div role="none" class="track">
      <div role="none" class="bar" style:width="{Math.min(count / max, 1) * 100}%"></div>
    </div>
    <div role="none" class="text">
      {_('seo_length.count', {
        values: { status: _(`seo_length.status.${status}`), count, min, max },
      })}
    </div>
  </div>
{/if}

<style>
  .length-meter {
    /* Take the whole line, below the hint if there is one */
    flex: 1 0 calc(100% - var(--sui-focus-ring-width) * 2);
    margin-inline: var(--sui-focus-ring-width) !important;
    color: var(--sui-color-text-tertiary);
    font-size: var(--sui-font-size-sm);
    line-height: var(--sui-line-height-normal);

    --bar-color: var(--sui-color-error-text);

    &:is(.slightly_short, .slightly_long) {
      --bar-color: var(--sui-color-warning-text);
    }

    &.good {
      --bar-color: var(--sui-color-success-text);
    }
  }

  .track {
    overflow: hidden;
    margin-block-end: 4px;
    border-radius: 2px;
    height: 4px;
    background-color: var(--sui-color-border-secondary);
  }

  .bar {
    height: 100%;
    background-color: var(--bar-color);
    transition:
      width 200ms,
      background-color 200ms;
  }
</style>
