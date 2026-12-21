<!--
  @component
  Tells the user on a small screen that the CMS works on a branch other than the configured one.
  The toolbar’s branch button, which is highlighted in that case, isn’t there on a small screen.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Infobar } from '@sveltia/ui';

  import { branchSelection } from '$lib/services/backends/branch-selection';
  import { env } from '$lib/services/user/env.svelte';

  const { branch, overridden } = $derived(branchSelection.current);
</script>

{#if env.isSmallScreen && overridden && branch}
  <Infobar status="warning">
    {_('other_branch_notice', { values: { branch } })}
  </Infobar>
{/if}
