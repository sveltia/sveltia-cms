import { _, locale as appLocale } from '@sveltia/i18n';

import { announcedPageStatus, goto, parseLocation } from '$lib/services/app/navigation';
import {
  getCollection,
  getCollectionLabel,
  getFirstCollection,
  getSingletonCollection,
  hasSingletonList,
  selectedCollection,
} from '$lib/services/contents/collection';
import {
  adminSingletonOpen,
  canSeeAdminSingletons,
  isAdminSingleton,
  isHiddenSingleton,
} from '$lib/services/contents/collection/admin-singletons';
import { isCompanionCollectionName } from '$lib/services/contents/collection/companion-names';
import { SINGLETONS_COLLECTION_NAME } from '$lib/services/contents/collection/constants';
import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import {
  getCollectionFile,
  getCollectionFileEntry,
  getCollectionFileLabel,
  getCollectionFilesByEntry,
} from '$lib/services/contents/collection/files';
import {
  getMetaPathConfig,
  isNestedFolder,
  nestedFilterPath,
} from '$lib/services/contents/collection/nested';
import { isSingletonCollection } from '$lib/services/contents/collection/predicates';
import { listedEntries } from '$lib/services/contents/collection/view';
import { revokeDraftFileURLs } from '$lib/services/contents/draft';
import { cancelRestoreCheck } from '$lib/services/contents/draft/backup';
import { createDraft } from '$lib/services/contents/draft/create';
import { runDefaultValueProviders } from '$lib/services/contents/draft/create/default-value-providers';
import { refreshOpenedDraft } from '$lib/services/contents/draft/reload';
import { showContentOverlay } from '$lib/services/contents/editor';
import { getCollectionPath, parseContentsPath } from '$lib/services/contents/editor/route';
import {
  findRouteEntry,
  findRouteUnpublishedEntry,
} from '$lib/services/contents/editor/route-entry';
import { getEntrySummary } from '$lib/services/contents/entry/summary';
import { isSearchRoute } from '$lib/services/search/navigation';
import { env } from '$lib/services/user/env.svelte';
import {
  getUnpublishedEntriesByCollection,
  mergeUnpublishedEntries,
  workflowDataReady,
} from '$lib/services/workflow';

/**
 * @import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
 * @import { ProviderValues } from '$lib/services/contents/draft/create/default-value-providers';
 * @import { ContentsRoute } from '$lib/services/contents/editor/route';
 * @import {
 * Entry,
 * InternalCollection,
 * InternalCollectionFile,
 * } from '$lib/types/private';
 */

/**
 * What the Content Library page shows for the current route.
 * @typedef {object} ContentsRouteState
 * @property {boolean} isIndexPage Whether the page shows the collection list only, on a small
 * screen.
 * @property {boolean} isSearchPage Whether the page shows the search results.
 * @property {string} notFoundKey Message key shown on the Not Found view, or an empty string when
 * the route resolved.
 * @property {boolean} awaitingDrafts Whether the route can’t be resolved until the Editorial
 * Workflow drafts are in, which happens after the initial data load. The route should be tried
 * again once they are.
 * @property {string} [editorLocale] Locale to open the editor in, given in the URL params, e.g.
 * `?_locale=fr`.
 * @property {PendingDraft} [pendingDraft] Set while the default value providers of a new entry are
 * running, before the draft is created.
 */

/**
 * New draft that waits for the default value providers.
 * @typedef {object} PendingDraft
 * @property {Promise<boolean>} ready Resolves once the draft has been created, to `true`, or to
 * `false` if it never will be, as the run has been aborted.
 * @property {() => void} abort Abort the run, so the draft is not created.
 */

/**
 * Arguments shared by the resolvers of a collection’s routes.
 * @typedef {object} CollectionRouteArgs
 * @property {ContentsRouteState} state Initial page state.
 * @property {EntryDraftState} entryDraft Draft open in the content editor overlay.
 * @property {InternalCollection} collection Collection named in the route.
 * @property {string} collectionName Name of the selected collection.
 * @property {string} collectionLabel Label of the selected collection.
 * @property {ContentsRoute['view']} view What the route shows.
 * @property {string | undefined} subPath Path following the route type.
 * @property {number} [pullRequestNumber] Number of the pull request from a contributor’s fork the
 * entry is to be opened from, given in the URL params, e.g. `?_pr=12`.
 */

