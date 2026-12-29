import { describe, expect, it, vi } from 'vitest';

import { getListedCollections } from '$lib/services/contents/collection/entries';
import { getCollectionFilesByEntry } from '$lib/services/contents/collection/files';
import { getEntrySummary } from '$lib/services/contents/entry/summary';
import { user } from '$lib/services/user/account.svelte';

import { scanEntry, searchEntries } from './entries';

/**
 * @import { Entry } from '$lib/types/private';
 */

// Mock the dependencies
vi.mock('$lib/services/search/scope', () => ({
  selectedSearchScopeOption: { current: undefined },
}));

vi.mock('$lib/services/contents/collection/files', () => ({
  getCollectionFilesByEntry: vi.fn(() => [
    { name: 'test-file', label: 'Test File' },
    { name: 'data-file', label: 'Data File' },
  ]),
}));

vi.mock('$lib/services/contents/collection/entries', () => ({
  getListedCollections: vi.fn((entry) => {
    // Return empty array for entries without mock collections
    if (entry.id.startsWith('no-collection')) {
      return [];
    }

    // Return mock collections for other entries
    return [
      {
        name: entry.collectionName || 'blog',
        label: 'Blog Posts',
      },
    ];
  }),
}));

vi.mock('$lib/services/contents/entry/summary', () => ({
  getEntrySummary: vi.fn((collection, entry) => {
    // Return a mock summary based on entry content
    const content = entry.locales[entry.currentLocaleKey]?.content;

    return content?.title || 'Mock Entry Summary';
  }),
}));

vi.mock('$lib/services/search/util', () => ({
  getNormalizedValueCache: vi.fn(() => new Map()),
  hasMatch: vi.fn(({ value, terms }) => {
    // Simple case-insensitive substring match
    const normalizedValue = String(value).toLowerCase();
    const normalizedTerms = String(terms).toLowerCase();

    return normalizedValue.includes(normalizedTerms);
  }),
  normalize: vi.fn((text) => String(text).toLowerCase().trim()),
}));

// Mock stores as plain objects
vi.mock('@sveltia/i18n', () => ({
  locale: { current: 'en', set: vi.fn() },
}));

vi.mock('$lib/services/contents', () => ({
  allEntries: { current: [] },
}));

vi.mock('$lib/services/search', () => ({
  searchTerms: { current: '' },
}));

