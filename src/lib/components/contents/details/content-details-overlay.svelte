<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Button, EmptyState, Toast } from '@sveltia/ui';
  import { sleep } from '@sveltia/utils/misc';
  import { onMount, tick, untrack } from 'svelte';

  import AppFrame from '$lib/components/common/app-frame.svelte';
  import PaneInfobar from '$lib/components/common/pane-infobar.svelte';
  import ErrorTabs from '$lib/components/contents/details/error-tabs.svelte';
  import ExistingDraftInfobar from '$lib/components/contents/details/existing-draft-infobar.svelte';
  import FileDraftProvider from '$lib/components/contents/details/file-draft-provider.svelte';
  import PaneGroup from '$lib/components/contents/details/pane-group.svelte';
  import PendingEditInfobar from '$lib/components/contents/details/pending-edit-infobar.svelte';
  import RemoteChangeInfobar from '$lib/components/contents/details/remote-change-infobar.svelte';
  import ReviewInfobar from '$lib/components/contents/details/review-infobar.svelte';
  import SidebarSheet from '$lib/components/contents/details/sidebar/sidebar-sheet.svelte';
  import Sidebar from '$lib/components/contents/details/sidebar/sidebar.svelte';
  import Toolbar from '$lib/components/contents/details/toolbar.svelte';
  import OfflineIndicator from '$lib/components/global/infobars/offline-indicator.svelte';
  import { getAdditions, requireAdditions } from '$lib/services/app/additions';
  import { focusOverlay, rememberFocus } from '$lib/services/app/focus';
  import { goto } from '$lib/services/app/navigation';
  import {
    getReadonlyMessage,
    isDraftConfigReadonly,
    isDraftLockedByOthers,
  } from '$lib/services/config/readonly';
  import { getCollectionLabel, selectedCollection } from '$lib/services/contents/collection';
  import { collectionState } from '$lib/services/contents/collection/view';
  import { resetBackupToastState, scheduleBackup } from '$lib/services/contents/draft/backup';
  import { getValueMapVersion } from '$lib/services/contents/draft/create/versioned-map.svelte';
  import { initEntryDraftEditor } from '$lib/services/contents/draft/editor.svelte';
  import {
    getActiveFileDraft,
    getFileDrafts,
    MAIN_FILE,
  } from '$lib/services/contents/draft/file-drafts';
  import { setEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { hasInvalidFields } from '$lib/services/contents/draft/validate/reveal';
  import {
    editorFirstPane,
    editorSecondPane,
    showContentOverlay,
    showDuplicateToast,
  } from '$lib/services/contents/editor';
  import { revealEditorField } from '$lib/services/contents/editor/fields';
  import { createFilePanes } from '$lib/services/contents/editor/file-panes.svelte';
  import { getPaneStateKey } from '$lib/services/contents/editor/panes';
  import {
    afterPendingFieldUpdates,
    awaitPendingFieldUpdates,
  } from '$lib/services/contents/editor/pending';
  import { fullscreenPaneId } from '$lib/services/contents/editor/preview-fullscreen.svelte';
  import { getCollectionPath } from '$lib/services/contents/editor/route';
  import { entryEditorSettings } from '$lib/services/contents/editor/settings';
  import { createVisitedTabs } from '$lib/services/contents/editor/visited-tabs';
  import { env } from '$lib/services/user/env.svelte';
  import { prefs } from '$lib/services/user/prefs.svelte';
  import { createLatestGuard } from '$lib/services/utils/scheduling';
  import { watch } from '$lib/services/utils/state.svelte';
  import { isOrphanedForkDraft } from '$lib/services/workflow';
  import { getForkEntryNotice, isLockedForkEntry } from '$lib/services/workflow/forks';

  /**
   * @import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
   * @import {
   * CompanionFileDraft,
   * EntryDraft,
   * InternalCollection,
   * InternalLocaleCode,
   * } from '$lib/types/private';
   * @import { FieldKeyPath } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {EntryDraftState} entryDraft Draft to edit. The editor components below read it
   * from the context.
   * @property {string | undefined} [editorLocale] The locale to open the editor in.
   * @property {boolean} [loading] Whether the entry is still being resolved. That happens when it
   * was opened with a deep link before the Editorial Workflow drafts have been fetched.
   */

  /** @type {Props} */
  let { entryDraft, editorLocale = undefined, loading = false } = $props();

  // svelte-ignore state_referenced_locally
  setEntryDraftContext(entryDraft);

  const panes = createFilePanes({
    // eslint-disable-next-line jsdoc/require-jsdoc
    getDraft: () => entryDraft.current,
    // eslint-disable-next-line jsdoc/require-jsdoc
    getEditorLocale: () => editorLocale,
  });
  /**
   * Guard for field highlight requests, so a request still looking for its field can tell whether a
   * newer one has come in.
   */
  const highlightRequestGuard = createLatestGuard();
  // Unique to the component, to label the panels of the files by their tabs
  const uid = $props.id();

  let hidden = $state(true);
  /** @type {HTMLElement | undefined} */
  let wrapper = $state();
  const notFound = $derived(entryDraft.current === undefined);
  const {
    isNew = true,
    canPreview = true,
    collection,
    collectionName,
    collectionFile,
    fileName,
    isIndexFile,
  } = $derived(/** @type {EntryDraft} */ (entryDraft.current ?? {}));
  const { showPreview, showSecondPane: secondPaneShown = true } = $derived(
    entryEditorSettings.current ?? {},
  );
  // The files of the entry, when the collection has companion files
  const companionFiles = $derived(entryDraft.current?.companionFiles);
  const activeName = $derived(
    companionFiles ? /** @type {string} */ (entryDraft.current?.activeFile) : MAIN_FILE,
  );
  // The draft the panes show, which is that of a companion file when its tab is selected
  const activeDraft = $derived(getActiveFileDraft(entryDraft.current));
  const mainPaneStateKey = $derived(getPaneStateKey({ collection, collectionFile }));
  const visit = createVisitedTabs();
  // A file is rendered once its tab is selected, then only hidden while another one is
  const shownFiles = $derived.by(() => {
    // Only read while the draft of an entry with companion files is there
    const draft = /** @type {EntryDraft} */ (entryDraft.current);
    const visitedNames = visit(activeName, draft.id);

    return getFileDrafts(draft).filter(({ name }) => visitedNames.has(name));
  });
  // Only read while the draft of an entry with companion files is there
  const fileTabs = $derived([
    {
      name: MAIN_FILE,
      label: getCollectionLabel(/** @type {InternalCollection} */ (collection), {
        useSingular: true,
      }),
    },
    .../** @type {CompanionFileDraft[]} */ (
      /** @type {EntryDraft} */ (entryDraft.current).companionFiles
    ),
  ]);
  // Only read while the draft of an entry with companion files is there
  const invalidFileNames = $derived(
    getFileDrafts(/** @type {EntryDraft} */ (entryDraft.current))
      .filter(({ draft }) => Object.values(draft.validities).some(hasInvalidFields))
      .map(({ name }) => name),
  );
  const {
    readonly: collectionReadonly,
    canCreate,
    quota,
    creationDisabled,
  } = $derived(collectionState.current);
  // The entry can be viewed but not changed, which the editor says up front. It’s also read-only
  // while the user is asked whether to restore a backup, which the dialog says itself
  const readonly = $derived(isDraftConfigReadonly(entryDraft.current));
  // An entry from a contributor’s pull request is edited in their branch, or only viewed if they
  // don’t let maintainers push to it, which the editor says up front as well. Once the pull request
  // is no longer open, there’s nowhere left to save it, which the editor says instead
  const forkNotice = $derived(
    isOrphanedForkDraft(entryDraft.current)
      ? _('workflow.fork_entry_gone')
      : getForkEntryNotice(entryDraft.current?.originalEntry),
  );
  // Sveltia CMS Additions, whose chunk is loaded along with the backend if it’s enabled
  const additions = $derived(getAdditions());
  // Sveltia CMS Additions entry lock, which tells others the entry is being edited
  const lockKey = $derived(additions?.getDraftLockKey(entryDraft.current));
  // A new entry that can’t be created gets the message in place of the editor instead, and someone
  // else editing the entry is what the lock infobar says
  const showReadonlyInfobar = $derived(
    readonly &&
      !loading &&
      !(isNew && creationDisabled) &&
      !isDraftLockedByOthers(entryDraft.current),
  );
  // Only someone who can edit the entry takes its lock, or they would keep those who can from
  // editing it. A viewer, or anyone else who can’t, only sees whether someone else is editing it
  const holdsLock = $derived(!readonly && !isLockedForkEntry(entryDraft.current?.originalEntry));
  /**
   * Show another file of the entry, once what was just typed has reached the draft.
   * @param {string} name File name.
   */
  const selectFile = (name) => {
    afterPendingFieldUpdates(() => {
      /* v8 ignore next -- the tabs are only shown while the draft is there */
      if (entryDraft.current) {
        entryDraft.current.activeFile = name;
      }
    });
  };

  /**
   * Mark the draft as manually interacted when the user performs an action in the editor body.
   * @param {Event} event DOM event.
   */
  const markInteracted = (event) => {
    if (!event.isTrusted || !entryDraft.current) {
      return;
    }

    // The file shown is marked as well, so a companion file not there yet is created once edited
    [entryDraft.current, activeDraft].forEach((draft) => {
      if (draft && !draft.interacted) {
        draft.interacted = true;
      }
    });
  };

  /**
   * Ensure the given locale’s edit pane is visible, switching panes if needed.
   * @param {InternalLocaleCode} locale Locale code.
   */
  const ensureEditPaneVisible = async (locale) => {
    // The panes are about to change, so let what was just typed reach the draft first
    await awaitPendingFieldUpdates();

    // Already visible in an edit pane
    if (!panes.editLocale(activeName, locale)) {
      return;
    }

    // Wait for the DOM to update after the pane switch
    await sleep(100);
  };

  /**
   * Reveal the requested editor field: switch to an edit pane for the locale if needed, then expand
   * the parent list/object(s), move the field into the viewport and focus a control within it.
   * @param {object} args Arguments.
   * @param {InternalLocaleCode} args.locale Locale code.
   * @param {FieldKeyPath} args.keyPath Key path of the field.
   * @param {string} [args.file] Name of the companion file the field is in. The main file by
   * default.
   */
  const revealRequestedField = async ({ locale, keyPath, file = MAIN_FILE }) => {
    const isLatest = highlightRequestGuard.next();

    if (entryDraft.current?.companionFiles) {
      await awaitPendingFieldUpdates();
      entryDraft.current.activeFile = file;
      await tick();

      // Restoring saved panes can take longer than it takes to show the file
      /* v8 ignore next 3 */
      if (!panes.getStores(activeName).first.current) {
        await panes.setUp(activeName);
      }
    }

    await ensureEditPaneVisible(locale);

    const draft = getActiveFileDraft(entryDraft.current);

    // The draft may have gone away while the pane was switched
    /* v8 ignore next 3 */
    if (!draft) {
      return;
    }

    /**
     * Check whether a newer request has come in.
     * @returns {boolean} Result.
     */
    const isOutdated = () => !isLatest();

    await revealEditorField({ draft, locale, keyPath, isOutdated });
  };

  /**
   * Highlight the editor field if the URL state contains a highlight object, such as when the user
   * clicks a search result or validation error. Then clear the highlight state so that it doesn’t
   * trigger again on navigation.
   */
  const revealRequestedFieldIfNeeded = async () => {
    const { state } = window.history;
    const { locale, keyPath, file } = state?.highlight ?? {};

    if (typeof locale === 'string' && typeof keyPath === 'string' && locale && keyPath) {
      await revealRequestedField({ locale, keyPath, file });
      window.history.replaceState({ ...state, highlight: null }, '');
    }
  };

  /**
   * Called when a message event is received. If the event is a highlight event, calls
   * {@link revealRequestedField} with the event payload.
   * @param {MessageEvent} event The message event.
   */
  const onmessage = (event) => {
    // Only accept messages from the same window to prevent potential security issues
    if (event.source !== window) {
      return;
    }

    // In fullscreen mode, a field clicked in the preview is ignored, as the Edit Pane is behind it
    if (
      event.data?.type === 'highlight-editor-field' &&
      event.data.payload &&
      !fullscreenPaneId.current
    ) {
      revealRequestedField(event.data.payload);
    }
  };

  onMount(() => {
    if (!showContentOverlay.current) {
      entryDraft.current = null;
    }

    // The row or the New button that opened the editor gets the focus back once it closes
    const restoreFocus = rememberFocus();

    window.addEventListener('message', onmessage);

    return () => {
      window.removeEventListener('message', onmessage);
      restoreFocus();
    };
  });

  $effect(() => {
    if (prefs.devModeEnabled) {
      // Log a plain copy rather than the `$state` proxy. Taking it reads every value in the draft,
      // so the draft is logged again whenever a value or its validity changes
      // eslint-disable-next-line no-console
      console.info('entryDraft', $state.snapshot(entryDraft.current));
    }
  });

  // Register the editor root, which the rich text editor components look the draft up with, and
  // resolve the Compute fields
  initEntryDraftEditor(
    () => entryDraft,
    () => wrapper,
  );

  $effect(() => {
    const draft = entryDraft.current;

    if (draft) {
      // Depend on everything that goes into a backup, in every file of the entry
      getFileDrafts(draft).forEach(({ draft: fileDraft }) => {
        Object.values(fileDraft.currentValues).forEach(getValueMapVersion);
        void $state.snapshot(fileDraft.heldValues);
        void $state.snapshot(fileDraft.currentLocales);
        // The files map holds `File` objects, which can’t be snapshotted; a file can be replaced
        Object.values(fileDraft.files).forEach(({ file }) => void file);
        void fileDraft.interacted;
      });
      void $state.snapshot(draft.currentSlugs);
      void draft.currentPath;
      void draft.pathPicked;
      // A pending entry opened again and changed takes the place of its earlier version
      draft.pendingEntries.forEach((pendingEntry) => void pendingEntry);
    }

    // Back up the draft automatically whenever it changes, or drop a pending backup once it’s gone
    untrack(() => scheduleBackup(draft));
  });

  // Tell others the entry is open, read-only or not, so they can see who else is looking at it, and
  // hold its lock while it’s open, if the user can edit it
  $effect(() => {
    const key = lockKey;
    const hold = holdsLock;

    if (!key) {
      return undefined;
    }

    // There’s only a key with Sveltia CMS Additions
    const { watchEntry } = requireAdditions();

    return untrack(() => watchEntry(key, { hold }));
  });

  $effect(() => {
    if (mainPaneStateKey) {
      // Reset the editor panes
      editorFirstPane.current = null;
      editorSecondPane.current = null;
    }
  });

  // The pane state key also changes between the files of a file/singleton collection, which share
  // the collection
  watch(
    () => [
      mainPaneStateKey,
      collection,
      secondPaneShown,
      entryDraft.current?.canShowSecondPane,
      showPreview,
      canPreview,
      env.isSmallScreen,
      env.isMediumScreen,
    ],
    () => {
      // The panes of the companion files that have been set up are done again as well
      panes.setUp(MAIN_FILE);
      Object.entries(panes.companionStores)
        .filter(([, { first }]) => first.current)
        .forEach(([name]) => panes.setUp(name));
    },
  );

  // The panes of a companion file are set up once it’s shown
  watch(
    () => [activeName, panes.companionStores],
    () => {
      if (activeName && !panes.getStores(activeName).first.current) {
        panes.setUp(activeName);
      }
    },
  );

  $effect(() => {
    const { first, second } = panes.getStores(activeName);

    void [first.current, second.current];
    panes.save(activeName);
  });

  $effect(() => {
    /* v8 ignore next -- the wrapper is bound as long as the overlay is mounted */
    if (wrapper) {
      (async () => {
        // The overlay is only rendered while it’s shown, so there is nothing to do once it’s
        // closed; the page shows the backup toast then
        if (hidden) {
          hidden = false;
          await panes.setUp(MAIN_FILE);

          if (activeName) {
            await panes.setUp(activeName);
          }

          await focusOverlay(() => wrapper);
          await revealRequestedFieldIfNeeded();
          resetBackupToastState();
        }
      })();
    }
  });
</script>

<div
  role="group"
  class="wrapper content-editor app-background"
  aria-label={_('content_editor')}
  bind:this={wrapper}
>
  {#key entryDraft.current?.id}
    {#if additions}
      <additions.EntryLockInfobar {lockKey} />
    {/if}
    {#if showReadonlyInfobar}
      <PaneInfobar>
        {getReadonlyMessage('entry', { collection, collectionFile })}
      </PaneInfobar>
    {:else if forkNotice && !loading}
      <PaneInfobar>
        {forkNotice}
      </PaneInfobar>
    {/if}
    <Toolbar disabled={loading || (isNew && creationDisabled)} />
    {#if loading}
      <!-- The messages in place of the editor are directly on the background of the app -->
      <AppFrame>
        <EmptyState>
          <div role="none">{_('loading_entries', { values: { count: 1 } })}</div>
        </EmptyState>
      </AppFrame>
    {:else if entryDraft.current === null}
      <!-- Hide the content after saving a draft -->
    {:else if notFound || (isNew && creationDisabled)}
      <AppFrame>
        <EmptyState>
          <div role="none">
            {#if notFound}
              {_('entry_not_found')}
            {:else if collectionReadonly}
              {getReadonlyMessage('collection', { collection })}
            {:else if !canCreate}
              {_('creating_entries_disabled_by_admin')}
            {:else}
              {_('creating_entries_disabled_by_quota', { values: { quota } })}
            {/if}
          </div>
          <div role="none">
            <Button
              variant="primary"
              onclick={() => {
                // The draft is gone when the entry couldn’t be found, so fall back to the
                // collection the URL pointed at
                const targetCollection = collectionName ?? selectedCollection.current?.name;

                goto(targetCollection ? getCollectionPath(targetCollection) : '/collections', {
                  replaceState: true,
                  transitionType: 'backwards',
                });
              }}
            >
              {_('back_to_collection')}
            </Button>
          </div>
        </EmptyState>
      </AppFrame>
    {:else}
      <OfflineIndicator />
      <RemoteChangeInfobar />
      <PendingEditInfobar />
      <ExistingDraftInfobar />
      <ReviewInfobar />
      <div role="none" class="body" onpointerdown={markInteracted} onkeydown={markInteracted}>
        {#key `${collectionName}|${fileName}|${isIndexFile}`}
          <div role="none" class={['content-area', companionFiles && 'has-file-tabs']}>
            {#if companionFiles}
              <ErrorTabs
                tabs={fileTabs}
                selectedName={activeName}
                invalidNames={invalidFileNames}
                ariaLabel={_('entry_files')}
                idPrefix="file-tab-{uid}"
                onSelect={selectFile}
              />
              {#each shownFiles as { name, draft } (name)}
                <div
                  role="tabpanel"
                  class="file-panel"
                  aria-labelledby="file-tab-{uid}-{name}"
                  data-file-panel
                  hidden={name !== activeName}
                >
                  {#if name}
                    {const stores = $derived(panes.getStores(name))}
                    <FileDraftProvider {draft}>
                      <PaneGroup
                        firstPane={stores.first}
                        secondPane={stores.second}
                        paneStateKey={getPaneStateKey(draft)}
                        idSuffix="-{name}"
                        hidden={name !== activeName}
                      />
                    </FileDraftProvider>
                  {:else}
                    <PaneGroup
                      firstPane={editorFirstPane}
                      secondPane={editorSecondPane}
                      paneStateKey={mainPaneStateKey}
                      hidden={name !== activeName}
                    />
                  {/if}
                </div>
              {/each}
            {:else}
              <PaneGroup
                firstPane={editorFirstPane}
                secondPane={editorSecondPane}
                paneStateKey={mainPaneStateKey}
              />
            {/if}
          </div>
          <!-- The sidebar doesn’t fit on a small screen, so its panels open in a bottom sheet -->
          {#if env.isSmallScreen}
            <SidebarSheet />
          {:else}
            <Sidebar />
          {/if}
        {/key}
      </div>
    {/if}
  {/key}
</div>

<Toast bind:show={showDuplicateToast.current}>
  <Alert status="success">
    {_('entry_duplicated')}
  </Alert>
</Toast>

<style>
  .wrapper {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: flex;
    flex-direction: column;
    background-color: var(--sui-color-background-secondary);
  }

  .body {
    flex: auto;
    display: flex;
    overflow: hidden;
  }

  .content-area {
    position: relative;
    flex: auto;
    border-block-start: var(--area-border); /* below the toolbar */
    background-color: var(--sui-color-background);

    &:not(:only-child) {
      border-inline-end: var(--area-border); /* sidebar is present */
      border-start-end-radius: 16px;
    }

    &.has-file-tabs {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }

    /* Where the swap button of the panes of a file is placed */
    .file-panel {
      position: relative;
      flex: auto;
      display: flex;
      flex-direction: column;
      min-height: 0;

      &[hidden] {
        display: none;
      }
    }

    :global {
      .sui.resizable-handle {
        border-inline: var(--area-border); /* between the panes */
        background-color: var(--sui-color-background-secondary); /* same as toolbar */
      }

      /* Centred over the gutter, whose position is the first pane’s width */
      .swap-button {
        position: absolute;
        top: calc(50% - 12px);
        inset-inline-start: calc(
          var(--gutter-position) + var(--sui-resizable-handle-size, 4px) / 2
        );
        /* Above the handle’s hit area, a positioned `::before` pseudo-element at `z-index: 1` */
        z-index: 2;
        margin: 0;
        border-radius: 50%;
        opacity: 0.5;
        translate: -50%;
        /* Not `all`: the position would animate from the unmeasured width and lag behind a drag */
        transition-property: opacity, color, background-color;

        &:dir(rtl) {
          translate: 50%;
        }

        &:hover,
        &:focus-visible {
          opacity: 1;
        }
      }
    }
  }
</style>
