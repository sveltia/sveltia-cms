<!--
  @component
  Reviewing a change set or the files changed in the Asset Library: the list of what’s changed,
  given by the parent with a comment button on each item, a summary with the buttons to comment, ask
  for changes or approve, who has been asked to review and the conversation.

  What has been written is kept per branch, so it’s still there after leaving the page or closing
  the dialog. The parent renders one of these for each branch.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Button } from '@sveltia/ui';
  import { untrack } from 'svelte';

  import ReviewActions from '$lib/components/workflow/reviews/review-actions.svelte';
  import ReviewForm from '$lib/components/workflow/reviews/review-form.svelte';
  import ReviewRequests from '$lib/components/workflow/reviews/review-requests.svelte';
  import ReviewTimeline from '$lib/components/workflow/reviews/review-timeline.svelte';
  import { submitRequestReview } from '$lib/services/workflow/operations';
  import {
    isAssumedBranchAuthor,
    loadBranchAuthor,
  } from '$lib/services/workflow/reviews/branch-author';
  import { ReviewDraft } from '$lib/services/workflow/reviews/draft.svelte';
  import { getReviewPermissions } from '$lib/services/workflow/reviews/permissions';
  import { requestDrafts } from '$lib/services/workflow/reviews/state';
  import { getReviewErrorMessage } from '$lib/services/workflow/reviews/view';

  /**
   * @import { Snippet } from 'svelte';
   * @import { ReviewVerdict, WorkflowPullRequest, WorkflowStatus } from '$lib/types/private';
   * @import { FieldComment } from '$lib/services/workflow/reviews/records';
   */

  /**
   * @typedef {object} Props
   * @property {WorkflowPullRequest} pullRequest Pull request with a number.
   * @property {(status: WorkflowStatus, options?: { reviewBody?: string }) => Promise<unknown>
   * } move Function that changes the review stage.
   * @property {string[]} paths CMS paths of the files listed, which comments are kept with.
   * @property {Snippet<[ReviewDraft]>} children List of the changes, with a comment button for each
   * item writing to the given draft.
   * @property {(comment: FieldComment) => (() => void) | undefined} [getFieldHandler] See
   * `<ReviewTimeline>`.
   * @property {boolean} [disabled] Whether verdicts can’t be given for now.
   * @property {boolean} [submitting] Whether a review is being sent.
   * @property {() => void} [onSubmitted] Called once a review has been sent.
   */

  /** @type {Props} */
  let {
    pullRequest,
    move,
    paths,
    children,
    getFieldHandler = undefined,
    disabled = false,
    submitting = $bindable(false),
    onSubmitted = undefined,
  } = $props();

  /**
   * Get what has been written about this branch, or start afresh. Without anything written, the
   * commit reviewed is the one shown now.
   * @returns {{ draft: ReviewDraft, headSHA?: string }} Saved review.
   */
  const restore = () => {
    const { branch, headSHA } = pullRequest;
    let saved = requestDrafts.get(branch);

    if (!saved || saved.draft.submitted) {
      saved = { draft: new ReviewDraft() };
    }

    if (!saved.draft.dirty) {
      saved.headSHA = headSHA;
    }

    requestDrafts.set(branch, saved);

    return saved;
  };

  const initial = restore();
  let draft = $state.raw(initial.draft);
  /** Head commit the review is about. */
  let shownHead = $state.raw(initial.headSHA);

  const moved = $derived(shownHead !== pullRequest.headSHA);
  const isBranchAuthor = $derived(isAssumedBranchAuthor(pullRequest));
  const permissions = $derived(getReviewPermissions(pullRequest, { isBranchAuthor }));

  $effect(() => {
    void pullRequest.headSHA;

    untrack(() => loadBranchAuthor(pullRequest));
  });

  /**
   * Take the latest commit as the one reviewed, dropping the comments on files no longer changed,
   * which there would be no way to see.
   */
  const showLatest = () => {
    shownHead = pullRequest.headSHA;
    requestDrafts.set(pullRequest.branch, { draft, headSHA: shownHead });

    Object.entries(draft.comments).forEach(([key, { path }]) => {
      if (!paths.includes(path)) {
        draft.remove(key);
      }
    });
  };

  /**
   * Send the review.
   * @param {ReviewVerdict} verdict Outcome.
   */
  const submit = async (verdict) => {
    submitting = true;

    const sent = await draft.submit(
      verdict,
      (content) =>
        submitRequestReview({
          ...content,
          pullRequest,
          reviewedHeadSHA: shownHead,
          move,
          isBranchAuthor,
        }),
      (ex) => getReviewErrorMessage(ex, 'workflow.review.failed'),
    );

    submitting = false;

    if (sent) {
      draft = new ReviewDraft();
      shownHead = pullRequest.headSHA;
      requestDrafts.set(pullRequest.branch, { draft, headSHA: shownHead });
      onSubmitted?.();
    }
  };
</script>

<div role="none" class="request-review">
  {#if moved}
    <Alert status="warning">
      {_('workflow.review.files_changed')}
      <Button
        variant="secondary"
        size="small"
        label={_('workflow.review.show_latest')}
        onclick={showLatest}
      />
    </Alert>
  {/if}
  {@render children(draft)}
  {#if permissions.canComment}
    <section aria-label={_('workflow.review.review')}>
      <ReviewForm {draft} />
      <div role="none" class="actions">
        <ReviewActions
          {draft}
          {permissions}
          disabled={moved || disabled}
          onSubmit={(verdict) => {
            submit(verdict);
          }}
        />
      </div>
    </section>
  {/if}
  <ReviewRequests {pullRequest} canRequest={permissions.canRequestReviewers} />
  <ReviewTimeline {pullRequest} {permissions} {getFieldHandler} />
</div>

<style>
  .request-review {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
  }
</style>
