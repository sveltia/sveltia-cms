import { goBack, goto, parseLocation } from '$lib/services/app/navigation';
import { searchMode, searchScope, searchTerms } from '$lib/services/search';
import {
  getSearchedLibraryPath,
  getSearchHistoryState,
  getSearchResultsPath,
  isSearchResultsPath,
} from '$lib/services/search/navigation';
import { getDefaultSearchScope } from '$lib/services/search/scope';

/**
 * @import { SearchScope } from '$lib/services/search';
 */

/**
 * Path of the page the current search has started from, e.g. an asset folder or a collection, to
 * go back to once the search terms are cleared. `undefined` if the search results page has been
 * opened directly, e.g. by reloading it.
 * @type {string | undefined}
 */
let originPath = undefined;

/**
 * Update the search terms typed in the quick search bar. Navigate to the search results page if
 * any terms are given, or back to the page the search has started from if they’re cleared. A new
 * search is limited to the collection or asset folder it starts from.
 * @param {string} terms New search terms.
 */
export const updateSearchTerms = (terms) => {
  const hadTerms = !!searchTerms.current;
  const { path } = parseLocation();
  const searching = isSearchResultsPath(path);

  searchTerms.current = terms;

  if (terms) {
    const mode = searchMode.current;

    if (!searching) {
      originPath = path;
      searchScope.current = getDefaultSearchScope(mode);
    }

    const scope = searchScope.current;

    goto(getSearchResultsPath({ terms, scope, mode }), {
      replaceState: searching,
      state: getSearchHistoryState(scope),
    });
  } else if (hadTerms && searching) {
    // Without a known origin, go to the library being searched
    goBack(originPath ?? getSearchedLibraryPath());
    originPath = undefined;
  }
};

/**
 * Limit the current search to another scope, keeping the URL up to date without adding a page to
 * the history.
 * @param {SearchScope} scope Search scope.
 */
export const selectSearchScope = (scope) => {
  searchScope.current = scope;

  goto(getSearchResultsPath({ terms: searchTerms.current, scope, mode: searchMode.current }), {
    replaceState: true,
    notifyChange: false,
    state: getSearchHistoryState(scope),
  });
};

/**
 * Forget the current search once the search results have been left for another page, e.g. with the
 * browser’s Back button, so the search bar doesn’t keep showing terms that no longer apply. The
 * search is kept while an entry or an asset opened from the results is shown, as the user goes
 * back to the results from there. Call this whenever the URL hash changes.
 */
export const resetSearchAfterLeaving = () => {
  if (isSearchResultsPath(parseLocation().path)) {
    return;
  }

  /** @type {string | undefined} */
  const from = window.history.state?.from;

  if (from && isSearchResultsPath(parseLocation(from).path)) {
    return;
  }

  originPath = undefined;

  if (searchTerms.current) {
    searchTerms.current = '';
  }
};