/**
 * Hide the content editor and show the Not Found view with the given message.
 * @param {ContentsRouteState} state Initial page state.
 * @param {string} notFoundKey Message key shown on the Not Found view.
 * @returns {ContentsRouteState} What the page shows.
 */
const showNotFound = (state, notFoundKey) => {
  showContentOverlay.current = false;
  announcedPageStatus.current = _(notFoundKey);

  return { ...state, notFoundKey };
};

/**
 * Leave the content editor empty, because the route doesn’t address an existing file or entry.
 * @param {ContentsRouteState} state Initial page state.
 * @param {EntryDraftState} entryDraft Draft open in the content editor overlay.
 * @param {string} messageKey Message key of the announced page status.
 * @returns {ContentsRouteState} What the page shows.
 */
const clearEditor = (state, entryDraft, messageKey) => {
  entryDraft.current = undefined;
  announcedPageStatus.current = _(messageKey);

  return state;
};

/**
 * Resolve `/collections`, which shows the collection list only on a small screen and redirects to
 * a collection otherwise.
 * @param {ContentsRouteState} state Initial page state.
 * @returns {ContentsRouteState} What the page shows.
 */
const resolveCollectionIndexRoute = (state) => {
  if (env.isSmallScreen) {
    // Show the collection list only
    selectedCollection.current = undefined;
    showContentOverlay.current = false;
    announcedPageStatus.current = _('viewing_collection_list');

    return { ...state, isIndexPage: true };
  }

  // Redirect to the selected, first or singleton collection
  const collection = selectedCollection.current || getFirstCollection() || getSingletonCollection();

  goto(getCollectionPath(collection?.name), { replaceState: true });

  return state;
};

/**
 * Select the collection named in the route, or deselect any collection if it doesn’t exist or is
 * hidden.
 * @param {InternalCollection | undefined} collection Collection named in the route.
 */
const selectRouteCollection = (collection) => {
  if (!collection || collection.hide) {
    selectedCollection.current = undefined;
  } else if (selectedCollection.current?.name !== collection.name) {
    selectedCollection.current = collection;
    // The folder being browsed belongs to the collection it was opened from, so it can’t carry
    // over to another one — a new entry would be created in a folder of the previous collection
    nestedFilterPath.current = '';
  }
};

/**
 * Resolve a route listing a collection’s entries: the collection itself, or a folder of a nested
 * collection.
 * @param {CollectionRouteArgs} args Arguments.
 * @returns {ContentsRouteState} What the page shows.
 */
const resolveListingRoute = ({
  state,
  collection,
  collectionName,
  collectionLabel,
  view,
  subPath,
}) => {
  if (
    view === 'folder' &&
    !isNestedFolder({
      collection,
      // A folder that only exists in a pull request is listed in the sidebar tree, so it has to
      // open from there as well
      entries: mergeUnpublishedEntries(
        getEntriesByCollection(collectionName),
        getUnpublishedEntriesByCollection(collectionName),
      ),
      dirPath: subPath ?? '',
    })
  ) {
    // The folder may live in a draft that hasn’t been fetched yet, as when the page is reloaded
    // while browsing it. Only an absent folder has to wait: one the published entries hold is
    // resolved right away
    if (!workflowDataReady.current) {
      showContentOverlay.current = false;
      announcedPageStatus.current = _('loading');

      return { ...state, awaitingDrafts: true };
    }

    // The URL names a folder that no entry lives in, or a collection with no folders at all
    return showNotFound(state, 'page_not_found');
  }

  // A folder of nested entries is browsed at `/collections/{name}/filter/{path}`, while the
  // collection route itself always shows the root folder. The editor routes leave the folder
  // alone, so closing the editor returns the user to where they were.
  nestedFilterPath.current = view === 'folder' ? (subPath ?? '') : '';
  showContentOverlay.current = false;

  // The singletons with the `admin` option aren’t listed
  const count = isSingletonCollection(collection)
    ? listedEntries.current.filter(
        (entry) =>
          !getCollectionFilesByEntry(collection, entry).some((file) =>
            isAdminSingleton(collectionName, file),
          ),
      ).length
    : listedEntries.current.length;

  announcedPageStatus.current = _('viewing_x_collection', {
    values: { collection: collectionLabel, count },
  });

  return state;
};

