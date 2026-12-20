import { createRawState } from '$lib/services/utils/state.svelte';

/**
 * @import { AssetFolderInfo } from '$lib/types/private';
 */

/**
 * What a search is limited to. Everything is searched if no property is set.
 * @typedef {object} SearchScope
 * @property {string} [collectionName] Name of the collection to search, for contents.
 * @property {string} [folderPath] Internal path of the asset folder to search, for assets.
 * @property {AssetFolderInfo} [folder] The asset folder itself, which settles which one is meant
 * when several share the path.
 */

/**
 * What is being searched, or `null` while the search page is not shown.
 * @type {{ current: 'contents' | 'assets' | null }}
 */
export const searchMode = createRawState(null);

/**
 * Current search terms.
 */
export const searchTerms = createRawState('');

/**
 * Scope of the current search, which is kept in the URL. See `$lib/services/search/scope`.
 * @type {{ current: SearchScope }}
 */
export const searchScope = createRawState({});
