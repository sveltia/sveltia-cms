<script>
  import { _ } from '@sveltia/i18n';
  import { Icon, Menu, MenuItem, Spacer, Toolbar } from '@sveltia/ui';

  import PageContainerMainArea from '$lib/components/common/page-container-main-area.svelte';
  import PageContainer from '$lib/components/common/page-container.svelte';
  import SettingsDialogLoader from '$lib/components/global/settings-dialog-loader.svelte';
  import AccountMenu from '$lib/components/global/toolbar/items/account-menu.svelte';
  import HelpMenu from '$lib/components/global/toolbar/items/help-menu.svelte';
  import BranchSection from '$lib/components/menu/branch-section.svelte';
  import { getAdminSectionPath, getAdminSections } from '$lib/services/app/admin';
  import { customPages, openCustomPage } from '$lib/services/app/custom-pages';
  import { goto } from '$lib/services/app/navigation';
  import { prefs } from '$lib/services/user/prefs.svelte';

  // Listed here rather than in the bottom navigation, which has little room
  const adminSections = $derived(getAdminSections());

  // Only used if the screen is no longer small while this page is shown
  let showSettingsDialog = $state(false);
</script>

<PageContainer aria-label={_('menu')}>
  {#snippet main()}
    <PageContainerMainArea>
      {#snippet primaryToolbar()}
        <Toolbar variant="primary">
          <h2 role="none">{_('menu')}</h2>
          <Spacer flex />
        </Toolbar>
      {/snippet}
      {#snippet mainContent()}
        <div role="none" class="wrapper">
          {#if customPages.current.length}
            <section>
              <h3>{_('custom_pages')}</h3>
              <Menu ariaLabel={_('custom_pages')}>
                {#each customPages.current as page (page.id)}
                  <MenuItem
                    label={page.label}
                    onclick={() => {
                      openCustomPage(page);
                    }}
                  >
                    {#snippet startIcon()}
                      <Icon name={page.icon} />
                    {/snippet}
                  </MenuItem>
                {/each}
              </Menu>
            </section>
          {/if}
          {#if adminSections.length}
            <section>
              <h3>{_('administration')}</h3>
              <Menu ariaLabel={_('administration')}>
                {#each adminSections as { key, labelKey, icon } (key)}
                  <MenuItem
                    label={_(labelKey)}
                    onclick={() => {
                      goto(getAdminSectionPath(key), { transitionType: 'forwards' });
                    }}
                  >
                    {#snippet startIcon()}
                      <Icon name={icon} />
                    {/snippet}
                  </MenuItem>
                {/each}
              </Menu>
            </section>
          {/if}
          <BranchSection />
          <section>
            <h3>{_('account')}</h3>
            <AccountMenu
              onOpenSettings={() => {
                showSettingsDialog = true;
              }}
            />
          </section>
          {#if prefs.devModeEnabled}
            <section>
              <h3>{_('help')}</h3>
              <HelpMenu />
            </section>
          {/if}
        </div>
      {/snippet}
    </PageContainerMainArea>
  {/snippet}
</PageContainer>

<SettingsDialogLoader bind:open={showSettingsDialog} />

<style>
  .wrapper {
    overflow-y: auto;
    height: 100%;
    --sui-menu-border-width: 0;
    --sui-menu-border-radius: 0;
    --sui-menu-padding: 8px 0;
    --sui-menu-divider-margin: 4px 0;
  }

  h3 {
    padding: 8px 16px;
    background-color: var(--sui-color-background-tertiary);
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-md);
  }
</style>
