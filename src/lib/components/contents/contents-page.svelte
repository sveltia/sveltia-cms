<script>
  import { _, locale as appLocale } from '@sveltia/i18n';
  import { onMount, untrack } from 'svelte';

  import PageContainerMainArea from '$lib/components/common/page-container-main-area.svelte';
  import PageContainer from '$lib/components/common/page-container.svelte';
  import BackupFeedback from '$lib/components/contents/details/backup-feedback.svelte';
  import ContentDetailsOverlay from '$lib/components/contents/details/content-details-overlay.svelte';
  import EntryList from '$lib/components/contents/list/entry-list.svelte';
  import FileList from '$lib/components/contents/list/file-list.svelte';
  import PrimarySidebar from '$lib/components/contents/list/primary-sidebar.svelte';
  import PrimaryToolbar from '$lib/components/contents/list/primary-toolbar.svelte';
  import SecondarySidebar from '$lib/components/contents/list/secondary-sidebar.svelte';
  import SecondaryToolbar from '$lib/components/contents/list/secondary-toolbar.svelte';
  import NotFound from '$lib/components/global/not-found.svelte';
  import SearchMainArea from '$lib/components/search/search-main-area.svelte';
  import { updateContentFromHashChange } from '$lib/services/app/navigation';
  import { getCollectionLabel, selectedCollection } from '$lib/services/contents/collection';
  import { listedEntryCount } from '$lib/services/contents/collection/view';
  import { showBackupToastIfNeeded } from '$lib/services/contents/draft/backup';
  import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
  import { showContentOverlay } from '$lib/services/contents/editor';
  import { CONTENTS_ROUTE_REGEX } from '$lib/services/contents/editor/route';
  import { resolveContentsRoute } from '$lib/services/contents/navigation';
  import { env } from '$lib/services/user/env.svelte';
  import { watch } from '$lib/services/utils/state.svelte';
  import { workflowDataReady } from '$lib/services/workflow';

  /**
   * @import { PendingDraft } from '$lib/services/contents/navigation';
   */

  /**
   * Draft open in the content editor overlay, if any.
   */
  const entryDraft = new EntryDraftState();

  let isIndexPage = $state(false);
  let isSearchPage = $state(false);
  /** Message key shown on the Not Found view, or an empty string when the route resolved. */
  let notFoundKey = $state('');
  /**
   * Whether the route can’t be resolved until the Editorial Workflow drafts are in. The route is
   * tried again once they are; the effect below re-runs {@link navigate}.
   */
  let awaitingDrafts = $state(false);
  /** @type {string | undefined} */
  let editorLocale = $state();
  /** Whether a new draft is waiting for the default value providers. */
  let loadingDraft = $state(false);
  /** @type {PendingDraft | undefined} */
  let pendingDraft;

  const MainContent = $derived(
    'files' in (selectedCollection.current ?? {}) ? FileList : EntryList,
  );

  /**
   * Abort the default value providers running for a new draft, if any.
   */
  const abortPendingDraft = () => {
    pendingDraft?.abort();
    pendingDraft = undefined;
    loadingDraft = false;
  };

  /**
   * Navigate to the content list or content details page given the URL hash.
   */
  const navigate = () => {
    abortPendingDraft();

    const route = resolveContentsRoute({ entryDraft });

    ({ isIndexPage, isSearchPage, notFoundKey, awaitingDrafts, editorLocale } = route);

    const pending = route.pendingDraft;

    pendingDraft = pending;
    loadingDraft = !!pending;

    pending?.ready.then((ready) => {
      if (ready && pendingDraft === pending) {
        pendingDraft = undefined;
        loadingDraft = false;
      }
    });
  };

  onMount(() => {
    navigate();

    return () => {
      abortPendingDraft();
      showContentOverlay.current = false;
    };
  });

  watch(
    () => showContentOverlay.current,
    () => {
      if (!showContentOverlay.current) {
        abortPendingDraft();
        // The draft is kept once the editor is closed, so its backup can be looked up. There is no
        // draft before an entry has been opened
        showBackupToastIfNeeded(entryDraft.current);
      }
    },
  );

  $effect(() => {
    if (awaitingDrafts && workflowDataReady.current) {
      // Opening an entry reads and replaces the draft, which is no reason to navigate again
      untrack(() => navigate());
    }
  });
</script>

<svelte:window
  onhashchange={(event) => {
    updateContentFromHashChange(event, navigate, CONTENTS_ROUTE_REGEX);
  }}
/>

<PageContainer uiSettingsKey="contents-page" aria-label={_('content_library')}>
  {#snippet primarySidebar()}
    {#if !env.isSmallScreen || isIndexPage}
      <PrimarySidebar {isSearchPage} />
    {/if}
  {/snippet}
  {#snippet main()}
    {#if isSearchPage}
      <SearchMainArea />
    {:else if notFoundKey}
      <PageContainerMainArea id="collection-container" aria-label={_('content_library')}>
        {#snippet mainContent()}
          <NotFound message={_(notFoundKey)} />
        {/snippet}
      </PageContainerMainArea>
    {:else if !env.isSmallScreen || !isIndexPage}
      <PageContainerMainArea
        id="collection-container"
        aria-label={_('x_collection', {
          values: {
            collection:
              // `appLocale.current` is a key, because `getCollectionLabel` can return a localized
              // label
              appLocale.current && selectedCollection.current
                ? getCollectionLabel(selectedCollection.current)
                : '',
          },
        })}
        aria-description={selectedCollection.current?.description}
      >
        {#snippet primaryToolbar()}
          <PrimaryToolbar />
        {/snippet}
        {#snippet secondaryToolbar()}
          <!-- The count includes the entries hidden by a filter, so the filter can be reset -->
          {#if selectedCollection.current?._type === 'entry' && listedEntryCount.current}
            <SecondaryToolbar />
          {/if}
        {/snippet}
        {#snippet mainContent()}
          <MainContent />
        {/snippet}
        {#snippet secondarySidebar()}
          <SecondarySidebar />
        {/snippet}
      </PageContainerMainArea>
    {/if}
  {/snippet}
</PageContainer>

{#if showContentOverlay.current}
  <ContentDetailsOverlay {entryDraft} {editorLocale} loading={awaitingDrafts || loadingDraft} />
{/if}

<!-- Outside the overlay, so the toast can tell the user about the backup once it’s closed -->
<BackupFeedback />
