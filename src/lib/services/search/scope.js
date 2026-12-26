import { _ } from '@sveltia/i18n';

import { selectedCloudService } from '$lib/services/assets/external';
import { getAssetFolderKey, selectedAssetFolder } from '$lib/services/assets/folders';
import { getFolderLabelByCollection } from '$lib/services/assets/view';
import { getListedAssetFolders } from '$lib/services/assets/view/folder-list';
import {
  getCollection,
  getCollectionLabel,
  getValidCollections,
  selectedCollection,
} from '$lib/services/contents/collection';
import { isHiddenSingleton } from '$lib/services/contents/collection/admin-singletons';
import { SINGLETONS_COLLECTION_NAME } from '$lib/services/contents/collection/constants';
import { searchMode, searchScope } from '$lib/services/search';
import { createDerivedState } from '$lib/services/utils/state.svelte';

/**
 * @import { SearchScope } from '$lib/services/search';
 * @import { InternalCollection, InternalFileCollection } from '$lib/types/private';
 */

/**
 * Key of the option that searches everything.
 */
export const ALL_SCOPE_KEY = '*';

/**
 * Option of the search scope dropdown.
 * @typedef {object} SearchScopeOption
 * @property {string} key Unique key.
 * @property {string} label Label.
 * @property {SearchScope} scope Scope the option stands for.
 */

/**
 * Check whether there’s any singleton the user can search, which the ones with the `admin` option
 * aren’t for everyone.
 * @returns {boolean} Result.
 */
const hasSearchableSingletons = () => {
  // Cached, unlike `getSingletonCollection()`, as the options are needed on every keystroke
  const collection = getCollection(SINGLETONS_COLLECTION_NAME);

  return (
    !!collection &&
    Object.values(/** @type {InternalFileCollection} */ (collection)._fileMap).some(
      (file) => !isHiddenSingleton(SINGLETONS_COLLECTION_NAME, file),
    )
  );
};

/**
 * Get the options to limit a content search with: all contents, the visible collections in the
 * order of the configuration, and the singletons.
 * @returns {SearchScopeOption[]} Options.
 */
const getContentScopeOptions = () => [
  { key: ALL_SCOPE_KEY, label: _('all_contents'), scope: {} },
  ...getValidCollections({ visible: true }).map((collection) => ({
    key: collection.name,
    label: getCollectionLabel(/** @type {InternalCollection} */ (collection)),
    scope: { collectionName: collection.name },
  })),
  ...(hasSearchableSingletons()
    ? [
        {
          key: SINGLETONS_COLLECTION_NAME,
          label: _('files'),
          scope: { collectionName: SINGLETONS_COLLECTION_NAME },
        },
      ]
    : []),
];

/**
 * Get the options to limit an asset search with: the asset folders listed in the sidebar, starting
 * with All Assets.
 * @returns {SearchScopeOption[]} Options.
 */
const getAssetScopeOptions = () =>
  getListedAssetFolders().map((folder) => {
    const { internalPath, collectionName } = folder;
    const isAll = internalPath === undefined && collectionName === undefined;

    return {
      key: isAll ? ALL_SCOPE_KEY : getAssetFolderKey(folder),
      label: getFolderLabelByCollection(folder),
      scope: isAll ? {} : { folderPath: internalPath, folder },
    };
  });

/**
 * Get the options of the search scope dropdown.
 * @param {'contents' | 'assets' | null} mode What is being searched.
 * @returns {SearchScopeOption[]} Options.
 */
export const getSearchScopeOptions = (mode) =>
  mode === 'assets' ? getAssetScopeOptions() : getContentScopeOptions();

/**
 * Find the option standing for the given scope. A scope naming a collection or folder that isn’t
 * offered, e.g. a hidden one in a hand-edited URL, falls back to the first option, which searches
 * everything.
 * @param {SearchScopeOption[]} options Options.
 * @param {SearchScope} scope Search scope.
 * @returns {SearchScopeOption | undefined} Option. `undefined` if there are no options.
 */
export const findSearchScopeOption = (options, { collectionName, folderPath, folder }) => {
  const key = folder ? getAssetFolderKey(folder) : collectionName;

  return (
    options.find((option) => option.key === key) ??
    // A URL only has the folder path, which several folders can share
    (folderPath === undefined
      ? undefined
      : options.find(({ scope }) => scope.folderPath === folderPath)) ??
    options[0]
  );
};

/**
 * Options of the search scope dropdown for what is being searched. Shared, so the list isn’t
 * rebuilt by everything that needs it.
 * @type {{ readonly current: SearchScopeOption[] }}
 */
export const searchScopeOptions = createDerivedState(() =>
  getSearchScopeOptions(searchMode.current),
);

/**
 * Option standing for the scope of the current search. `undefined` if there are no options.
 * @type {{ readonly current: SearchScopeOption | undefined }}
 */
export const selectedSearchScopeOption = createDerivedState(() =>
  findSearchScopeOption(searchScopeOptions.current, searchScope.current),
);

/**
 * Get the scope a new search starts from: the collection or asset folder being viewed, whose
 * results are listed first. The search itself covers everything.
 * @param {'contents' | 'assets' | null} mode What is being searched.
 * @returns {SearchScope} Search scope. Empty if there is none, e.g. with All Assets, a
 * hidden collection or an external location.
 */
export const getSearchOriginScope = (mode) => {
  /** @type {SearchScope} */
  let scope = {};

  if (mode === 'assets') {
    const folder = selectedAssetFolder.current;

    if (!selectedCloudService.current && folder?.internalPath !== undefined) {
      scope = { folderPath: folder.internalPath, folder };
    }
  } else {
    scope = { collectionName: selectedCollection.current?.name };
  }

  return findSearchScopeOption(getSearchScopeOptions(mode), scope)?.scope ?? {};
};
