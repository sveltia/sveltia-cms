<!--
  @component
  A toolbar menu that shows the branch the CMS works on and lets the user switch to another one,
  when the `branches` backend option is on.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Icon, Menu, MenuButton, MenuItem, MenuItemRadio } from '@sveltia/ui';

  import { backend } from '$lib/services/backends';
  import { listSelectableBranches, switchBranch } from '$lib/services/backends/branch-list';
  import {
    branchSelection,
    isBranchSwitchingEnabled,
  } from '$lib/services/backends/branch-selection';
  import { env } from '$lib/services/user/env.svelte';

  /** @type {string[] | undefined} */
  let branches = $state();
  let loading = $state(false);
  let failed = $state(false);

  const fetchBranches = $derived(backend.current?.fetchBranches);
  const visible = $derived(
    (!env.isSmallScreen || branchSelection.current.overridden) &&
      !!fetchBranches &&
      isBranchSwitchingEnabled(),
  );
  const currentBranch = $derived(
    branchSelection.current.branch ?? backend.current?.repository?.branch,
  );

  /**
   * Fetch the branch list the first time the menu is opened.
   */
  const loadBranches = async () => {
    if (!fetchBranches || branches || loading) {
      return;
    }

    loading = true;
    failed = false;

    try {
      branches = await listSelectableBranches(fetchBranches);
    } catch {
      failed = true;
    } finally {
      loading = false;
    }
  };
</script>

<!-- The button is the only sign that the CMS works on another branch than usual, so it stays on a
small screen while that’s the case -->
{#if visible}
  <div role="none" class="wrapper">
    <MenuButton
      variant="ghost"
      popupPosition="bottom-right"
      class={branchSelection.current.overridden ? 'overridden' : ''}
      label={currentBranch || _('branch_menu')}
      tooltip={_('switch_branch')}
      aria-label={_('switch_branch')}
      onclick={loadBranches}
    >
      {#snippet startIcon()}
        <Icon name="fork_right" />
      {/snippet}
      {#snippet popup()}
        <Menu ariaLabel={_('branch_menu')}>
          {#if branches?.length}
            {#each branches as name (name)}
              <MenuItemRadio
                label={name}
                checked={name === currentBranch}
                onSelect={() => {
                  // The current branch, also the default one when none is configured, needs no
                  // reload
                  if (name !== currentBranch) {
                    switchBranch(name);
                  }
                }}
              />
            {/each}
          {:else}
            <MenuItem
              disabled
              label={loading || (!branches && !failed) ? _('loading_branches') : _('no_branches')}
            />
          {/if}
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
