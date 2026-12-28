<script>
  import { _ } from '@sveltia/i18n';
  import { Button } from '@sveltia/ui';

  import ExpandIcon from '$lib/components/common/expand-icon.svelte';

  /**
   * @import { Snippet } from 'svelte';
   */

  /**
   * @typedef {object} Props
   * @property {string} [label] Item label.
   * @property {number} [position] 1-based position of the item in its list, shown before the
   * label. Omitted for an Object field.
   * @property {string} controlId `aria-controls` ID.
   * @property {boolean} expanded Whether the item is expanded.
   * @property {boolean} [expandable] Whether the item can be expanded and collapsed. If `false`,
   * the label is displayed without the expander button, as there is nothing to show or hide.
   * Default: `true`.
   * @property {() => void} [toggleExpanded] Function to toggle the item.
   * @property {Snippet | undefined} [centerContent] Center slot content.
   * @property {Snippet | undefined} [endContent] End slot content.
   */

  /** @type {Props} */
  let {
    label = '',
    position = undefined,
    controlId,
    expanded = $bindable(),
    expandable = true,
    toggleExpanded,
    centerContent = undefined,
    endContent = undefined,
  } = $props();
</script>

{#snippet itemLabel()}
  {#if position !== undefined}
    <span role="none" class="position">{position}</span>
  {/if}
  {#if label}
    <span role="none" class="type">{label}</span>
  {/if}
{/snippet}

<div role="none" class="header">
  <div role="none" class="start">
    {#if expandable}
      <Button
        size="small"
        iconic={!label && position === undefined}
        aria-label={expanded ? _('collapse') : _('expand')}
        aria-expanded={expanded}
        aria-controls={controlId}
        onclick={() => {
          expanded = !expanded;
          toggleExpanded?.();
        }}
      >
        {#snippet startIcon()}
          <ExpandIcon {expanded} />
        {/snippet}
        {@render itemLabel()}
      </Button>
    {:else}
      <span role="none" class="label">
        {@render itemLabel()}
      </span>
    {/if}
  </div>
  <div role="none" class="center">
    {@render centerContent?.()}
  </div>
  <div role="none" class="end">
    {@render endContent?.()}
  </div>
</div>

<style>
  .header {
    --column-gap: 8px;
    /* The columns are 40/20/40 of the width left by the two gaps */
    --side-column-width: calc((100% - var(--column-gap) * 2) * 0.4);
    display: flex;
    align-items: center;
    gap: var(--column-gap);
    min-height: 28px;
    /* The header fills the top of a box with a 2px border. Follow the inner edge of the border, so
      the header doesn’t cover the rounded corners; the extra 1px overlaps it to leave no seam */
    --corner-radius: calc(var(--sui-control-md-border-radius) - 3px);
    border-start-start-radius: var(--corner-radius);
    border-start-end-radius: var(--corner-radius);
    background-color: var(--sui-color-border-secondary);

    /* The header fills the whole box when there is nothing below it */
    &:not(:has(+ :global(*) > :global(*))) {
      border-radius: var(--corner-radius);
    }

    & > div {
      display: flex;
      align-items: center;
    }

    .start {
      /* For a long label, the end column shrinks to its content first, then the label wraps */
      flex: 0 1 auto;
      justify-content: flex-start;
      min-width: var(--side-column-width);

      /* Let Sveltia UI’s button shrink and grow taller to wrap the label */
      :global(button:not(.iconic)) {
        flex: 0 1 auto;
        min-width: 0;
        height: auto;
        min-height: var(--sui-button-sm-height);
      }

      :global(.icon) {
        flex: none;
      }
    }

    .center {
      flex: 1 0 auto;
      justify-content: center;
    }

    .end {
      flex: 0 999 var(--side-column-width);
      justify-content: flex-end;
      min-width: max-content;
    }

    /* Make the expander button full-width when there is no other content */
    &:has(.center:empty):has(.end:empty) {
      .start {
        width: 100%;

        :global(button) {
          flex: auto;
          justify-content: flex-start;
          padding: var(--sui-button-sm-padding);
          aspect-ratio: auto;
        }
      }

      .center,
      .end {
        display: none;
      }
    }

    .label {
      display: flex;
      align-items: center;
      min-width: 0;
      gap: 8px;
      padding: var(--sui-button-sm-padding);
    }

    .position {
      flex: none;
      min-width: 1.5em;
      font-size: var(--sui-font-size-sm);
      font-weight: var(--sui-font-weight-bold);
      font-variant-numeric: tabular-nums;
      color: var(--sui-color-text-secondary);
      text-align: center;
    }

    .type {
      min-width: 0;
      overflow-wrap: anywhere;
      font-size: var(--sui-font-size-sm);
      font-weight: var(--sui-font-weight-bold);
      color: var(--sui-color-text-secondary);
    }
  }
</style>
