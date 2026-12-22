<!--
  @component
  A toolbar menu that shows the branch the CMS works on and lets the user switch to another one,
  when the `other_branches` backend option is on.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Icon, Menu, MenuButton } from '@sveltia/ui';

  import BranchMenuItems from '$lib/components/global/toolbar/items/branch-menu-items.svelte';
  import { createBranchListState } from '$lib/services/backends/branch-list-state.svelte';
  import { branchSelection } from '$lib/services/backends/branch-selection';
  import { env } from '$lib/services/user/env.svelte';

  const branchList = createBranchListState();

  const visible = $derived(
    (!env.isSmallScreen || branchSelection.current.overridden) && branchList.available,
  );
</script>

<!-- The button is the only sign that the CMS works on another branch than usual, so it stays on a
small screen while that’s the case -->
{#if visible}
  <div role="none" class="wrapper">
    <MenuButton
      variant="ghost"
      popupPosition="bottom-right"
      class={branchSelection.current.overridden ? 'overridden' : ''}
      label={branchList.currentBranch || _('branch_menu')}
      tooltip={_('switch_branch')}
      aria-label={_('switch_branch')}
      onclick={branchList.load}
    >
      {#snippet startIcon()}
        <Icon name="fork_right" />
      {/snippet}
      {#snippet popup()}
        <Menu ariaLabel={_('branch_menu')}>
          <BranchMenuItems
            branches={branchList.branches}
            failed={branchList.failed}
            currentBranch={branchList.currentBranch}
          />
        </Menu>
      {/snippet}
    </MenuButton>
  </div>
{/if}

<style>
  .wrapper {
    display: contents;

    :global {
      .sui.menu-button.overridden {
        background-color: var(--sui-color-warning-background);
        color: var(--sui-color-warning-text);
      }
    }
  }
</style>
