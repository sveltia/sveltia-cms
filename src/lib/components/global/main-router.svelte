<script>
  import { onMount } from 'svelte';

  import AdminPage from '$lib/components/admin/admin-page.svelte';
  import AssetsPage from '$lib/components/assets/assets-page.svelte';
  import CloudinaryIframe from '$lib/components/assets/browser/cloudinary-iframe.svelte';
  import ImagekitIframe from '$lib/components/assets/browser/imagekit-iframe.svelte';
  import AssetUpdatesToast from '$lib/components/assets/shared/asset-updates-toast.svelte';
  import UploadAssetsConfirmDialog from '$lib/components/assets/shared/upload-assets-confirm-dialog.svelte';
  import UploadAssetsDialog from '$lib/components/assets/shared/upload-assets-dialog.svelte';
  import ContentsPage from '$lib/components/contents/contents-page.svelte';
  import TranslatorApiKeyDialog from '$lib/components/contents/details/editor/translator-api-key-dialog.svelte';
  import ContentUpdatesToast from '$lib/components/contents/shared/content-updates-toast.svelte';
  import EntryParseErrorsToast from '$lib/components/contents/shared/entry-parse-errors-toast.svelte';
  import CustomPage from '$lib/components/custom-pages/custom-page.svelte';
  import DemoWelcomeDialog from '$lib/components/global/demo-welcome-dialog.svelte';
  import ChangeSetInfobar from '$lib/components/global/infobars/change-set-infobar.svelte';
  import LiveReloadInfobar from '$lib/components/global/infobars/live-reload-infobar.svelte';
  import MobilePromoInfobar from '$lib/components/global/infobars/mobile-promo-infobar.svelte';
  import NewLanguageInfobar from '$lib/components/global/infobars/new-language-infobar.svelte';
  import OtherBranchInfobar from '$lib/components/global/infobars/other-branch-infobar.svelte';
  import PendingConfigInfobar from '$lib/components/global/infobars/pending-config-infobar.svelte';
  import LocalGitNoticeToast from '$lib/components/global/local-git-notice-toast.svelte';
  import NotFoundPage from '$lib/components/global/not-found-page.svelte';
  import RejectedBranchToast from '$lib/components/global/rejected-branch-toast.svelte';
  import SettingsPageLoader from '$lib/components/global/settings-page-loader.svelte';
  import BottomNavigation from '$lib/components/global/toolbar/bottom-navigation.svelte';
  import GlobalToolbar from '$lib/components/global/toolbar/global-toolbar.svelte';
  import MenuPage from '$lib/components/menu/menu-page.svelte';
  import MobileSignInDialog from '$lib/components/menu/mobile-sign-in-dialog.svelte';
  import SearchPage from '$lib/components/search/search-page.svelte';
  import WorkflowPageLoader from '$lib/components/workflow/workflow-page-loader.svelte';
  import { getAdditions } from '$lib/services/app/additions';
  import { getAdminSections } from '$lib/services/app/admin';
  import { getCustomPageId, selectedCustomPageId } from '$lib/services/app/custom-pages';
  import {
    parseLocation,
    redirectLegacyEntryLink,
    resolveRoute,
    selectedPageName,
  } from '$lib/services/app/navigation';
  import { canShowMobileSignInDialog } from '$lib/services/app/onboarding';
  import { searchMode } from '$lib/services/search';
  import { env } from '$lib/services/user/env.svelte';

  /**
   * Page name used while the URL matches none of the routes below. It’s deliberately not a route
   * itself, so `#/not-found` is a dead link like any other unknown path.
   */
  const NOT_FOUND_PAGE_NAME = 'not-found';

  /** @type {Record<string, any>} */
  const pages = $derived({
    collections: ContentsPage,
    assets: AssetsPage,
    search: env.isSmallScreen
      ? SearchPage
      : searchMode.current
        ? { contents: ContentsPage, assets: AssetsPage }[searchMode.current]
        : SearchPage,
    workflow: WorkflowPageLoader,
    pages: CustomPage,
    // Only for those who can see any of its sections; for anyone else, it’s a dead link
    ...(getAdminSections().length ? { admin: AdminPage } : {}),
    // For small screens
    menu: MenuPage,
    settings: SettingsPageLoader,
  });

  const SelectedPage = $derived.by(() => {
    const name = selectedPageName.current;

    if (name === NOT_FOUND_PAGE_NAME) {
      return NotFoundPage;
    }

    // A page that’s no longer offered, e.g. Administration once developer mode is turned off, can’t
    // be found any more. Nothing is selected until the route is first resolved
    return pages[name] ?? (name ? NotFoundPage : undefined);
  });

  /**
   * Select one of the pages given the URL path.
   */
  const selectPage = () => {
    // A Netlify/Decap CMS shorthand link to an entry has to be caught before the route is resolved,
    // which would otherwise drop the user on the collection list with no sign of where they meant
    // to go. The redirect triggers another `hashchange`, so this runs again with the real route
    if (redirectLegacyEntryLink()) {
      return;
    }

    const { path } = parseLocation();
    const route = resolveRoute(path, Object.keys(pages));

    // The custom page is looked up by the page itself, as it may be registered after the app has
    // been mounted
    selectedCustomPageId.current = getCustomPageId(path);

    if ('redirect' in route) {
      window.location.replace(route.redirect);

      return;
    }

    if ('notFound' in route) {
      selectedPageName.current = NOT_FOUND_PAGE_NAME;
      searchMode.current = null;

      return;
    }

    if (selectedPageName.current !== route.pageName) {
      selectedPageName.current = route.pageName;
    }

    if (route.searchMode !== undefined) {
      searchMode.current = route.searchMode;
    }
  };

  onMount(() => {
    selectPage();

    // With Sveltia CMS Additions, entry locks, comment counts and credentials are shared, and the
    // GitHub token kept fresh, while the user is signed in, which is while this is mounted. Its
    // chunk was loaded along with the backend, before the user could sign in
    return getAdditions()?.startSession();
  });
</script>

<svelte:window
  onhashchange={() => {
    selectPage();
  }}
/>

<LiveReloadInfobar />
<NewLanguageInfobar />
<PendingConfigInfobar />
<OtherBranchInfobar />
<ChangeSetInfobar />

{#if canShowMobileSignInDialog.current}
  <MobilePromoInfobar />
  <MobileSignInDialog />
{/if}

{#if !env.isSmallScreen}
  <GlobalToolbar />
{/if}

<div role="none" class="page-root">
  <SelectedPage />
</div>

{#if env.isSmallScreen}
  <BottomNavigation />
{/if}

<UploadAssetsDialog />
<UploadAssetsConfirmDialog />
<AssetUpdatesToast />
<ContentUpdatesToast />
<TranslatorApiKeyDialog />
<EntryParseErrorsToast />
<LocalGitNoticeToast />
<RejectedBranchToast />
<DemoWelcomeDialog />
<CloudinaryIframe />
<ImagekitIframe />

<style>
  .page-root {
    position: relative;
    flex: auto;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    view-transition-name: page-root;
  }
</style>
