<!--
  @component
  Small filled pill showing a status label, such as the Editorial Workflow status or the deploy
  preview state of an unpublished entry.
-->
<script>
  import { Icon } from '@sveltia/ui';

  /**
   * @import { StatusPillTone } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {StatusPillTone} tone Color tone of the pill.
   * @property {string} label Text to be shown.
   * @property {string} [icon] Name of an icon shown before the label.
   * @property {string} [title] Further detail shown as a tooltip on hover.
   * @property {string} [class] Additional class names for the element.
   */

  /** @type {Props} */
  let { tone, label, icon, title, class: className = '' } = $props();
</script>

<span role="none" class={['status-pill', tone, className]} {title}>
  {#if icon}
    <Icon name={icon} />
  {/if}
  {label}
</span>

<style>
  /*
   * Filled pill following the same background/foreground/border recipe as the Alert and Infobar
   * components, so the colors adapt to both the light and dark themes. The border does most of the
   * work in dark mode, where the alert background is nearly the same as the row background.
   */

  .status-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    border-width: 1px;
    border-style: solid;
    border-radius: 12px;
    padding: 1px 6px;
    font-size: var(--sui-font-size-xs);
    line-height: var(--sui-line-height-normal);
    white-space: nowrap;

    :global(.icon) {
      font-size: 1.2em;
      line-height: 1;
    }

    &.info {
      border-color: var(--sui-color-info-border);
      background-color: var(--sui-color-info-background);
      color: var(--sui-color-info-text);
    }

    &.warning {
      border-color: var(--sui-color-warning-border);
      background-color: var(--sui-color-warning-background);
      color: var(--sui-color-warning-text);
    }

    &.success {
      border-color: var(--sui-color-success-border);
      background-color: var(--sui-color-success-background);
      color: var(--sui-color-success-text);
    }

    &.error {
      border-color: var(--sui-color-error-border);
      background-color: var(--sui-color-error-background);
      color: var(--sui-color-error-text);
    }
  }
</style>
