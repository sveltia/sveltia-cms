<!--
  @component
  The section of the Menu page, shown on small screens, that lists the branches the user can switch
  to, when the `other_branches` backend option is on. The toolbar’s branch menu takes its place on
  larger screens.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Menu } from '@sveltia/ui';
  import { onMount } from 'svelte';

  import BranchMenuItems from '$lib/components/global/toolbar/items/branch-menu-items.svelte';
  import { createBranchListState } from '$lib/services/backends/branch-list-state.svelte';

  const branchList = createBranchListState();

  onMount(() => {
    if (branchList.available) {
      branchList.load();
    }
  });
</script>

{#if branchList.available}
  <section>
    <h3>{_('branch_menu')}</h3>
    <Menu ariaLabel={_('branch_menu')}>
      <BranchMenuItems
        branches={branchList.branches}
        failed={branchList.failed}
        currentBranch={branchList.currentBranch}
      />
    </Menu>
  </section>
{/if}

<style>
  h3 {
    padding: 8px 16px;
    background-color: var(--sui-color-background-tertiary);
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-md);
  }
</style>
