<!--
  @component
  Warn whoever is about to publish a pull request that a reviewer has asked for changes, or hasn’t
  seen the latest ones. It doesn’t prevent publishing. Renders nothing if neither is the case.
-->
<script>
  import { Alert } from '@sveltia/ui';

  import { getReviewWarning } from '$lib/services/workflow/reviews/badge';

  /**
   * @import { WorkflowPullRequest } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {WorkflowPullRequest} [pullRequest] Pull request being published.
   */

  /** @type {Props} */
  let { pullRequest = undefined } = $props();

  const warning = $derived(getReviewWarning(pullRequest));
</script>

{#if warning}
  <Alert status="warning">{warning}</Alert>
{/if}
