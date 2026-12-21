<!--
  @component
  The items of a branch menu: the branches the user can switch to, or a message while they are
  loading or when there are none. It’s shared by the toolbar’s branch menu and the Branch section of
  the Menu page.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { MenuItem, MenuItemRadio } from '@sveltia/ui';

  import { switchBranch } from '$lib/services/backends/branch-list';

  /**
   * @typedef {object} Props
   * @property {string[] | undefined} branches Branch names, or `undefined` until they are loaded.
   * @property {boolean} failed Whether loading the branches has failed.
   * @property {string | undefined} currentBranch Branch the CMS works on.
   */

  /** @type {Props} */
  const { branches, failed, currentBranch } = $props();
</script>

{#if branches?.length}
  {#each branches as name (name)}
    <MenuItemRadio
      label={name}
      checked={name === currentBranch}
      onSelect={() => {
        switchBranch(name);
      }}
    />
  {/each}
{:else}
  <MenuItem disabled label={!branches && !failed ? _('loading_branches') : _('no_branches')} />
{/if}