/**
 * Check whether the editor has been opened from a draft in the entry list or on the workflow page,
 * so its backup is restored without asking. See `getLocalDrafts()` and `getAllLocalDrafts()`.
 * @returns {boolean} Result.
 */
const isRestoreConfirmed = () => !!window.history.state?.restoreDraft;

/**
 * Create the draft of a new entry. If any default value provider applies, the draft is created once
 * the providers are done, unless the user has left the page in the meantime, and the editor is left
 * without a draft until then.
 * @param {object} args Arguments.
 * @param {ContentsRouteState} args.state Initial page state.
 * @param {EntryDraftState} args.entryDraft Draft open in the content editor overlay.
 * @param {InternalCollection} args.collection Collection of the entry.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file.
 * @param {(providerValues?: ProviderValues) => void} args.open Create the draft.
 * @returns {ContentsRouteState} What the page shows.
 */
const openNewDraft = ({ state, entryDraft, collection, collectionFile, open }) => {
  const controller = new AbortController();
  const { signal } = controller;
  const run = runDefaultValueProviders({ collection, collectionFile, signal });

  if (!run) {
    open();

    return state;
  }

  const { hash } = window.location;

  // The previous draft must not be shown or edited meanwhile
  revokeDraftFileURLs(entryDraft.current);
  cancelRestoreCheck();
  entryDraft.current = undefined;
  announcedPageStatus.current = _('loading_entries', { values: { count: 1 } });

  const ready = run
    .then((providerValues) => {
      // The URL can change before the page has handled it
      if (signal.aborted || window.location.hash !== hash) {
        return false;
      }

      open(providerValues);

      return true;
    })
    .catch((ex) => {
      // eslint-disable-next-line no-console
      console.error(ex);

      return true;
    });

  /**
   * Abort the run, so the draft is not created.
   */
  const abort = () => {
    controller.abort();
  };

  return { ...state, pendingDraft: { ready, abort } };
};

/**
 * Resolve an editor route of a file/singleton collection, which only has
 * `/collections/{name}/entries/{file}`.
 * @param {CollectionRouteArgs & { fileMap: Record<string, InternalCollectionFile> }} args
 * Arguments. `fileMap` is the collection’s file map.
 * @returns {ContentsRouteState} What the page shows.
 */
const resolveFileRoute = ({
  state,
  entryDraft,
  collection,
  collectionName,
  collectionLabel,
  view,
  subPath: _subPath,
  pullRequestNumber,
  fileMap,
}) => {
  if (view !== 'entry') {
    // A file collection has no `new` route, and `entries` needs a file name
    return clearEditor(state, entryDraft, 'file_not_found');
  }

  const subPath = /** @type {string} */ (_subPath);
  // The file name comes from the URL, so it may be the name of an `Object.prototype` member
  const collectionFile = Object.hasOwn(fileMap, subPath) ? fileMap[subPath] : undefined;

  // A file hidden from the user is treated like one that doesn’t exist
  if (!collectionFile || isHiddenSingleton(collectionName, collectionFile)) {
    // The URL names a file that isn’t part of this collection
    return clearEditor(state, entryDraft, 'file_not_found');
  }

  const { unpublishedEntry, missing } = findRouteUnpublishedEntry({
    collectionName,
    subPath,
    pullRequestNumber,
  });

  if (missing) {
    return clearEditor(state, entryDraft, 'file_not_found');
  }

  // An unpublished entry takes precedence over the published version, so the user can keep
  // editing the draft stored in the pull request
  const originalEntry = unpublishedEntry ??
    getCollectionFileEntry(collectionName, subPath) ??
      // File is not yet created
      {
        slug: collectionFile.name,
        locales: Object.fromEntries(
          collectionFile._i18n.initialLocales.map((_locale) => [_locale, {}]),
        ),
      };

  const restoreConfirmed = isRestoreConfirmed();

  /**
   * Create the draft of the file.
   * @param {ProviderValues} [providerValues] Values of the default value providers.
   */
  const open = (providerValues) => {
    createDraft({
      entryDraft,
      collection,
      collectionFile,
      originalEntry,
      restoreConfirmed,
      providerValues,
    });
    // Not awaited: the draft is shown right away, and made again if the entry has changed
    refreshOpenedDraft(entryDraft);

    announcedPageStatus.current = _(`edit_${collection._type}_announcement`, {
      values: { collection: collectionLabel, file: getCollectionFileLabel(collectionFile) },
    });
  };

  // Only a file not created yet gets default values from the providers
  if (/** @type {Partial<Entry>} */ (originalEntry).id === undefined) {
    return openNewDraft({ state, entryDraft, collection, collectionFile, open });
  }

  open();

  return state;
};

