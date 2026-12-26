import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { parseLocation } from '$lib/services/app/navigation';
import { searchMode, searchOrigin, searchScope, searchTerms } from '$lib/services/search';

import {
  getSearchedLibraryPath,
  getSearchHistoryState,
  getSearchResultsPath,
  isSearchResultsPath,
  isSearchRoute,
} from './navigation';

describe('isSearchRoute', () => {
  beforeEach(() => {
    // Reset stores to initial state before each test
    searchMode.current = null;
    searchTerms.current = '';
  });

  it('should read back the terms from the URL the search input has encoded them in', () => {
    ['.', '..', '%2E', 'a/../b', '50% off?#1'].forEach((terms) => {
      const { path } = parseLocation(`https://example.com/#/search/${encodeURIComponent(terms)}`);

      expect(isSearchRoute(path)).toBe(true);
      expect(searchTerms.current).toBe(terms);
    });
  });

  describe('route matching', () => {
    it('should return false for non-search routes', () => {
      expect(isSearchRoute('/contents')).toBe(false);
      expect(isSearchRoute('/assets')).toBe(false);
      expect(isSearchRoute('/settings')).toBe(false);
      expect(isSearchRoute('/')).toBe(false);
      expect(isSearchRoute('/search')).toBe(false);
      expect(isSearchRoute('/search/')).toBe(false);
    });

    it('should return true for valid search routes with URL-encoded terms', () => {
      expect(isSearchRoute('/search/hello')).toBe(true);
      expect(isSearchRoute('/search/hello%20world')).toBe(true);
      expect(isSearchRoute('/search/test%20query%20123')).toBe(true);
    });

    it('should return true for search routes with special characters', () => {
      expect(isSearchRoute('/search/hello-world')).toBe(true);
      expect(isSearchRoute('/search/hello_world')).toBe(true);
      expect(isSearchRoute('/search/hello.world')).toBe(true);
      expect(isSearchRoute('/search/hello@world')).toBe(true);
    });

    it('should return true for search routes with numbers', () => {
      expect(isSearchRoute('/search/test123')).toBe(true);
      expect(isSearchRoute('/search/123')).toBe(true);
      expect(isSearchRoute('/search/test-2024')).toBe(true);
    });
  });

  describe('store updates - searchTerms', () => {
    it('should set searchTerms when navigating to a search route with new terms', () => {
      const result = isSearchRoute('/search/hello');

      expect(result).toBe(true);
      expect(searchTerms.current).toBe('hello');
    });

    it('should decode URL-encoded search terms', () => {
      isSearchRoute('/search/hello%20world');

      expect(searchTerms.current).toBe('hello%20world');
    });

    it('should not update searchTerms if they are already set to the same value', () => {
      searchTerms.current = 'hello';

      const setter = vi.spyOn(searchTerms, 'current', 'set');

      isSearchRoute('/search/hello');

      expect(setter).not.toHaveBeenCalled();
      expect(searchTerms.current).toBe('hello');

      setter.mockRestore();
    });

    it('should update searchTerms when navigating to a search route with different terms', () => {
      searchTerms.current = 'old';

      isSearchRoute('/search/new');

      expect(searchTerms.current).toBe('new');
    });

    it('should preserve empty string if route has no terms after /search/', () => {
      searchTerms.current = 'previous';

      const result = isSearchRoute('/search/');

      expect(result).toBe(false);
      expect(searchTerms.current).toBe('previous');
    });
  });

  describe('store updates - searchOrigin', () => {
    it('should keep the origin of the current search, e.g. when coming back from a result', () => {
      searchTerms.current = 'hello';
      searchOrigin.current = { scope: { collectionName: 'posts' } };

      isSearchRoute('/search/hello');

      expect(searchOrigin.current.scope).toEqual({ collectionName: 'posts' });
    });

    it('should forget the origin for another search, e.g. one in the history', () => {
      searchTerms.current = 'hello';
      searchOrigin.current = { path: '/collections/posts', scope: { collectionName: 'posts' } };

      isSearchRoute('/search/other');

      expect(searchOrigin.current).toEqual({ scope: {} });
    });
  });

  describe('store updates - searchMode', () => {
    it('should set searchMode to "contents" when currently null', () => {
      expect(searchMode.current).toBe(null);

      isSearchRoute('/search/test');

      expect(searchMode.current).toBe('contents');
    });

    it('should take a URL without a folder for a content search', () => {
      searchMode.current = 'assets';

      isSearchRoute('/search/test');

      expect(searchMode.current).toBe('contents');
    });

    it('should set searchMode to "contents" even if searchTerms are not updated', () => {
      searchTerms.current = 'test';
      searchMode.current = null;

      isSearchRoute('/search/test');

      expect(searchMode.current).toBe('contents');
    });

    it('should maintain searchMode if it is already set to "contents"', () => {
      searchMode.current = 'contents';

      isSearchRoute('/search/new-terms');

      expect(searchMode.current).toBe('contents');
    });
  });

  describe('combined store behavior', () => {
    it('should update both stores when navigating to a new search route', () => {
      isSearchRoute('/search/query');

      expect(searchTerms.current).toBe('query');
      expect(searchMode.current).toBe('contents');
    });

    it('should handle multiple consecutive searches with different terms', () => {
      isSearchRoute('/search/first');
      expect(searchTerms.current).toBe('first');
      expect(searchMode.current).toBe('contents');

      isSearchRoute('/search/second');
      expect(searchTerms.current).toBe('second');
      expect(searchMode.current).toBe('contents');

      isSearchRoute('/search/third');
      expect(searchTerms.current).toBe('third');
      expect(searchMode.current).toBe('contents');
    });
  });

  describe('edge cases', () => {
    it('should handle very long search terms', () => {
      const longTerm = 'a'.repeat(1000);

      isSearchRoute(`/search/${longTerm}`);

      expect(searchTerms.current).toBe(longTerm);
    });

    it('should handle search terms with Unicode characters', () => {
      isSearchRoute('/search/café');

      expect(searchTerms.current).toBe('café');
    });

    it('should handle search terms with slashes encoded as %2F', () => {
      isSearchRoute('/search/path%2Fto%2Ffile');

      expect(searchTerms.current).toBe('path%2Fto%2Ffile');
    });

    it('should handle search terms with query-like patterns', () => {
      isSearchRoute('/search/key=value&other=test');

      expect(searchTerms.current).toBe('key=value&other=test');
    });
  });

  describe('return value consistency', () => {
    it('should return true consistently for the same valid route', () => {
      expect(isSearchRoute('/search/test')).toBe(true);
      expect(isSearchRoute('/search/test')).toBe(true);
      expect(isSearchRoute('/search/test')).toBe(true);
    });

    it('should return false consistently for non-search routes', () => {
      expect(isSearchRoute('/contents')).toBe(false);
      expect(isSearchRoute('/contents')).toBe(false);
      expect(isSearchRoute('/assets')).toBe(false);
    });

    it('should maintain correct return value after store modifications', () => {
      searchMode.current = 'assets';
      searchTerms.current = 'existing';

      expect(isSearchRoute('/search/new')).toBe(true);
      expect(isSearchRoute('/contents')).toBe(false);
    });
  });
});

