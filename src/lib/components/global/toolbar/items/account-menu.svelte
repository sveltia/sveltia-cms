<script>
  import { _ } from '@sveltia/i18n';
  import { AlertDialog, Divider, Menu, MenuItem } from '@sveltia/ui';

  import AppInstallMenuItem from '$lib/components/global/toolbar/items/app-install-menu-item.svelte';
  import ShortcutsMenuItem from '$lib/components/help/shortcuts-menu-item.svelte';
  import {
    getAdditions,
    getAdditionsProvider,
    getAdditionsProviderLabel,
  } from '$lib/services/app/additions';
  import { goto, openProductionSite } from '$lib/services/app/navigation';
  import { canShowMobileSignInDialog, showMobileSignInDialog } from '$lib/services/app/onboarding';
  import { settingsChunk } from '$lib/services/app/settings-loader';
  import { backend, backendName } from '$lib/services/backends';
  import { isDemoSite } from '$lib/services/backends/fs/demo';
  import { user } from '$lib/services/user/account.svelte';
  import { signOut } from '$lib/services/user/auth.svelte';
  import { env } from '$lib/services/user/env.svelte';
  import { prefs } from '$lib/services/user/prefs.svelte';
  import { openNewTab } from '$lib/services/utils/window';

  /**
   * @typedef {object} Props
   * @property {import('@sveltia/ui').MenuButton} [menuButton] Menu button.
   * @property {() => void} onOpenSettings Function to open the Settings dialog, used on a large
   * screen. The dialog has to be rendered outside of this menu, which may be in a popup.
   */

  /** @type {Props} */
  let { menuButton, onOpenSettings } = $props();

  /** Why linking an account on the Git host failed, if it did. */
  let linkError = $state('');

  /** Sveltia CMS Additions, whose chunk is loaded along with the backend if it’s enabled. */
  const additions = $derived(getAdditions());
  /** Git host the service can sign people in with, e.g. `github`; only read with the chunk. */
  const provider = $derived(getAdditionsProvider());
  /** Name of that Git host, e.g. `GitHub`, which the configuration only has with the chunk. */
  const providerLabel = $derived(additions ? getAdditionsProviderLabel() : '');
  const isLocalRepo = $derived(backendName.current === 'local');
  const isTestRepo = $derived(backendName.current === 'test-repo');
  const isDemo = $derived(isDemoSite(backendName.current));

  // The menu leads to the settings, so have them ready by the time they’re chosen
  settingsChunk.preload();
</script>

<Menu ariaLabel={_('account')}>
  <MenuItem
    label={isLocalRepo
      ? _('working_with_local_repo')
      : isDemo
        ? _('working_in_demo_mode')
        : isTestRepo
          ? _('working_with_test_repo')
          : user.account?.role
            ? _('additions.signed_in_as_x_with_role', {
                values: {
                  name: user.account.login,
                  role: _(`additions.users.roles.${user.account.role}`),
                },
              })
            : _('signed_in_as_x', { values: { name: user.account?.login } })}
    disabled={isLocalRepo || isTestRepo}
    onclick={() => {
      openNewTab(user.account?.profileURL);
    }}
  />
  <Divider />
  <MenuItem
    label={_('live_site')}
    onclick={() => {
      openProductionSite();
    }}
  />
  {#if prefs.devModeEnabled}
    <MenuItem
      label={_('git_repository')}
      disabled={!backend.current?.repository?.treeBaseURL}
      onclick={() => {
        openNewTab(backend.current?.repository?.treeBaseURL);
      }}
    />
  {/if}
  <Divider />
  <!--
    A local repository can be used without signing in to Sveltia CMS Additions. The password is
    changed in the Account settings panel
  -->
  {#if additions && !isLocalRepo}
    <!-- Someone with their own token for the Git host is the author of their commits -->
    {#if additions.additionsAuth.signInMethods.includes(provider) && !user.account?.ownGitToken}
      <MenuItem
        label={_('additions.link_account', { values: { service: providerLabel } })}
        onclick={async () => {
          try {
            await additions.linkProviderAccount();
          } catch (/** @type {any} */ ex) {
            linkError = ex.cause?.message ?? ex.message;
          }
        }}
      />
    {/if}
  {/if}
  <MenuItem
    label={_('settings')}
    onclick={() => {
      if (env.isSmallScreen) {
        goto('/settings', { transitionType: 'forwards' });
      } else {
        onOpenSettings();
      }
    }}
  />
  <!-- When dev mode is enabled, the shortcuts menu item appears in the Help menu -->
  {#if !prefs.devModeEnabled}
    <ShortcutsMenuItem {menuButton} />
  {/if}
  {#if canShowMobileSignInDialog.current}
    <MenuItem
      label={_('sign_in_with_mobile')}
      onclick={() => {
        showMobileSignInDialog.current = true;
      }}
    />
  {/if}
  <AppInstallMenuItem />
  <Divider />
  <MenuItem
    label={_('sign_out')}
    onclick={async () => {
      // Wait a bit before the menu is closed
      window.requestAnimationFrame(() => {
        signOut();
      });
    }}
  />
</Menu>

<AlertDialog
  open={!!linkError}
  title={_('additions.link_account_error', { values: { service: providerLabel } })}
  onClose={() => {
    linkError = '';
  }}
>
  {linkError}
</AlertDialog>
