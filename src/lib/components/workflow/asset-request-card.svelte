<!--
  @component
  Render a draggable card for the files uploaded from the Asset Library that are waiting for review
  in a pull request, on the Editorial Workflow page. Dragging it to another column changes the
  status of the pull request, and the buttons publish or discard the files.
-->
<script>
  import { _, locale as appLocale } from '@sveltia/i18n';
  import { Button, Icon } from '@sveltia/ui';

  import ExternalReviewButton from '$lib/components/workflow/external-review-button.svelte';
  import { formatMonthDay } from '$lib/services/utils/date';
  import { getBaseName } from '$lib/services/utils/file';
  import { getRequestChanges } from '$lib/services/workflow/asset-branch';
  import { getAssetChangeLabel } from '$lib/services/workflow/asset-dialogs';
  import {
    canManageAssetRequest,
    canPublishAssetRequest,
    canReviewAssetRequestExternally,
    getNextAssetRequestStage,
  } from '$lib/services/workflow/asset-stages';
  import { WORKFLOW_STATUS_LABELS } from '$lib/services/workflow/constants';

  /**
   * @import { WorkflowPullRequest } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {WorkflowPullRequest} request Pull request holding the files.
   * @property {boolean} [busy] Whether an action is in flight for the pull request.
   * @property {boolean} [dragging] Whether the card is being dragged.
   * @property {() => void} [onDragStart] Drag start handler.
   * @property {() => void} [onDragEnd] Drag end handler.
   * @property {() => void} [onMove] Handler of the button that moves the files to the next stage.
   * @property {() => void} [onDiscard] Discard button click handler.
   * @property {() => void} [onPublish] Publish button click handler.
   */

  /** @type {Props} */
  let {
    request,
    busy = false,
    dragging = false,
    onDragStart = undefined,
    onDragEnd = undefined,
    onMove = undefined,
    onDiscard = undefined,
    onPublish = undefined,
  } = $props();

  // What the pull request changes: the files uploaded and deleted, and the metadata edited
  const names = $derived(
    getRequestChanges(request).map(({ path, kind }) =>
      getAssetChangeLabel(kind, getBaseName(path)),
    ),
  );
  // Full paths, as two files of the same name can be in different folders
  const paths = $derived(getRequestChanges(request).map(({ path }) => path));
  const allowed = $derived(canManageAssetRequest(request));
  const nextStage = $derived(getNextAssetRequestStage(request));
  const publishable = $derived(canPublishAssetRequest(request));
  // Opening the pull request changes nothing, so it’s offered even to a user who can’t manage it
  const reviewable = $derived(canReviewAssetRequestExternally(request));
</script>

<div
  role="listitem"
  data-asset-request
  class={['card', { dragging, static: !allowed }]}
  draggable={!busy && allowed}
  ondragstart={(/** @type {DragEvent} */ event) => {
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      // Some browsers require data to be set for the drag to start
      event.dataTransfer.setData('text/plain', request.branch);
    }

    onDragStart?.();
  }}
  ondragend={() => {
    onDragEnd?.();
  }}
>
  <span role="none" class="text">
    <span role="none" class="title">
      {_('asset_request_title', { values: { count: names.length } })}
    </span>
    <span role="none" class="files" title={paths.join('\n')}><bdi>{names.join(', ')}</bdi></span>
  </span>
  <footer role="none">
    <div role="none" class="meta">
      {#if request.author?.name}
        <span role="none" class="author"><bdi>{request.author.name}</bdi></span>
      {/if}
      <span role="none" class="date">
        {formatMonthDay(request.updatedDate, appLocale.current)}
      </span>
    </div>
    {#if allowed || reviewable}
      <div role="none" class="actions">
        {#if allowed}
          {#if nextStage}
            <Button
              variant="ghost"
              size="small"
              iconic
              disabled={busy}
              aria-label={_('asset_request_move_next', {
                values: { stage: _(WORKFLOW_STATUS_LABELS[nextStage]) },
              })}
              onclick={() => {
                onMove?.();
              }}
            >
              {#snippet startIcon()}
                <Icon name="arrow_forward" />
              {/snippet}
            </Button>
          {/if}
          <Button
            variant="ghost"
            size="small"
            iconic
            disabled={busy}
            aria-label={_('discard')}
            onclick={() => {
              onDiscard?.();
            }}
          >
            {#snippet startIcon()}
              <Icon name="delete" />
            {/snippet}
          </Button>
          {#if publishable}
            <Button
              variant="primary"
              size="small"
              iconic
              disabled={busy}
              aria-label={_('publish')}
              onclick={() => {
                onPublish?.();
              }}
            >
              {#snippet startIcon()}
                <Icon name="publish" />
              {/snippet}
            </Button>
          {/if}
        {/if}
        {#if reviewable}
          <ExternalReviewButton pullRequest={request} size="small" iconic disabled={busy} />
        {/if}
      </div>
    {/if}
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
    cursor: grab;

    &.dragging {
      opacity: 0.5;
    }

    &.static {
      cursor: default;
    }
  }

  .text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .title {
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
  }

  .files {
    font-size: var(--sui-font-size-md);
    line-height: 1.4;
    overflow-wrap: anywhere;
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
      min-width: 0;
      color: var(--sui-color-text-secondary);
      font-size: var(--sui-font-size-sm);
    }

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
