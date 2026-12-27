<!--
  @component
  The conversation about a pull request: reviews with their field comments, general comments and
  the threads started on the Git service, with a box to add a comment. The activity is read when
  it’s shown, and again with the Refresh button.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button } from '@sveltia/ui';
  import { untrack } from 'svelte';

  import ReviewComposer from '$lib/components/workflow/reviews/review-composer.svelte';
  import ReviewFieldComment from '$lib/components/workflow/reviews/review-field-comment.svelte';
  import ReviewMessage from '$lib/components/workflow/reviews/review-message.svelte';
  import ReviewThread from '$lib/components/workflow/reviews/review-thread.svelte';
  import ReviewVisibilityNote from '$lib/components/workflow/reviews/review-visibility-note.svelte';
  import { addReviewComment, loadReviewActivity } from '$lib/services/workflow/operations';
  import { reviewActivities } from '$lib/services/workflow/reviews/state';
  import { getReviewTimeline } from '$lib/services/workflow/reviews/timeline';

  /**
   * @import { WorkflowPullRequest } from '$lib/types/private';
   * @import { ReviewPermissions } from '$lib/services/workflow/reviews/permissions';
   * @import { FieldComment } from '$lib/services/workflow/reviews/records';
   */

  /**
   * @typedef {object} Props
   * @property {WorkflowPullRequest} pullRequest Pull request with a number.
   * @property {ReviewPermissions} permissions Permissions.
   * @property {(comment: FieldComment) => (() => void) | undefined} [getFieldHandler] Function
   * that returns how to jump to what a comment is on, or `undefined` if it can’t be shown.
   */

  /** @type {Props} */
  let { pullRequest, permissions, getFieldHandler = undefined } = $props();

  const number = $derived(pullRequest.number);
  const activityState = $derived(reviewActivities.current[/** @type {number} */ (number)]);
  const entries = $derived(getReviewTimeline(pullRequest));

  /**
   * Read the activity, the failures of which are recorded in its state.
   * @param {boolean} [force] Whether to read it again.
   */
  const load = async (force = false) => {
    try {
      await loadReviewActivity(pullRequest, { force });
    } catch (ex) {
      // The chunk itself couldn’t be loaded
      // eslint-disable-next-line no-console
      console.error(ex);
    }
  };

  $effect(() => {
    void number;
    untrack(() => load());
  });
</script>

<div role="none" class="timeline">
  <div role="none" class="toolbar">
    <Button
      variant="tertiary"
      size="small"
      label={_('workflow.review.refresh')}
      disabled={activityState?.status === 'loading'}
      onclick={() => {
        load(true);
      }}
    />
  </div>
  {#if permissions.canComment}
    <ReviewVisibilityNote {pullRequest} />
  {/if}
  <div role="status" class="status">
    {#if activityState?.status === 'loading' && !activityState.activity}
      {_('loading')}
    {:else if activityState?.status === 'loaded' && !entries.length}
      {_('workflow.review.empty')}
    {/if}
  </div>
  {#if activityState?.status === 'error'}
    <div role="alert" class="error">
      {_('workflow.review.load_failed')}
      <Button
        variant="secondary"
        size="small"
        label={_('try_again')}
        onclick={() => {
          load(true);
        }}
      />
    </div>
  {/if}
  {#if entries.length}
    <ol class="entries">
      {#each entries as entry (`${entry.type}-${entry.id}`)}
        <li>
          {#if entry.type === 'thread'}
            <ReviewThread {pullRequest} thread={entry} canComment={permissions.canComment} />
          {:else if entry.type === 'review'}
            <ReviewMessage
              author={entry.author}
              date={entry.date}
              text={entry.text}
              outsider={entry.outsider}
              verdict={entry.verdict}
              notes={[
                ...(entry.outdated ? [_('workflow.review.outdated')] : []),
                ...(entry.dismissed ? [_('workflow.review.dismissed')] : []),
              ]}
            >
              {#each entry.fieldComments as comment (comment.id)}
                <ReviewFieldComment
                  {pullRequest}
                  {comment}
                  canComment={permissions.canComment}
                  onSelect={getFieldHandler?.(comment)}
                />
              {/each}
            </ReviewMessage>
          {:else}
            <ReviewMessage
              author={entry.author}
              date={entry.date}
              text={entry.text}
              outsider={entry.outsider}
            />
          {/if}
        </li>
      {/each}
    </ol>
  {/if}
  {#if permissions.canComment}
    <ReviewComposer
      label={_('workflow.review.add_comment_label')}
      submitLabel={_('workflow.review.add_comment')}
      onSubmit={(text) => addReviewComment(pullRequest, text)}
    />
  {/if}
</div>

<style>
  .timeline {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .toolbar {
    display: flex;
    justify-content: flex-end;
  }

  .status {
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);

    &:empty {
      display: none;
    }
  }

  .error {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    color: var(--sui-color-error-text);
    font-size: var(--sui-font-size-sm);
  }

  .entries {
    display: flex;
    flex-direction: column;
    gap: 16px;
    margin: 0;
    padding: 0;
    list-style: none;

    li + li {
      border-top: 1px solid var(--sui-color-border-secondary);
      padding-top: 16px;
    }
  }
</style>
