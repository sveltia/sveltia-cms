import equal from 'fast-deep-equal';

import { ALL_ASSETS_FOLDER_PATH } from '$lib/services/assets/route';
import { resetSearchOrigin, searchMode, searchScope, searchTerms } from '$lib/services/search';

/**
 * @import { SearchScope } from '$lib/services/search';
 */

const ROUTE_REGEX = /^\/search\/(?<terms>.+)$/;

/**
 * Check if the given URL path is the search results page, without navigating to it.
 * @param {string} path URL path.
 * @returns {boolean} Result.
 */
export const isSearchResultsPath = (path) => ROUTE_REGEX.test(path);

/**
 * Get the path of the search results page for the given terms and scope. The terms are encoded, or
 * a `?` or `#` would cut them short in the URL, and a stray `%` would make the path impossible to
 * decode. The scope goes in the query string. All Assets is given there too, unlike All Contents,
 * so a reloaded asset search isn’t taken for a content search.
 * @param {object} args Arguments.
 * @param {string} args.terms Search terms.
 * @param {SearchScope} args.scope Search scope.
 * @param {'contents' | 'assets' | null} args.mode What is being searched.
 * @returns {string} Path, e.g. `/search/sonata?collection=concerts`.
 */
export const getSearchResultsPath = ({ terms, scope, mode }) => {
  const { collectionName, folderPath = ALL_ASSETS_FOLDER_PATH } = scope;
  const path = `/search/${encodeURIComponent(terms)}`;

  if (mode === 'assets') {
    // Keep the slashes of the folder path readable
    return `${path}?${new URLSearchParams({ folder: folderPath }).toString().replaceAll('%2F', '/')}`;
  }

  return collectionName ? `${path}?${new URLSearchParams({ collection: collectionName })}` : path;
};

/**
 * Get the history state to keep along with {@link getSearchResultsPath}: the asset folder being
 * searched, as several folders can share the path given in the URL.
 * @param {SearchScope} scope Search scope.
 * @returns {{ searchFolder?: SearchScope['folder'] }} History state.
 */
export const getSearchHistoryState = ({ folder }) => (folder ? { searchFolder: folder } : {});

/**
 * Read the search scope from the URL params and the history state.
 * @param {Record<string, string>} params URL params.
 * @returns {SearchScope} Search scope.
 */
const readSearchScope = ({ collection, folder: folderPath }) => {
  if (collection) {
    return { collectionName: collection };
  }

  if (folderPath === undefined || folderPath === ALL_ASSETS_FOLDER_PATH) {
    return {};
  }

  const folder = window.history.state?.searchFolder;

  return folder?.internalPath === folderPath ? { folderPath, folder } : { folderPath };
};

/**
 * Navigate to the search results page with the given path. The path should be in the format of
 * `/search/{terms}`.
 * @param {string} path Path to navigate to.
 * @param {Record<string, string>} [params] URL params, which give the search scope.
 * @returns {boolean} Whether the path is a search route.
 */
export const isSearchRoute = (path, params = {}) => {
  const { groups } = path.match(ROUTE_REGEX) ?? {};

  if (!groups) {
    // Not a search route
    return false;
  }

  const { terms } = groups;

  // The search bar sets the terms before coming here, so different ones mean another search, e.g.
  // one in the history or a typed URL, which doesn’t have the origin of the current one
  if (terms && terms !== searchTerms.current) {
    searchTerms.current = terms;
    resetSearchOrigin();
  }

  const scope = readSearchScope(params);

  // An asset search always has the folder in its URL, so anything else is a content search. The
  // mode left by another page mustn’t decide, e.g. when the Back button leads here from the Asset
  // Library
  searchMode.current = params.folder === undefined ? 'contents' : 'assets';

  if (!equal(searchScope.current, scope)) {
    searchScope.current = scope;
  }

  return true;
};

/**
 * Get the path of the library being searched: the Asset Library or the Content Library. The search
 * results page goes back there with the Back button on small screens, or when the search terms are
 * cleared and the page the search started from isn’t known.
 * @returns {string} Path, `/assets` or `/collections`.
 */
export const getSearchedLibraryPath = () =>
  searchMode.current === 'assets' ? '/assets' : '/collections';
