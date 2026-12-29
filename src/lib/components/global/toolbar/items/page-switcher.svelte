<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon, SelectButton, SelectButtonGroup } from '@sveltia/ui';

  import BadgedIcon from '$lib/components/common/badged-icon.svelte';
  import { getAdminLink } from '$lib/services/app/admin';
  import {
    customPages,
    openCustomPage,
    selectedCustomPageId,
  } from '$lib/services/app/custom-pages';
  import { goto, selectedPageName } from '$lib/services/app/navigation';
  import { getToolbarPages } from '$lib/services/app/toolbar-pages';
  import {
    enabledCloudServices,
    getCloudServicePath,
    selectedCloudService,
  } from '$lib/services/assets/external';
  import { linkedAssets, linkedFilesService } from '$lib/services/assets/external/linked';
  import { allAssetFolders, selectedAssetFolder } from '$lib/services/assets/folders';
  import { getAssetLibraryPath } from '$lib/services/assets/route';
  import { adminSingletonOpen } from '$lib/services/contents/collection/admin-singletons';
  import { showContentOverlay } from '$lib/services/contents/editor';
  import { searchMode } from '$lib/services/search';
  import { env } from '$lib/services/user/env.svelte';
  import { workflowEnabled } from '$lib/services/workflow';
  import { reviewCount } from '$lib/services/workflow/review-count';
  import { workflowPageLabelKey } from '$lib/services/workflow/stages';

  /**
   * Link to the Asset Library: the folder list on small screens, otherwise the location shown
   * last, falling back to All Assets or, when no asset folder is configured, the first external
   * location or Linked Files.
   */
  const assetsLink = $derived.by(() => {
    if (env.isSmallScreen) {
      return '/assets';
    }

    if (selectedCloudService.current) {
      return getCloudServicePath(selectedCloudService.current);
    }

    if (allAssetFolders.current.length) {
      return getAssetLibraryPath(selectedAssetFolder.current?.internalPath);
    }

    return getCloudServicePath(enabledCloudServices.current[0] ?? linkedFilesService);
  });

  /**
   * Custom pages listed here. On small screens, they’re listed on the Menu page instead, as the
   * bottom navigation has little room.
   */
  const listedCustomPages = $derived(env.isSmallScreen ? [] : customPages.current);
  /**
   * Custom pages opening in a new tab, which are not pages to switch to, so they’re listed after
   * the page buttons.
   */
  const customLinks = $derived(listedCustomPages.filter(({ newTab }) => newTab));

  // The editor is on the Content Library page, while a singleton with the `admin` option belongs to
  // Administration
  const editingAdminSingleton = $derived(showContentOverlay.current && adminSingletonOpen.current);

  const pages = $derived(
    getToolbarPages({
      selectedPageName: editingAdminSingleton ? 'admin' : selectedPageName.current,
      searchMode: editingAdminSingleton ? null : searchMode.current,
      // Hide the Assets page if there is nothing to show: no asset folder, no external location and
      // no linked file
      hasAssets: !!(
        allAssetFolders.current.length ||
        enabledCloudServices.current.length ||
        linkedAssets.current.length
      ),
      assetsLink,
      workflowEnabled: workflowEnabled.current,
      workflowLabelKey: workflowPageLabelKey.current,
      reviewCount: reviewCount.current,
      adminLink: getAdminLink(),
      customPages: listedCustomPages.filter(({ newTab }) => !newTab),
      selectedCustomPageId: selectedCustomPageId.current,
      isSmallScreen: env.isSmallScreen,
    }),
  );
</script>

<div role="none" class="wrapper">
  <SelectButtonGroup ariaLabel={_('switch_page')} aria-controls="page-container">
    {#each pages as { key, label, icon, link, selected, badge }, index (key)}
      <SelectButton
        variant="ghost"
        iconic
        {selected}
        tooltip={label}
        aria-label={label}
        keyShortcuts={index < 9 ? `Alt+${index + 1}` : undefined}
        onclick={() => {
          goto(link);
        }}
      >
        {#snippet startIcon()}
          <BadgedIcon name={icon} count={badge} />
        {/snippet}
      </SelectButton>
    {/each}
  </SelectButtonGroup>
  {#each customLinks as page (page.id)}
    <Button
      variant="ghost"
      iconic
      tooltip={page.label}
      aria-label={page.label}
      onclick={() => {
        openCustomPage(page);
      }}
    >
      {#snippet startIcon()}
        <Icon name={page.icon} />
      {/snippet}
    </Button>
  {/each}
</div>

<style>
  .wrapper {
    display: contents;

    :global {
      .sui.select-button-group {
        gap: 4px;

        @media (width < 768px) {
          justify-content: space-evenly;
          width: 100%;
        }
      }

      .sui.button {
        border-radius: var(--sui-button-md-border-radius) !important;
      }
    }
  }
</style>
