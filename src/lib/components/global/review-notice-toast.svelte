<!--
  @component
  Show the warning raised while a review is recorded, such as an approval the Git service has
  refused. The editor and the Editorial Workflow page both raise it, so it’s shown here, where it
  outlives either.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Toast } from '@sveltia/ui';
  import { untrack } from 'svelte';

  import { reviewNotice } from '$lib/services/workflow/reviews/state';

  let showToast = $state(false);
  let messageKey = $state('');
  /** Counted up for each notice, which restarts the timer of a toast still shown. */
  let count = $state(0);

  $effect(() => {
    const notice = reviewNotice.current;

    if (notice) {
      reviewNotice.current = undefined;
      messageKey = notice.key;
      showToast = true;
      // Read outside the effect’s tracking, as it’s written here
      untrack(() => {
        count += 1;
      });
    }
  });
</script>

{#if messageKey}
  <Toast id="review-notice-{count}" bind:show={showToast}>
    <Alert status="warning">{_(messageKey)}</Alert>
  </Toast>
{/if}