describe('isSearchResultsPath', () => {
  beforeEach(() => {
    searchMode.current = null;
    searchTerms.current = '';
  });

  it('should tell the search results page from other pages', () => {
    expect(isSearchResultsPath('/search/hello')).toBe(true);
    expect(isSearchResultsPath('/search')).toBe(false);
    expect(isSearchResultsPath('/collections/posts')).toBe(false);
  });

  it('should leave the search state alone', () => {
    isSearchResultsPath('/search/hello');

    expect(searchTerms.current).toBe('');
    expect(searchMode.current).toBeNull();
  });
});

describe('getSearchedLibraryPath', () => {
  it('should give the library being searched', () => {
    searchMode.current = 'assets';
    expect(getSearchedLibraryPath()).toBe('/assets');

    searchMode.current = 'contents';
    expect(getSearchedLibraryPath()).toBe('/collections');

    searchMode.current = null;
    expect(getSearchedLibraryPath()).toBe('/collections');
  });
});

describe('search scope in the URL', () => {
  const folder = /** @type {any} */ ({ internalPath: 'static/a b' });

  beforeEach(() => {
    searchMode.current = null;
    searchScope.current = {};
    vi.stubGlobal('window', { history: { state: null } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /**
   * Follow the URL built for the given scope.
   * @param {'contents' | 'assets'} mode Search mode.
   * @param {any} scope Scope.
   * @returns {{ path: string, params: Record<string, string> }} Parsed URL.
   */
  const follow = (mode, scope) => {
    const url = `https://example.com/#${getSearchResultsPath({ terms: 'a?b', scope, mode })}`;
    const location = parseLocation(url);

    searchMode.current = null;
    isSearchRoute(location.path, location.params);

    return location;
  };

  it('should leave All Contents out, and keep a collection', () => {
    expect(getSearchResultsPath({ terms: 'a', scope: {}, mode: 'contents' })).toBe('/search/a');
    follow('contents', { collectionName: 'posts' });
    expect(searchScope.current).toEqual({ collectionName: 'posts' });
    expect(searchTerms.current).toBe('a?b');
    expect(searchMode.current).toBe('contents');
  });

  it('should tell that assets are searched, even All Assets', () => {
    expect(getSearchResultsPath({ terms: 'a', scope: {}, mode: 'assets' })).toBe(
      '/search/a?folder=-/all',
    );
    follow('assets', {});
    expect(searchScope.current).toEqual({});
    expect(searchMode.current).toBe('assets');
  });

  it('should keep a folder, taking the one in the history state if it has that path', () => {
    follow('assets', { folderPath: 'static/a b', folder });
    expect(searchScope.current).toEqual({ folderPath: 'static/a b' });

    vi.stubGlobal('window', { history: { state: getSearchHistoryState({ folder }) } });
    follow('assets', { folderPath: 'static/a b', folder });
    expect(searchScope.current).toEqual({ folderPath: 'static/a b', folder });

    follow('assets', { folderPath: 'other' });
    expect(searchScope.current).toEqual({ folderPath: 'other' });
  });

  it('should keep the same object while the scope is unchanged', () => {
    follow('contents', { collectionName: 'posts' });

    const scope = searchScope.current;

    follow('contents', { collectionName: 'posts' });
    expect(searchScope.current).toBe(scope);
  });
});