/**
 * Resolve an editor route of an entry collection: `/collections/{name}/new` or
 * `/collections/{name}/entries/{subPath}`.
 * @param {CollectionRouteArgs & { params: Record<string, string> }} args Arguments. `params` are
 * the URL params, which give a new entry its dynamic default values.
 * @returns {ContentsRouteState} What the page shows.
 */
const resolveEntryRoute = ({
  state,
  entryDraft,
  collection,
  collectionName,
  collectionLabel,
  view,
  subPath: _subPath,
  pullRequestNumber,
  params,
}) => {
  if (view === 'new') {
    // Decap CMS passes the folder for a new entry in a collection with nested entries as `?path=`
    const initialPath = getMetaPathConfig(collection) ? params.path : undefined;

    if (initialPath !== undefined) {
      delete params.path;
    }

    // The slug can be given as `?_slug=`, which is used where the slug is editable. It’s not a
    // field value, so it’s left out of the dynamic default values either way
    // @see https://github.com/sveltia/sveltia-cms/discussions/938
    const { _slug: initialSlug, _template: templateId } = params;

    delete params._slug;
    // The entry template can be picked with `?_template=`, an empty one meaning a blank entry
    delete params._template;

    // Both are kept in the history state, so they’re still there after the page is reloaded
    const { index, draftId } = window.history.state ?? {};
    const restoreConfirmed = isRestoreConfirmed();

    // The folder being browsed can change while the default values are provided
    const folderPath = getMetaPathConfig(collection)
      ? (initialPath ?? nestedFilterPath.current)
      : undefined;

    /**
     * Create the draft of the new entry.
     * @param {ProviderValues} [providerValues] Values of the default value providers.
     */
    const open = (providerValues) => {
      const draft = createDraft({
        entryDraft,
        collection,
        dynamicValues: params,
        initialPath: folderPath,
        initialSlug,
        templateId,
        isIndexFile: !!index,
        newDraftId: draftId,
        restoreConfirmed,
        providerValues,
      });

      // Another history entry may be current by now
      if (draft.id !== draftId && window.history.state?.draftId === draftId) {
        // Find the draft’s own backup again when the page is reloaded or returned to
        window.history.replaceState({ ...window.history.state, draftId: draft.id }, '');
      }

      announcedPageStatus.current = _('create_entry_announcement', {
        values: { collection: collectionLabel },
      });
    };

    return openNewDraft({ state, entryDraft, collection, open });
  }

  if (view === 'entry') {
    const subPath = /** @type {string} */ (_subPath);
    const originalEntry = findRouteEntry({ collectionName, subPath, pullRequestNumber });

    if (!originalEntry) {
      return clearEditor(state, entryDraft, 'entry_not_found');
    }

    if (appLocale.current) {
      createDraft({
        entryDraft,
        collection,
        originalEntry,
        restoreConfirmed: isRestoreConfirmed(),
      });
      refreshOpenedDraft(entryDraft);

      announcedPageStatus.current = _('edit_entry_announcement', {
        values: {
          collection: collectionLabel,
          entry: getEntrySummary(
            /** @type {InternalCollection} */ (selectedCollection.current),
            originalEntry,
          ),
        },
      });
    }

    return state;
  }

  // `new` with a sub path or `entries` without one, e.g. `#/collections/posts/new/foo`
  return clearEditor(state, entryDraft, 'entry_not_found');
};

