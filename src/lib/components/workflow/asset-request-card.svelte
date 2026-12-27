<!--
  @component
  Render a draggable card for the files uploaded from the Asset Library that are waiting for review
  in a pull request, on the Editorial Workflow page. Dragging it to another column changes the
  status of the pull request, and the buttons review, publish or discard the files.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon } from '@sveltia/ui';

  import CardLayout from '$lib/components/workflow/card-layout.svelte';
  import ExternalReviewButton from '$lib/components/workflow/external-review-button.svelte';
  import ReviewBadge from '$lib/components/workflow/review-badge.svelte';
  import { getBaseName } from '$lib/services/utils/file';
  import { getRequestChanges } from '$lib/services/workflow/asset-branch';
  import { getAssetChangeLabel } from '$lib/services/workflow/asset-dialogs';
  import {
    canManageAssetRequest,
    canPublishAssetRequest,
    canReviewAssetRequestExternally,
    getAssetRequestStages,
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
   * @property {() => void} [onReview] Review button click handler.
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
    onReview = undefined,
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
  // Without a review stage there is nothing to review; anyone can read the reviews otherwise
  const hasReview = $derived(
    request.number !== undefined && getAssetRequestStages(request).length > 1,
  );
</script>

{#snippet actionButtons()}
  {#if hasReview}
    <Button
      variant="ghost"
      size="small"
      iconic
      disabled={busy}
      aria-label={_('workflow.review.review')}
      onclick={() => {
        onReview?.();
      }}
    >
      {#snippet startIcon()}
        <Icon name="rate_review" />
      {/snippet}
    </Button>
  {/if}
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
{/snippet}

<CardLayout
  pullRequest={request}
  movable={allowed}
  {busy}
  {dragging}
  assetRequest
  {onDragStart}
  {onDragEnd}
  actions={hasReview || allowed || reviewable ? actionButtons : undefined}
>
  <span role="none" class="text">
    <span role="none" class="title">
      {_('asset_request_title', { values: { count: names.length } })}
    </span>
    <span role="none" class="files" title={paths.join('\n')}><bdi>{names.join(', ')}</bdi></span>
  </span>
  <ReviewBadge pullRequest={request} />
</CardLayout>

<style>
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
</style>
