<!--
  @component
  What the Review panel of the entry editor shows for an unpublished entry: the Review button, who
  has been asked to review and the conversation.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button } from '@sveltia/ui';
  import { untrack } from 'svelte';

  import ReviewDialog from '$lib/components/workflow/reviews/review-dialog.svelte';
  import ReviewRequests from '$lib/components/workflow/reviews/review-requests.svelte';
  import ReviewTimeline from '$lib/components/workflow/reviews/review-timeline.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { highlightEditorField } from '$lib/services/contents/editor/fields';
  import { fieldUpdatePending } from '$lib/services/contents/editor/pending';
  import { getUnpublishedEntryByDraft } from '$lib/services/workflow';
  import {
    isAssumedBranchAuthor,
    loadBranchAuthor,
  } from '$lib/services/workflow/reviews/branch-author';
  import { getReviewPermissions } from '$lib/services/workflow/reviews/permissions';
  import { getFieldTarget } from '$lib/services/workflow/reviews/view';

  /**
   * @import { FieldComment } from '$lib/services/workflow/reviews/records';
   */

  /**
   * @typedef {object} Props
   * @property {typeof highlightEditorField} [onSelectField] Called when the field a comment is on
   * is selected. Defaults to highlighting it in the editor.
   */

  /** @type {Props} */
  let { onSelectField = highlightEditorField } = $props();

  const entryDraft = getEntryDraftContext();
  const id = $props.id();

  let showDialog = $state(false);

  const draft = $derived(entryDraft.current);
  const entry = $derived(draft ? getUnpublishedEntryByDraft(draft) : undefined);
  const pullRequest = $derived(entry?.workflow.pullRequest);
  /* v8 ignore start -- only read within `{#if entry}` */
  const isBranchAuthor = $derived(entry ? isAssumedBranchAuthor(entry) : true);
  const permissions = $derived(entry ? getReviewPermissions(entry, { isBranchAuthor }) : undefined);
  /* v8 ignore stop */
  const unsaved = $derived(!!entryDraft.modified || fieldUpdatePending.current);

  $effect(() => {
    void pullRequest?.headSHA;

    untrack(() => {
      if (entry) {
        loadBranchAuthor(entry);
      }
    });
  });

  /**
   * Get how to jump to the field a comment is on.
   * @param {FieldComment} comment Comment.
   * @returns {(() => void) | undefined} Function, or `undefined` if the field isn’t there.
   */
  const getFieldHandler = (comment) => {
    const target = getFieldTarget(draft, comment);

    return target ? () => onSelectField(target) : undefined;
  };
</script>

<div role="none" class="review-panel">
  {#if entry && pullRequest?.number !== undefined && permissions}
    {#if permissions.canComment}
      <div role="none" class="review-button">
        <Button
          variant="primary"
          label={_('workflow.review.review')}
          disabled={unsaved}
          aria-describedby={unsaved ? `${id}-unsaved` : undefined}
          onclick={() => {
            showDialog = true;
          }}
        />
        {#if unsaved}
          <p id="{id}-unsaved">{_('workflow.review.unsaved')}</p>
        {/if}
      </div>
    {/if}
    <ReviewRequests {pullRequest} canRequest={permissions.canRequestReviewers} />
    <ReviewTimeline {pullRequest} {permissions} {getFieldHandler} />
    <ReviewDialog bind:open={showDialog} {entry} {isBranchAuthor} />
  {:else}
    <p class="empty">{_('workflow.review.nothing_to_review')}</p>
  {/if}
</div>

<style>
  .review-panel {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 12px;

    p {
      margin: 0;
      color: var(--sui-color-text-secondary);
      font-size: var(--sui-font-size-sm);
    }
  }

  .review-button {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
  }
</style>