/**
 * Resolve the current URL hash to what the Content Library page shows: the collection list, a
 * collection’s entries, the search results, or the content editor with the addressed entry loaded
 * into the given draft. The stores that the page and its parts read are updated along the way.
 * @param {object} args Arguments.
 * @param {EntryDraftState} args.entryDraft Draft open in the content editor overlay.
 * @returns {ContentsRouteState} What the page shows.
 */
export const resolveContentsRoute = ({ entryDraft }) => {
  const { path, params } = parseLocation();
  const route = parseContentsPath(path);

  /** @type {ContentsRouteState} */
  const state = {
    isIndexPage: false,
    isSearchPage: false,
    notFoundKey: '',
    awaitingDrafts: false,
    editorLocale: params._locale,
  };

  delete params._locale;

  const pullRequestNumber = params._pr === undefined ? undefined : Number(params._pr);

  delete params._pr;

  // `/collections/_singletons` should not be used unless there is no visible collection to show
  if (
    selectedCollection.current &&
    isSingletonCollection(selectedCollection.current) &&
    !hasSingletonList()
  ) {
    selectedCollection.current = undefined;
  }

  if (!route) {
    adminSingletonOpen.current = false;
    showContentOverlay.current = false;

    // Check if it’s the search page, which has a different URL pattern (`#/search/{query}`)
    return { ...state, isSearchPage: isSearchRoute(path, params) }; // Different page
  }

  const { view, collectionName: routeCollectionName, routeType, subPath } = route;

  adminSingletonOpen.current =
    view === 'entry' &&
    routeCollectionName === SINGLETONS_COLLECTION_NAME &&
    canSeeAdminSingletons() &&
    isAdminSingleton(routeCollectionName, getCollectionFile(routeCollectionName, subPath));

  if (view === 'index') {
    return resolveCollectionIndexRoute(state);
  }

  /** @type {InternalCollection | undefined} */
  // A companion file’s internal name can’t be used in a URL
  const collection = isCompanionCollectionName(routeCollectionName)
    ? undefined
    : getCollection(/** @type {string} */ (routeCollectionName));

  selectRouteCollection(collection);

  if (!collection || !selectedCollection.current) {
    return showNotFound(state, 'collection_not_found');
  }

  const { name: collectionName } = selectedCollection.current;
  const collectionLabel = getCollectionLabel(selectedCollection.current);

  const _fileMap =
    '_fileMap' in selectedCollection.current ? selectedCollection.current._fileMap : undefined;

  if (view === 'invalid' && !routeType) {
    // A collection route takes no path of its own, so anything between the collection name and
    // an `entries`/`new`/`filter` segment is a dead link, e.g. `#/collections/pages/foo/ever`
    return showNotFound(state, 'page_not_found');
  }

  /** @type {CollectionRouteArgs} */
  const args = {
    state,
    entryDraft,
    collection,
    collectionName,
    collectionLabel,
    view,
    subPath,
    pullRequestNumber,
  };

  if (view === 'list' || view === 'folder') {
    return resolveListingRoute(args);
  }

  showContentOverlay.current = true;

  // An entry opened with a deep link can’t be resolved until the drafts are in either. Show a
  // loading state in the meantime
  if (view === 'entry' && !workflowDataReady.current) {
    announcedPageStatus.current = _('loading_entries', { values: { count: 1 } });

    return { ...state, awaitingDrafts: true };
  }

  if (_fileMap) {
    // File/singleton collection
    return resolveFileRoute({ ...args, fileMap: _fileMap });
  }

  // Entry collection
  return resolveEntryRoute({ ...args, params });
};
