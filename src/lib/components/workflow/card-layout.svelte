<!--
  @component
  Frame shared by the cards on the Editorial Workflow page: the content, and a footer with the
  details and buttons. A card with a pull request can be dragged to another column, and its footer
  starts with the author and the date of the pull request.
-->
<script>
  import { locale as appLocale } from '@sveltia/i18n';

  import { formatMonthDay } from '$lib/services/utils/date';

  /**
   * @import { Snippet } from 'svelte';
   * @import { WorkflowPullRequest } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {WorkflowPullRequest} [pullRequest] Pull request the card stands for. Without one,
   * the card can’t be dragged at all.
   * @property {boolean} [movable] Whether the card can be dragged to another column.
   * @property {boolean} [busy] Whether an action is in flight, which prevents dragging meanwhile.
   * @property {boolean} [dragging] Whether the card is being dragged.
   * @property {boolean} [assetRequest] Whether to mark the card as an asset request with a
   * `data-asset-request` attribute.
   * @property {() => void} [onDragStart] Drag start handler.
   * @property {() => void} [onDragEnd] Drag end handler.
   * @property {Snippet} children Content above the footer.
   * @property {Snippet} [meta] Details in the footer, after the author and date if any.
   * @property {Snippet} [actions] Buttons grouped at the end of the footer.
   * @property {Snippet} [footerEnd] Content placed directly at the end of the footer, without the
   * group around `actions`.
   */

  /** @type {Props} */
  let {
    pullRequest = undefined,
    movable = false,
    busy = false,
    dragging = false,
    assetRequest = false,
    onDragStart = undefined,
    onDragEnd = undefined,
    children,
    meta = undefined,
    actions = undefined,
    footerEnd = undefined,
  } = $props();

  /**
   * Start dragging the card.
   * @param {DragEvent} event `dragstart` event.
   */
  const handleDragStart = (event) => {
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      // Some browsers require data to be set for the drag to start
      event.dataTransfer.setData(
        'text/plain',
        /** @type {WorkflowPullRequest} */ (pullRequest).branch,
      );
    }

    onDragStart?.();
  };
</script>

<div
  role="listitem"
  data-asset-request={assetRequest ? '' : undefined}
  class={['card', { dragging, static: pullRequest && !movable }]}
  draggable={pullRequest ? !busy && movable : undefined}
  ondragstart={pullRequest ? handleDragStart : undefined}
  ondragend={pullRequest
    ? () => {
        onDragEnd?.();
      }
    : undefined}
>
  {@render children()}
  <footer role="none">
    <div role="none" class="meta">
      {#if pullRequest}
        {#if pullRequest.author?.name}
          <span role="none" class="author"><bdi>{pullRequest.author.name}</bdi></span>
        {/if}
        <span role="none" class="date">
          {formatMonthDay(pullRequest.updatedDate, appLocale.current)}
        </span>
      {/if}
      {@render meta?.()}
    </div>
    {#if actions}
      <div role="none" class="actions">
        {@render actions()}
      </div>
    {/if}
    {@render footerEnd?.()}
  </footer>
</div>

<style>
  .card {
    display: flex;
    flex-direction: column;
    gap: 4px;
    border: 1px solid var(--sui-color-border-secondary);
    border-radius: var(--sui-control-md-border-radius);
    padding: 8px 12px;
    background-color: var(--sui-color-background);

    &.dragging {
      opacity: 0.5;
    }

    /* Only a card with a pull request has the attribute */
    &[draggable] {
      cursor: grab;

      &.static {
        cursor: default;
      }

      .meta {
        min-width: 0;
      }
    }
  }

  footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;

    .meta {
      display: flex;
      align-items: center;
      gap: 6px;
      color: var(--sui-color-text-secondary);
      font-size: var(--sui-font-size-sm);
    }

    /* Let a long user name truncate rather than push the date out of the card */
    .author {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .date {
      flex: none;
    }

    .author + .date::before {
      margin-inline-end: 6px;
      content: '\00B7'; /* middle dot */
    }

    .actions {
      display: flex;
      flex: none;
      align-items: center;
    }
  }
</style>
