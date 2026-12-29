<!--
  @component
  Verdict of the reviews of a pull request, with the names of the reviewers, and whether the
  signed-in user is asked for a review. Shown on the cards of the Editorial Workflow page. Renders
  nothing without review data.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import StatusPill from '$lib/components/common/status-pill.svelte';
  import { formatReviewerNames } from '$lib/services/workflow/reviews/badge';
  import { getReviewSummary } from '$lib/services/workflow/reviews/summary';

  /**
   * @import { WorkflowPullRequest } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {WorkflowPullRequest} pullRequest Pull request.
   */

  /** @type {Props} */
  let { pullRequest } = $props();

  const summary = $derived(getReviewSummary(pullRequest));
  const approved = $derived(summary.verdict === 'approved');
  // The names are written out, so they’re available without hovering
  const names = $derived(
    formatReviewerNames(approved ? summary.approvedBy : summary.changesRequestedBy),
  );
</script>

{#if summary.verdict || summary.reviewRequested}
  <div role="none" class="review-badge">
    {#if summary.verdict}
      <p>
        <StatusPill
          tone={approved ? 'success' : 'warning'}
          icon={approved ? 'check_circle' : 'feedback'}
          label={_(`workflow.review_badge.${summary.verdict}`)}
        />
        <span role="none" class="detail">
          {_('workflow.review_badge.by', { values: { names } })}
        </span>
        {#if summary.updatedSince}
          <span role="none" class="detail">({_('workflow.review_badge.updated_since')})</span>
        {/if}
      </p>
    {/if}
    {#if summary.reviewRequested}
      <p>
        <StatusPill
          tone="info"
          icon="rate_review"
          label={_('workflow.review_badge.review_requested')}
        />
      </p>
    {/if}
  </div>
{/if}

<style>
  .review-badge {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 8px;

    p {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 2px 6px;
      margin: 0;
      min-width: 0;
    }
  }

  .detail {
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
    overflow-wrap: anywhere;
  }
</style>
