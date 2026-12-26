import { _ } from '@sveltia/i18n';

import { isAssetInFolder } from '$lib/services/assets';
import { SINGLETONS_COLLECTION_NAME } from '$lib/services/contents/collection/constants';
import { searchOrigin } from '$lib/services/search';
import { assetSearchResults } from '$lib/services/search/assets';
import { entrySearchResults } from '$lib/services/search/entries';
import {
  ALL_SCOPE_KEY,
  findSearchScopeOption,
  searchScopeOptions,
  selectedSearchScopeOption,
} from '$lib/services/search/scope';
import { createDerivedState } from '$lib/services/utils/state.svelte';

/**
 * @import { SearchScopeOption } from '$lib/services/search/scope';
 * @import { Asset, AssetFolderInfo, EntrySearchResult } from '$lib/types/private';
 */

/**
 * Group of search results.
 * @template T
 * @typedef {object} SearchResultGroup
 * @property {'all' | 'origin' | 'others'} key Unique key.
 * @property {string} [label] Heading. A list that isn’t grouped has none.
 * @property {T[]} items Results in the group, sorted as the whole list is.
 */

/**
 * Create the groups to list, leaving out the ones without any result.
 * @template T
 * @param {object} args Arguments.
 * @param {T[]} [args.origin] Results in the collection or folder the search has started from.
 * @param {string} [args.originLabel] Heading of these results.
 * @param {T[]} [args.others] The other results.
 * @param {string} args.othersLabel Heading of the other results.
 * @returns {SearchResultGroup<T>[]} Groups.
 */
const createGroups = ({ origin = [], originLabel, others = [], othersLabel }) =>
  /** @type {SearchResultGroup<T>[]} */ ([
    { key: 'origin', label: originLabel, items: origin },
    { key: 'others', label: othersLabel, items: others },
  ]).filter(({ items }) => items.length);

/**
 * Create the only group of results that aren’t split, if there are any.
 * @template T
 * @param {T[]} items Results.
 * @returns {SearchResultGroup<T>[]} Groups.
 */
const createSingleGroup = (items) => (items.length ? [{ key: 'all', items }] : []);

/**
 * Narrow entry search results down to the matches in some collections.
 * @param {EntrySearchResult[]} results Search results.
 * @param {(collectionName: string) => boolean} isIncluded Whether to keep the matches in a
 * collection.
 * @returns {EntrySearchResult[]} Results with at least one of these matches.
 */
const narrowEntryResults = (results, isIncluded) =>
  results
    .map((result) => ({
      ...result,
      matches: result.matches.filter(({ collection }) => isIncluded(collection.name)),
    }))
    .filter(({ matches }) => matches.length);

/**
 * Split entry search results into the ones in the given collection and the rest. An entry matching
 * in the collection and others is listed in both groups, each with the matches that belong there.
 * @param {object} args Arguments.
 * @param {EntrySearchResult[]} args.results Search results.
 * @param {string} [args.collectionName] Collection the search has started from. The results aren’t
 * grouped if omitted.
 * @param {string} [args.label] Heading of the collection’s group.
 * @returns {SearchResultGroup<EntrySearchResult>[]} Groups.
 */
export const groupEntrySearchResults = ({ results, collectionName, label }) =>
  collectionName
    ? createGroups({
        origin: narrowEntryResults(results, (name) => name === collectionName),
        originLabel: label,
        others: narrowEntryResults(results, (name) => name !== collectionName),
        othersLabel: _('other_collections'),
      })
    : createSingleGroup(results);

/**
 * Split asset search results into the ones in the given folder, including its subfolders, and the
 * rest.
 * @param {object} args Arguments.
 * @param {Asset[]} args.results Search results.
 * @param {AssetFolderInfo} [args.folder] Asset folder the search has started from. The results
 * aren’t grouped if omitted.
 * @param {string} [args.label] Heading of the folder’s group.
 * @returns {SearchResultGroup<Asset>[]} Groups.
 */
export const groupAssetSearchResults = ({ results, folder, label }) =>
  folder
    ? createGroups({
        ...Object.groupBy(results, (asset) =>
          isAssetInFolder(asset, folder) ? 'origin' : 'others',
        ),
        originLabel: label,
        othersLabel: _('other_folders'),
      })
    : createSingleGroup(results);

/**
 * Option standing for the origin of the current search, which the results are grouped by.
 * `undefined` if they aren’t: the search has no origin, or it’s limited to a collection or folder.
 * @type {{ readonly current: SearchScopeOption | undefined }}
 */
const originOption = createDerivedState(() => {
  if (selectedSearchScopeOption.current?.key !== ALL_SCOPE_KEY) {
    return undefined;
  }

  // An empty origin, or one left by a search of the other type, stands for everything
  const option = findSearchScopeOption(searchScopeOptions.current, searchOrigin.current.scope);

  return option?.key === ALL_SCOPE_KEY ? undefined : option;
});

/**
 * Entry search results, grouped as the search page lists them.
 * @type {{ readonly current: SearchResultGroup<EntrySearchResult>[] }}
 */
export const entrySearchResultGroups = createDerivedState(() => {
  const option = originOption.current;
  const collectionName = option?.scope.collectionName;

  return groupEntrySearchResults({
    results: entrySearchResults.current,
    collectionName,
    label:
      // The singletons are just “Files”, not a collection
      !option || collectionName === SINGLETONS_COLLECTION_NAME
        ? option?.label
        : _('x_collection', { values: { collection: option.label } }),
  });
});

/**
 * Asset search results, grouped as the search page lists them.
 * @type {{ readonly current: SearchResultGroup<Asset>[] }}
 */
export const assetSearchResultGroups = createDerivedState(() =>
  groupAssetSearchResults({
    results: assetSearchResults.current,
    folder: originOption.current?.scope.folder,
    label: originOption.current?.label,
  }),
);
