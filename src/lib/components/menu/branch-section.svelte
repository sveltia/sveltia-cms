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
  import { backend } from '$lib/services/backends';
  import { listSelectableBranches } from '$lib/services/backends/branch-list';
  import {
    branchSelection,
    isBranchSwitchingEnabled,
  } from '$lib/services/backends/branch-selection';

  /** @type {string[] | undefined} */
  let branches = $state();
  let failed = $state(false);

  const fetchBranches = $derived(backend.current?.fetchBranches);
  const visible = $derived(!!fetchBranches && isBranchSwitchingEnabled());
  const currentBranch = $derived(
    branchSelection.current.branch ?? backend.current?.repository?.branch,
  );

  onMount(async () => {
    if (!fetchBranches || !isBranchSwitchingEnabled()) {
      return;
    }

    try {
      branches = await listSelectableBranches(fetchBranches);
    } catch {
      failed = true;
    }
  });
</script>

{#if visible}
  <section>
    <h3>{_('branch_menu')}</h3>
    <Menu ariaLabel={_('branch_menu')}>
      <BranchMenuItems {branches} {failed} {currentBranch} />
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