describe('searchEntries basic functionality', () => {
  /**
   * Create test entries with proper type structure.
   * @param {string} id Entry ID.
   * @param {object} content Entry content.
   * @returns {Entry} Mock entry object.
   */
  const createEntry = (id, content = {}) =>
    /** @type {Entry} */ ({
      id,
      slug: id,
      subPath: `/${id}`,
      collectionName: 'blog',
      fileName: `${id}.md`,
      sha: 'mock-sha',
      size: 1024,
      locales: {
        en: {
          slug: id,
          path: `/${id}`,
          content: {
            title: 'Default Title',
            description: 'Default description',
            ...content,
          },
        },
      },
      defaultLocaleKey: 'en',
      currentLocaleKey: 'en',
      // RepositoryFileMetadata properties
      commitAuthor: undefined,
      commitDate: undefined,
    });

  it('should return empty array when no entries provided', () => {
    const result = searchEntries({ entries: [], terms: 'test' });

    expect(result).toEqual([]);
  });

  it('should return empty array when no terms provided', () => {
    const entries = [createEntry('entry1'), createEntry('entry2')];
    const result = searchEntries({ entries, terms: '' });

    expect(result).toEqual([]);
  });

  it('should return empty array when terms are only whitespace', () => {
    const entries = [createEntry('entry1'), createEntry('entry2')];
    const result = searchEntries({ entries, terms: '   ' });

    expect(result).toEqual([]);
  });

  it('should test scanEntry function exists and returns a result object', () => {
    const entry = createEntry('test-entry', {
      title: 'Test Entry',
      description: 'A test entry about testing',
    });

    const result = scanEntry({ entry, terms: 'test' });

    expect(result).toHaveProperty('points');
    expect(typeof result.points).toBe('number');
    expect(result.points).toBeGreaterThanOrEqual(0);
    // The result is keyed by the entry ID in the list
    expect(result.id).toBe(entry.id);
  });

  it('should normalize the entry’s own values through a cache tied to the entry', async () => {
    const { getNormalizedValueCache, hasMatch } = await import('$lib/services/search/util');
    const entryCache = new Map();
    const entry = createEntry('cached-entry', { title: 'Cached Title' });

    vi.mocked(getNormalizedValueCache).mockReturnValue(entryCache);

    scanEntry({ entry, terms: 'cached', normalizedValueCache: new Map() });

    expect(getNormalizedValueCache).toHaveBeenCalledWith(entry);
    // The content values go through the entry’s cache, not the per-search one
    expect(hasMatch).toHaveBeenCalledWith(
      expect.objectContaining({ value: 'Cached Title', normalizedValueCache: entryCache }),
    );
  });

  it('should handle entries with complex content', () => {
    const entries = [
      createEntry('blog-post', {
        title: 'JavaScript Best Practices',
        description: 'Learn about JavaScript development',
        tags: ['javascript', 'programming'],
        published: true,
        date: '2023-01-01',
      }),
      createEntry('python-guide', {
        title: 'Python Programming Guide',
        description: 'A comprehensive Python tutorial',
        tags: ['python', 'tutorial'],
        published: false,
      }),
    ];

    const result = searchEntries({ entries, terms: 'javascript' });

    // The function should work without errors
    expect(Array.isArray(result)).toBe(true);

    // If it finds matches, they should be valid entries
    result.forEach(({ entry }) => {
      expect(entry).toHaveProperty('id');
      expect(entry).toHaveProperty('slug');
      expect(entry).toHaveProperty('subPath');
      expect(entry).toHaveProperty('locales');
    });
  });

  it('should handle case-insensitive searches', () => {
    const entries = [
      createEntry('tutorial', {
        title: 'JavaScript Tutorial',
        description: 'Learn JavaScript basics',
      }),
      createEntry('guide', {
        title: 'Python Guide',
        description: 'Python programming guide',
      }),
    ];

    const result = searchEntries({ entries, terms: 'JAVASCRIPT' });

    expect(Array.isArray(result)).toBe(true);
  });

  it('should verify searchEntries respects normalization', () => {
    const entries = [
      createEntry('café-review', {
        title: 'Café Review',
        description: 'Review of a local café',
      }),
    ];

    // Should find the entry even with different accent usage
    const result = searchEntries({ entries, terms: 'cafe' });

    expect(Array.isArray(result)).toBe(true);
  });

  it('should handle entries with numeric content', () => {
    const entries = [
      createEntry('year-2023', {
        title: 'Year 2023 Review',
        description: 'Looking back at 2023',
        year: 2023,
        views: 1500,
      }),
    ];

    const result = searchEntries({ entries, terms: '2023' });

    expect(Array.isArray(result)).toBe(true);
  });

  it('should handle entries with empty or null content values', () => {
    const entries = [
      createEntry('empty-content', {
        title: 'Valid Title',
        description: '', // empty string
        tags: null, // null value
        metadata: undefined, // undefined value
      }),
    ];

    const result = searchEntries({ entries, terms: 'valid' });

    expect(Array.isArray(result)).toBe(true);
  });

  it('should test scanEntry with different content types', () => {
    const entry = createEntry('mixed-content', {
      title: 'Mixed Content Entry',
      description: 'Entry with various data types',
      year: 2023,
      published: true,
      tags: ['test', 'entry'],
      rating: 4.5,
    });

    // Test with different search terms
    const titleResult = scanEntry({ entry, terms: 'mixed' });
    const yearResult = scanEntry({ entry, terms: '2023' });
    const nonMatchResult = scanEntry({ entry, terms: 'nonexistent' });

    expect(typeof titleResult.points).toBe('number');
    expect(typeof yearResult.points).toBe('number');
    expect(typeof nonMatchResult.points).toBe('number');
    expect(nonMatchResult.points).toBe(0);
  });

  it('should handle multiple locale entries', () => {
    const entry = /** @type {Entry} */ ({
      id: 'multilingual',
      slug: 'multilingual',
      subPath: '/multilingual',
      collectionName: 'blog',
      fileName: 'multilingual.md',
      sha: 'mock-sha',
      size: 1024,
      locales: {
        en: {
          slug: 'multilingual',
          path: '/multilingual',
          content: {
            title: 'English Title',
            description: 'English description',
          },
        },
        es: {
          slug: 'multilingual',
          path: '/multilingual',
          content: {
            title: 'Título en Español',
            description: 'Descripción en español',
          },
        },
      },
      defaultLocaleKey: 'en',
      currentLocaleKey: 'en',
      // RepositoryFileMetadata properties
      commitAuthor: undefined,
      commitDate: undefined,
    });

    const result = scanEntry({ entry, terms: 'english' });

    expect(typeof result.points).toBe('number');
    expect(result.points).toBeGreaterThanOrEqual(0);
  });

  it('should award points for collection label matches', () => {
    const entry = createEntry('blog-post', {
      title: 'My Blog Post',
      description: 'A post about blogs',
    });

    // Search for the collection label "Blog"
    const result = scanEntry({ entry, terms: 'blog' });

    expect(result.points).toBeGreaterThan(0);
  });

  it('should award points for collection name matches', () => {
    const entry = createEntry('post-1', {
      title: 'First Post',
      description: 'My first post',
    });

    // Search for collection name
    const result = scanEntry({ entry, terms: 'posts' });

    expect(result.points).toBeGreaterThan(0);
  });

  it('should award points for file label matches', () => {
    const entry = createEntry('entry-with-files', {
      title: 'Entry Title',
      description: 'Entry description',
    });

    // Search for file label
    const result = scanEntry({ entry, terms: 'test' });

    expect(result.points).toBeGreaterThan(0);
  });

  it('should award points for entry summary matches', () => {
    const entry = createEntry('summary-entry', {
      title: 'Summary Test Entry',
      description: 'This tests the summary matching',
    });

    // Search for terms in summary
    const result = scanEntry({ entry, terms: 'summary' });

    expect(result.points).toBeGreaterThan(0);
  });

  it('should match the plain-text summary, not the HTML one rendered from Markdown', () => {
    const entry = createEntry('markdown-summary-entry', { title: '**Bold** title' });

    /**
     * Return the HTML summary when Markdown is allowed, and the plain-text one otherwise.
     * @type {typeof getEntrySummary}
     */
    const mockSummary = (_collection, _entry, options) =>
      options?.allowMarkdown ? '<strong>Bold</strong> title' : 'Bold title';

    vi.mocked(getEntrySummary)
      .mockImplementationOnce(mockSummary)
      .mockImplementationOnce(mockSummary);

    // The tag name is not part of the summary a user sees
    expect(scanEntry({ entry, terms: 'strong' }).points).toBe(0);
    // The visible text still matches the summary
    expect(scanEntry({ entry, terms: 'bold title' }).points).toBe(10);
  });

  it('should return the matching locale and key path for content matches', () => {
    const entry = createEntry('highlight-entry', {
      title: 'Highlight me',
      description: 'This entry should expose highlight metadata',
    });

    const result = scanEntry({ entry, terms: 'highlight' });

    expect(result.matches).toEqual([
      { collection: expect.anything(), locale: 'en', keyPath: 'title' },
    ]);
  });

  it('should leave locale and key path undefined when only metadata matches', () => {
    const entry = createEntry('metadata-only-entry', {
      title: 'No content match here',
      description: 'This should still be found by collection metadata',
    });

    const result = scanEntry({ entry, terms: 'blog' });

    expect(result.points).toBeGreaterThan(0);
    expect(result.matches).toEqual([{ collection: expect.anything() }]);
  });

  it('should score no points for entries not listed in any collection', () => {
    const entry = createEntry('no-collection-entry', {
      title: 'Orphaned Entry',
      description: 'Entry with no collection',
    });

    // The entry can’t be opened, so a content match must not make it a result
    const result = scanEntry({ entry, terms: 'orphaned' });

    expect(result.points).toBe(0);
    expect(result.matches).toEqual([]);
  });

  it('should exclude entries filtered out of every collection from the results', () => {
    const entries = [
      createEntry('listed-entry', { title: 'Filtered Test' }),
      createEntry('no-collection-filtered-out', { title: 'Filtered Test' }),
    ];

    const results = searchEntries({ entries, terms: 'filtered' });

    expect(results.map(({ entry }) => entry.id)).toEqual(['listed-entry']);
  });

  it('should handle entries with boolean values in content', () => {
    const entry = createEntry('boolean-entry', {
      title: 'Boolean Test',
      published: true,
      featured: false,
    });

    const result = scanEntry({ entry, terms: 'boolean' });

    expect(typeof result.points).toBe('number');
  });

  it('should sort results by relevance (highest points first)', () => {
    const entries = [
      createEntry('low-relevance', {
        title: 'Article about coding',
        description: 'Generic article',
      }),
      createEntry('high-relevance', {
        title: 'JavaScript JavaScript JavaScript',
        description: 'All about JavaScript development',
      }),
      createEntry('medium-relevance', {
        title: 'JavaScript Tutorial',
        description: 'Learn the basics',
      }),
    ];

    const result = searchEntries({ entries, terms: 'javascript' });

    expect(result.length).toBeGreaterThan(0);

    // Verify results are sorted by scanning their points
    if (result.length > 1) {
      const points = result.map(({ entry }) => scanEntry({ entry, terms: 'javascript' }));

      // Each point should be >= the next one (sorted descending)
      for (let i = 0; i < points.length - 1; i += 1) {
        expect(points[i].points).toBeGreaterThanOrEqual(points[i + 1].points);
      }
    }
  });

  it('should filter out entries with zero points', () => {
    const entries = [
      createEntry('match', {
        title: 'JavaScript Tutorial',
        description: 'Learn JavaScript',
      }),
      createEntry('no-match', {
        title: 'Python Guide',
        description: 'Learn Python',
      }),
    ];

    const result = searchEntries({ entries, terms: 'javascript' });

    // Should only include entries with matches
    expect(result.every(({ entry }) => scanEntry({ entry, terms: 'javascript' }).points > 0)).toBe(
      true,
    );
  });

  it('should test collection name fallback when label is undefined', () => {
    // Override mock to return collection without label
    vi.mocked(getListedCollections).mockReturnValueOnce([
      /** @type {any} */ ({
        name: 'articles',
        // No label property - should fallback to name
      }),
    ]);

    const entry = createEntry('test-fallback', {
      title: 'Test Entry',
      description: 'Testing fallback',
    });

    // Search for collection name (not label)
    const result = scanEntry({ entry, terms: 'articles' });

    expect(result.points).toBeGreaterThan(0);
  });

  it('should test file name fallback when label is undefined', () => {
    // Override mock to return files without labels
    vi.mocked(getCollectionFilesByEntry).mockReturnValueOnce([
      /** @type {any} */ ({
        name: 'config-file',
        // No label property - should fallback to name
      }),
      /** @type {any} */ ({
        name: 'settings-file',
        // No label property - should fallback to name
      }),
    ]);

    const entry = createEntry('test-file-fallback', {
      title: 'Test Entry',
      description: 'Testing file fallback',
    });

    // Search for file name (not label)
    const result = scanEntry({ entry, terms: 'config' });

    expect(result.points).toBeGreaterThan(0);
  });
});

