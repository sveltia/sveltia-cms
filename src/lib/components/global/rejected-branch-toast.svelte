<!--
  @component
  Notify the user that the branch requested with the `branch` URL parameter isn’t available, so the
  configured branch is used instead.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Toast } from '@sveltia/ui';

  import { branchSelection } from '$lib/services/backends/branch-selection';

  let showToast = $state(!!branchSelection.current.rejected);
  /** Branch the toast has been shown for. */
  let shownBranch = branchSelection.current.rejected;

  $effect(() => {
    const { rejected } = branchSelection.current;

    if (rejected && rejected !== shownBranch) {
      shownBranch = rejected;
      showToast = true;
    }
  });
</script>

{#if branchSelection.current.rejected}
  <Toast bind:show={showToast}>
    <Alert status="warning">
      {_('branch_not_available', { values: { branch: branchSelection.current.rejected } })}
    </Alert>
  </Toast>
{/if}
