<!--
  @component
  Note telling who can read what is written in a review: it’s posted on the Git service, so that’s
  everyone if the repository is public. The Conversation panel of Sveltia CMS Additions, whose
  comments stay in the CMS, has a note of its own.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import { backend } from '$lib/services/backends';
  import { isBotSession } from '$lib/services/workflow/reviews/session';
  import { getReviewVisibility } from '$lib/services/workflow/reviews/view';

  /**
   * @import { WorkflowPullRequest } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {WorkflowPullRequest} pullRequest Pull request.
   */

  /** @type {Props} */
  let { pullRequest } = $props();
</script>

<p class="note">
  {_(`workflow.review.visibility_${getReviewVisibility(pullRequest)}`, {
    values: { service: backend.current?.repository?.label ?? '' },
  })}
  {#if isBotSession()}
    {_('workflow.review.visibility_signature')}
  {/if}
</p>

<style>
  .note {
    margin: 0;
    color: var(--sui-color-text-tertiary);
    font-size: var(--sui-font-size-sm);
  }
</style>