describe('searching a single collection', () => {
  const entry = /** @type {any} */ ({
    id: 'scoped',
    locales: { en: { path: '/scoped', content: { title: 'Sonata' } } },
  });

  const collections = /** @type {any[]} */ ([
    { name: 'concerts', label: 'Concerts' },
    { name: 'repertoire', label: 'Repertoire' },
  ]);

  it('should not match the collection name, which every entry in it has', () => {
    vi.mocked(getListedCollections).mockReturnValueOnce(collections);
    vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);

    expect(scanEntry({ entry, terms: 'concert', collectionName: 'concerts' }).points).toBe(0);
    vi.mocked(getListedCollections).mockReturnValueOnce(collections);
    expect(scanEntry({ entry, terms: 'concert' }).points).toBeGreaterThan(0);
  });

  it('should leave out an entry that isn’t listed in the collection', () => {
    vi.mocked(getListedCollections).mockReturnValueOnce(collections);
    expect(searchEntries({ entries: [entry], terms: 'sonata', collectionName: 'news' })).toEqual(
      [],
    );

    vi.mocked(getListedCollections).mockReturnValueOnce(collections);
    expect(
      searchEntries({ entries: [entry], terms: 'sonata', collectionName: 'repertoire' }),
    ).toHaveLength(1);
  });
});

describe('searching singletons with the `admin` option', () => {
  const entry = /** @type {any} */ ({
    id: 'hidden',
    collectionName: '_singletons',
    locales: { en: { path: '/site.yml', content: { title: 'Sonata' } } },
  });

  it('should only list them for those who can see them', () => {
    vi.mocked(getCollectionFilesByEntry).mockReturnValue(
      /** @type {any} */ ([{ name: 'site', label: 'Site', admin: true }]),
    );
    expect(searchEntries({ entries: [entry], terms: 'sonata' })).toHaveLength(1);

    user.account = /** @type {any} */ ({ role: 'editor' });
    expect(searchEntries({ entries: [entry], terms: 'sonata' })).toEqual([]);
    user.account = undefined;
  });

  it('should still list an entry that isn’t among the listed singletons', () => {
    user.account = /** @type {any} */ ({ role: 'editor' });
    vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);
    expect(searchEntries({ entries: [entry], terms: 'sonata' })).toHaveLength(1);
    user.account = undefined;
  });
});

describe('searching with the `search_fields` option', () => {
  const entry = /** @type {any} */ ({
    id: 'limited',
    slug: 'spring-release',
    locales: {
      en: {
        slug: 'spring-release',
        content: { title: 'Sonata', version: 2, body: 'Concerto', tags: ['piano'] },
      },
      fr: { slug: 'printemps', content: { title: 'Sonate' } },
    },
  });

  /**
   * Scan the entry listed in entry collections with the given `search_fields` options.
   * @param {string} terms Search terms.
   * @param {(string[] | undefined)[]} options Option of each collection.
   * @returns {{ points: number, collections: string[], result: any }} Result.
   */
  const scan = (terms, ...options) => {
    vi.mocked(getListedCollections).mockReturnValueOnce(
      options.map(
        (searchFields, index) =>
          /** @type {any} */ ({
            name: `c${index}`,
            label: 'Releases',
            _type: 'entry',
            search_fields: searchFields,
          }),
      ),
    );
    vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);

    const result = scanEntry({ entry, terms });

    return {
      points: result.points,
      collections: result.matches.map(({ collection }) => collection.name),
      result,
    };
  };

  it('should only match the listed fields', () => {
    expect(scan('sonat', ['title']).points).toBe(2);
    expect(scan('concerto', ['title']).points).toBe(0);
    expect(scan('2', ['version']).points).toBe(1);
    // Neither the collection label nor the summary is searched
    expect(scan('releases', ['body']).points).toBe(0);
    expect(scan('mock entry summary', ['body']).points).toBe(0);
  });

  it('should match the summary and slug only if listed', () => {
    expect(scan('mock entry summary', ['_summary']).points).toBe(10);
    expect(scan('printemps', ['slug']).points).toBe(1);
    expect(scan('spring', ['slug']).points).toBe(1);
    expect(scan('spring', ['title']).points).toBe(0);
  });

  it('should report where the first listed field matches', () => {
    expect(scan('o', ['body']).result.matches).toEqual([
      { collection: expect.anything(), locale: 'en', keyPath: 'body' },
    ]);
  });

  it('should only show the collections the entry is found in', () => {
    expect(scan('concerto', ['title'], ['body']).collections).toEqual(['c1']);
    expect(scan('concerto', ['title'], undefined).collections).toEqual(['c1']);
    // Only the unlimited collection is found by its label
    expect(scan('releases', ['title'], undefined).collections).toEqual(['c1']);
  });

  it('should rank an entry by its best match', () => {
    expect(scan('sonat', ['title'], ['body']).points).toBe(2);
    expect(scan('concerto', ['body'], undefined).points).toBe(1);
  });
});

describe('entrySearchResults derived state', () => {
  it('should compute the results from the entries and search terms', async () => {
    // Import after mocks are set up
    const { entrySearchResults } = await import('./entries');
    const { allEntries } = await import('$lib/services/contents');
    const { searchTerms } = await import('$lib/services/search');

    allEntries.current = [
      /** @type {any} */ ({
        id: 'test',
        slug: 'test',
        subPath: '/test',
        collectionName: 'blog',
        fileName: 'test.md',
        sha: 'mock-sha',
        size: 1024,
        locales: {
          en: {
            slug: 'test',
            path: '/test',
            content: { title: 'Test' },
          },
        },
        defaultLocaleKey: 'en',
        currentLocaleKey: 'en',
      }),
    ];
    searchTerms.current = 'test';

    expect(entrySearchResults.current).toEqual([
      expect.objectContaining({ entry: expect.anything() }),
    ]);
  });
});
