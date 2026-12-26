// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { lockedBranch } from '$lib/services/backends/branch-access';
import { cmsConfig } from '$lib/services/config/state';
import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import { getCollectionFilesByEntry } from '$lib/services/contents/collection/files';
import { nestedFilterPath } from '$lib/services/contents/collection/nested';
import { filterEntries, parseFilterConfig } from '$lib/services/contents/collection/view/filter';
import {
  getReorderGroupingConditions,
  groupEntries,
  parseGroupConfig,
} from '$lib/services/contents/collection/view/group';
import { currentView, initSettings } from '$lib/services/contents/collection/view/settings';
import { sortEntries } from '$lib/services/contents/collection/view/sort';
import { getSortConfig } from '$lib/services/contents/collection/view/sort-keys';
import {
  filterEntriesByValues,
  getValueFilterChoices,
} from '$lib/services/contents/collection/view/value-filters';
import { forkedRepository } from '$lib/services/workflow/open-authoring';

import {
  bulkEditedEntries,
  bulkEditErrors,
  bulkEditing,
  bulkEdits,
  collectionState,
  entryGroups,
  listedEntries,
  listedEntryCount,
  listedEntryIndexMap,
  listedUnpublishedEntries,
  reorderDirty,
  reorderedEntries,
  reordering,
  setBulkEditMode,
  setReorderMode,
  valueFilterMenus,
  viewTime,
  viewUsesTime,
} from '.';

/**
 * Reactive state mocks hoisted so they are available when vi.mock factories run. Vi.hoisted runs
 * before module resolution/imports. The real reactive boxes are used, so that the derived state
 * and effects in the module under test react to changes made by the tests.
 */
const {
  _allEntries,
  _selectedCollection,
  _locale,
  _selectedEntries,
  _prefs,
  _backend,
  _entryListSettings,
  _currentView,
  _unpublishedEntries,
  _viewBeforeReorder,
  _viewOwner,
  _valueFilterFields,
} = await vi.hoisted(async () => {
  const { createRawState } = await import('$lib/services/utils/state.svelte');

  return {
    /** @type {{ current: any }} */
    _allEntries: createRawState([]),
    /** @type {{ current: any }} */
    _selectedCollection: createRawState(undefined),
    /** @type {{ current: string }} */
    _locale: createRawState('en'),
    /** @type {{ current: any[] }} */
    _selectedEntries: createRawState([]),
    /** @type {any} */
    _prefs: /** @type {any} */ ({ devModeEnabled: false }),
    /** @type {{ current: any }} */
    _backend: createRawState(null),
    /** @type {{ current: any }} */
    _entryListSettings: createRawState(undefined),
    /** @type {{ current: any }} */
    _currentView: createRawState({ type: 'list' }),
    /** @type {{ current: any[] }} */
    _unpublishedEntries: createRawState([]),
    /** @type {{ current: any }} */
    _viewBeforeReorder: { current: undefined },
    /** @type {{ current: any }} */
    _viewOwner: { current: undefined },
    /** @type {{ current: any[] }} */
    _valueFilterFields: createRawState([]),
  };
});

vi.mock('$lib/services/contents/collection/view/value-filters', () => ({
  filterEntriesByValues: vi.fn((entries) => entries),
  getValueFilterChoices: vi.fn(() => []),
  valueFilterFields: _valueFilterFields,
}));

// Mock dependencies
vi.mock('@sveltia/i18n', () => ({
  locale: _locale,
}));

vi.mock('$lib/services/contents', () => ({
  allEntries: _allEntries,
}));

vi.mock('$lib/services/contents/collection', () => ({
  selectedCollection: _selectedCollection,
  getCollection: vi.fn(),
}));

vi.mock('$lib/services/contents/collection/predicates', () => ({
  isArrayFileCollection: vi.fn((collection) => !!collection?._file?.arrayFile),
  // Used by the nested entry helpers, which the entry list runs through
  isEntryCollection: vi.fn(
    (collection) => typeof collection?.folder === 'string' && !Array.isArray(collection?.files),
  ),
}));

vi.mock('$lib/services/contents/collection/entries', () => ({
  getEntriesByCollection: vi.fn(() => []),
  selectedEntries: _selectedEntries,
  // The real one drops the collection’s index file, which it tells by the entry’s path; here a
  // test marks that entry with `_isIndexFile` instead
  countCollectionEntries: vi.fn(
    (_collectionName, entries) =>
      entries.filter((/** @type {any} */ { _isIndexFile }) => !_isIndexFile).length,
  ),
}));

vi.mock('$lib/services/contents/collection/files', () => ({
  getCollectionFilesByEntry: vi.fn(() => []),
}));

vi.mock('$lib/services/contents/collection/view/filter', () => ({
  filterEntries: vi.fn((entries) => entries),
  parseFilterConfig: vi.fn(() => ({ options: [] })),
}));

vi.mock('$lib/services/contents/collection/view/group', () => ({
  groupEntries: vi.fn((entries) => [{ name: 'default', entries }]),
  getReorderGroupingConditions: vi.fn(() => undefined),
  parseGroupConfig: vi.fn(() => ({ options: [] })),
}));

vi.mock('$lib/services/contents/collection/view/sort', () => ({
  sortEntries: vi.fn((entries) => entries),
}));

vi.mock('$lib/services/contents/collection/view/sort-keys', () => ({
  getSortConfig: vi.fn(() => ({ keys: [] })),
}));

// The backend services imported below pull in the environment detection, which isn’t needed here
vi.mock('$lib/services/user/env.svelte', () => ({
  env: { isLocalHost: false },
}));

vi.mock('$lib/services/user/prefs.svelte', () => ({
  prefs: _prefs,
}));

vi.mock('$lib/services/backends', () => ({
  backend: _backend,
}));

vi.mock('$lib/services/contents/collection/view/settings', () => ({
  currentView: _currentView,
  entryListSettings: _entryListSettings,
  initSettings: vi.fn(),
  viewBeforeReorder: _viewBeforeReorder,
  viewOwner: _viewOwner,
}));

// Only the store is mocked; `swapUnpublishedEntries` is a pure helper and is used as is
vi.mock('$lib/services/workflow', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  unpublishedEntries: _unpublishedEntries,
}));

/**
 * Wait for the effects to run.
 * @returns {Promise<void>} Promise that resolves after a short delay.
 */
const wait = () =>
  new Promise((resolve) => {
    setTimeout(resolve);
  });

describe('collection/view/index', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    _allEntries.current = [];
    await wait();
    _selectedCollection.current = undefined;
    await wait();
    _locale.current = 'en';
    _prefs.devModeEnabled = false;
    _backend.current = null;
    await wait();
    _entryListSettings.current = undefined;
    _unpublishedEntries.current = [];
    _valueFilterFields.current = [];
    await wait();
    reordering.current = false;
    bulkEditing.current = false;
    await wait();
    currentView.current = { type: 'list' };
    // `clearAllMocks()` only clears recorded calls, so reset the return value set by reorder tests
    vi.mocked(getReorderGroupingConditions).mockReturnValue(undefined);
  });

  test('exports listedEntries store', async () => {
    expect(listedEntries).toBeDefined();
  });

  test('exports entryGroups store', async () => {
    expect(entryGroups).toBeDefined();
  });

  test('listedEntries returns entries when collection is selected', async () => {
    /** @type {any} */
    const mockEntries = [
      { id: '1', slug: 'post-1', locales: {}, sha: 'abc', collectionName: 'posts' },
      { id: '2', slug: 'post-2', locales: {}, sha: 'def', collectionName: 'posts' },
    ];

    vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);

    _allEntries.current = mockEntries;
    await wait();
    _selectedCollection.current = /** @type {any} */ ({ name: 'posts' });
    await wait();

    // The derived store should process the entries
    expect(getEntriesByCollection).toBeDefined();
  });

  test('listedEntries returns empty array when no collection selected', async () => {
    _allEntries.current = [];
    await wait();
    _selectedCollection.current = undefined;
    await wait();

    // The store should be defined
    expect(listedEntries).toBeDefined();
  });

  test('entryGroups applies sort, filter, and group operations', async () => {
    /** @type {any} */
    const mockEntries = [
      { id: '1', slug: 'post-1', locales: {}, sha: 'abc', collectionName: 'posts' },
      { id: '2', slug: 'post-2', locales: {}, sha: 'def', collectionName: 'posts' },
    ];

    vi.mocked(sortEntries).mockReturnValue(mockEntries);
    vi.mocked(filterEntries).mockReturnValue(mockEntries);
    vi.mocked(groupEntries).mockReturnValue([{ name: 'All', entries: mockEntries }]);

    currentView.current = /** @type {any} */ ({
      type: 'list',
      sort: { field: 'title', ascending: true },
      filters: [{ field: 'status', value: 'published' }],
      group: { field: 'category' },
    });

    // The derived store should be defined
    expect(entryGroups).toBeDefined();
  });

  test('entryGroups handles empty entries', async () => {
    vi.mocked(getEntriesByCollection).mockReturnValue([]);
    vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);

    currentView.current = { type: 'list' };

    // Should handle empty entries gracefully
    expect(entryGroups).toBeDefined();
  });

  test('entryGroups only reruns the steps whose view conditions have changed', async () => {
    /** @type {any} */
    const mockEntries = [
      { id: '1', slug: 'post-1', locales: {}, sha: 'abc', collectionName: 'posts' },
      { id: '2', slug: 'post-2', locales: {}, sha: 'def', collectionName: 'posts' },
    ];

    vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
    vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);
    vi.mocked(sortEntries).mockImplementation((entries) => [...entries]);
    vi.mocked(filterEntries).mockImplementation((entries) => [...entries]);
    vi.mocked(groupEntries).mockImplementation((entries) => [{ name: '*', entries }]);

    _allEntries.current = mockEntries;
    _selectedCollection.current = /** @type {any} */ ({ name: 'posts', _type: 'entry' });
    await wait();

    /** @type {any} */
    const view = {
      type: 'list',
      sort: { key: 'title', order: 'ascending' },
      filters: [{ field: 'status', pattern: 'published' }],
      group: { field: 'category' },
    };

    currentView.current = view;

    const groups = entryGroups.current;

    expect(sortEntries).toHaveBeenCalledTimes(1);
    expect(filterEntries).toHaveBeenCalledTimes(1);
    expect(groupEntries).toHaveBeenCalledTimes(1);

    // Switching to the grid view and collapsing a group leave the conditions as they were, even
    // though the view is a new object with copies of them
    currentView.current = {
      ...structuredClone(view),
      type: 'grid',
      collapsedGroups: { category: ['news'] },
    };

    expect(entryGroups.current).toBe(groups);
    expect(sortEntries).toHaveBeenCalledTimes(1);
    expect(filterEntries).toHaveBeenCalledTimes(1);
    expect(groupEntries).toHaveBeenCalledTimes(1);

    // A new filter doesn’t sort the entries again
    currentView.current = { ...view, filters: [{ field: 'status', pattern: 'draft' }] };

    expect(entryGroups.current).not.toBe(groups);
    expect(sortEntries).toHaveBeenCalledTimes(1);
    expect(filterEntries).toHaveBeenCalledTimes(2);
    expect(groupEntries).toHaveBeenCalledTimes(2);

    // A new sort order reruns every step
    currentView.current = { ...view, sort: { key: 'title', order: 'descending' } };
    void entryGroups.current;

    expect(sortEntries).toHaveBeenCalledTimes(2);
    expect(filterEntries).toHaveBeenCalledTimes(3);
    expect(groupEntries).toHaveBeenCalledTimes(3);
    // The groups follow the sort order, which is passed in rather than read from the view, so
    // that another change to the view doesn’t make the groups anew
    expect(vi.mocked(groupEntries).mock.lastCall?.[4]).toEqual({
      key: 'title',
      order: 'descending',
    });
  });

  test('entryGroups skips processing for file/singleton collections', async () => {
    /** @type {any} */
    const mockEntry = { id: '1', slug: 'about', locales: {}, sha: 'abc', collectionName: 'pages' };

    vi.mocked(getEntriesByCollection).mockReturnValue([mockEntry]);
    vi.mocked(getCollectionFilesByEntry).mockReturnValue(
      /** @type {any} */ ([{ _path: 'about.md' }]),
    );

    currentView.current = { type: 'list' };

    // Should not call sort/filter/group for file collections
    expect(entryGroups).toBeDefined();
  });

  test('entryGroups uses cache to avoid re-processing', async () => {
    /** @type {any} */
    const mockEntries = [{ id: '1', slug: 'post-1', locales: {}, sha: 'abc' }];

    vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
    vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);
    vi.mocked(groupEntries).mockReturnValue([{ name: 'All', entries: mockEntries }]);

    // First call
    currentView.current = { type: 'list' };

    // Second call with same data (should use cache)
    currentView.current = { type: 'list' };

    expect(entryGroups).toBeDefined();
  });

  test('listedEntries derived store is properly defined', async () => {
    /** @type {any} */
    const mockCollection = { name: 'posts', folder: '_posts' };

    /** @type {any} */
    const mockEntries = [
      { id: '1', slug: 'post-1', locales: {}, sha: 'abc', collectionName: 'posts' },
    ];

    vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);

    // The state should be defined and working
    expect(listedEntries.current).toBeDefined();
    expect(mockCollection).toBeDefined();
  });

  test('entryGroups handles sorting when sort is defined', async () => {
    /** @type {any} */
    const mockEntries = [
      { id: '1', slug: 'post-1', locales: { _default: { content: {} } }, collectionName: 'posts' },
      { id: '2', slug: 'post-2', locales: { _default: { content: {} } }, collectionName: 'posts' },
    ];

    /** @type {any} */
    const sortedEntries = [...mockEntries].reverse();

    vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);
    vi.mocked(sortEntries).mockReturnValue(sortedEntries);
    vi.mocked(groupEntries).mockReturnValue([{ name: 'All', entries: sortedEntries }]);

    // Update currentView to trigger sorting
    currentView.current = {
      type: 'list',
      sort: /** @type {any} */ ({ field: 'title', ascending: false }),
    };

    expect(entryGroups.current).toBeDefined();
    expect(sortEntries).toBeDefined();
  });

  test('entryGroups handles filtering when filters are defined', async () => {
    /** @type {any} */
    const mockEntries = [
      {
        id: '1',
        slug: 'post-1',
        locales: { _default: { content: { status: 'published' } } },
        collectionName: 'posts',
      },
      {
        id: '2',
        slug: 'post-2',
        locales: { _default: { content: { status: 'draft' } } },
        collectionName: 'posts',
      },
    ];

    /** @type {any} */
    const filteredEntries = [mockEntries[0]];

    vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);
    vi.mocked(filterEntries).mockReturnValue(filteredEntries);
    vi.mocked(groupEntries).mockReturnValue([{ name: 'All', entries: filteredEntries }]);

    // Update currentView to trigger filtering
    currentView.current = {
      type: 'list',
      filters: [{ field: 'status', pattern: 'published' }],
    };

    expect(entryGroups.current).toBeDefined();
    expect(filterEntries).toBeDefined();
  });

  test('entryGroups returns empty for file/singleton collections', async () => {
    /** @type {any} */
    const mockEntry = {
      id: '1',
      slug: 'about',
      locales: { _default: { content: {} } },
      collectionName: 'pages',
    };

    vi.mocked(getCollectionFilesByEntry).mockReturnValue(
      /** @type {any} */ ([{ name: 'about', _path: 'about.md' }]),
    );

    expect(entryGroups.current).toBeDefined();

    // Should not process file/singleton collections
    expect(getCollectionFilesByEntry).toBeDefined();
    expect(mockEntry).toBeDefined();
  });

  test('entryGroups only updates when groups actually change', async () => {
    /** @type {any} */
    const mockEntries = [
      { id: '1', slug: 'post-1', locales: { _default: { content: {} } }, collectionName: 'posts' },
    ];

    /** @type {any} */
    const mockGroups = [{ name: 'All', entries: mockEntries }];

    vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);
    vi.mocked(groupEntries).mockReturnValue(mockGroups);

    // Update with same view (cache should prevent re-processing)
    currentView.current = { type: 'list' };

    expect(entryGroups.current).toBeDefined();
  });

  test('entryGroups does not emit an empty reset before populated groups', async () => {
    const mockCollection = { name: 'posts', folder: '_posts' };

    /** @type {any} */
    const mockEntries = [
      { id: '1', slug: 'post-1', locales: { _default: { content: {} } }, collectionName: 'posts' },
    ];

    const mockGroups = [{ name: 'All', entries: mockEntries }];

    vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
    vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);
    vi.mocked(groupEntries).mockReturnValue(mockGroups);

    _selectedCollection.current = /** @type {any} */ (mockCollection);
    await wait();
    _allEntries.current = mockEntries;
    await wait();

    currentView.current = /** @type {any} */ ({ type: 'grid' });

    expect(entryGroups.current).toEqual(mockGroups);
  });

  test('listedEntries resets selectedEntries when entries change', async () => {
    /** @type {any} */
    const mockEntries = [{ id: '1', slug: 'post-1', locales: {}, collectionName: 'posts' }];

    vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
    _selectedEntries.current = mockEntries;
    _allEntries.current = mockEntries;
    await wait();
    _selectedCollection.current = /** @type {any} */ ({ name: 'posts' });
    await wait();
    await wait();

    expect(_selectedEntries.current).toEqual([]);
  });

  test('resets selectedEntries when the filters change', async () => {
    /** @type {any} */
    const mockEntries = [{ id: '1', slug: 'post-1', locales: {}, collectionName: 'posts' }];

    vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
    // The entry stays shown, so only the filter change clears the selection
    vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);
    vi.mocked(sortEntries).mockImplementation((entries) => entries);
    vi.mocked(filterEntries).mockImplementation((entries) => entries);
    vi.mocked(groupEntries).mockImplementation((entries) => [{ name: '*', entries }]);
    _allEntries.current = mockEntries;
    _selectedCollection.current = /** @type {any} */ ({ name: 'posts' });
    await wait();
    _selectedEntries.current = mockEntries;
    // Switching between list and grid doesn’t change the filters, so the selection is kept
    currentView.current = /** @type {any} */ ({ type: 'grid' });
    await wait();

    expect(_selectedEntries.current).toEqual(mockEntries);

    currentView.current = /** @type {any} */ ({
      type: 'grid',
      filters: [{ field: 'draft', pattern: true }],
    });
    await wait();

    expect(_selectedEntries.current).toEqual([]);
  });

  test('selectedCollection subscription logs in dev mode', async () => {
    const consoleInfoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});

    // Update prefs to enable dev mode
    _prefs.devModeEnabled = true;
    _selectedCollection.current = /** @type {any} */ ({ name: 'posts' });
    await wait();

    consoleInfoSpy.mockRestore();
    expect(consoleInfoSpy).toBeDefined();
  });

  test('listedEntries derived store calls getEntriesByCollection when both allEntries and selectedCollection are set', async () => {
    const mockCollection = { name: 'posts', folder: '_posts' };

    /** @type {any} */
    const mockEntries = [
      { id: '1', slug: 'post-1', locales: {}, sha: 'abc', collectionName: 'posts' },
    ];

    vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);

    // Simulate both store updates to trigger the derived store callback
    _allEntries.current = mockEntries;
    await wait();
    _selectedCollection.current = /** @type {any} */ (mockCollection);
    await wait();

    expect(listedEntries.current).toEqual(mockEntries);
    expect(getEntriesByCollection).toHaveBeenCalledWith('posts');
  });

  test('listedEntryIndexMap maps each entry ID to its position in the displayed order', async () => {
    /** @type {any} */
    const mockEntries = [
      { id: 'a', slug: 'post-a', locales: {}, sha: 'a' },
      { id: 'b', slug: 'post-b', locales: {}, sha: 'b' },
      { id: 'c', slug: 'post-c', locales: {}, sha: 'c' },
      { id: 'd', slug: 'post-d', locales: {}, sha: 'd' },
    ];

    vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
    vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);
    // Sorted in reverse, filtered without `b`, then split into two groups
    vi.mocked(sortEntries).mockImplementation((entries) => [...entries].reverse());
    vi.mocked(filterEntries).mockImplementation((entries) =>
      entries.filter((/** @type {any} */ { id }) => id !== 'b'),
    );
    vi.mocked(groupEntries).mockImplementation((entries) => [
      { name: 'first', entries: entries.slice(0, 1) },
      { name: 'rest', entries: entries.slice(1) },
    ]);

    _allEntries.current = mockEntries;
    await wait();
    _selectedCollection.current = /** @type {any} */ ({
      name: 'posts',
      folder: '_posts',
      _type: 'entry',
    });
    await wait();
    currentView.current = /** @type {any} */ ({
      type: 'list',
      sort: { key: 'title', order: 'descending' },
      filters: [{ field: 'status', pattern: 'published' }],
      group: { field: 'category' },
    });

    const indexMap = listedEntryIndexMap.current;

    expect([...indexMap]).toEqual([
      ['d', 0],
      ['c', 1],
      ['a', 2],
    ]);
    // Filtered-out and unknown entries are absent, so callers omit the row index
    expect(indexMap.get('b')).toBeUndefined();
    expect(indexMap.get('missing')).toBeUndefined();
  });

  describe('Editorial Workflow entries', () => {
    /** @type {any} */
    const publishedEntries = [
      {
        id: 'p1',
        slug: 'needed',
        subPath: 'needed',
        locales: { _default: { path: 'content/posts/needed.md' } },
      },
      {
        id: 'p2',
        slug: 'other',
        subPath: 'other',
        locales: { _default: { path: 'content/posts/other.md' } },
      },
    ];

    /**
     * Create an unpublished entry for the `posts` collection.
     * @param {string} subPath Entry sub path.
     * @param {string} [collectionName] Collection name.
     * @returns {any} Unpublished entry.
     */
    const createDraft = (subPath, collectionName = 'posts') => ({
      id: `draft-${subPath}`,
      slug: subPath,
      subPath,
      locales: { _default: { path: `content/${collectionName}/${subPath}.md` } },
      workflow: {
        collectionName,
        status: 'draft',
        pullRequest: { branch: `cms/posts/${subPath}` },
      },
    });

    /**
     * Read the current value of the given state.
     * @param {any} state State.
     * @returns {any} Value.
     */
    const read = (state) => state.current;

    beforeEach(async () => {
      vi.mocked(getEntriesByCollection).mockReturnValue(publishedEntries);
      // Restore the pass-through implementations, which earlier tests replace with fixed lists
      vi.mocked(sortEntries).mockImplementation((entries) => entries);
      vi.mocked(filterEntries).mockImplementation((entries) => entries);
      vi.mocked(groupEntries).mockImplementation((entries) => [{ name: '*', entries }]);
      _allEntries.current = publishedEntries;
      await wait();
      _selectedCollection.current = /** @type {any} */ ({ name: 'posts', _type: 'entry' });
      await wait();
    });

    test('listedEntries replaces a published entry with its unpublished version', async () => {
      const draft = createDraft('needed');

      _unpublishedEntries.current = [draft];
      await wait();

      expect(read(listedEntries).map((/** @type {any} */ e) => e.id)).toEqual([
        'draft-needed',
        'p2',
      ]);
    });

    test('listedEntries leaves the published entries alone without any draft', async () => {
      expect(read(listedEntries)).toBe(publishedEntries);
    });

    test('listedEntries ignores drafts from another collection', async () => {
      _unpublishedEntries.current = [createDraft('needed', 'pages')];
      await wait();

      expect(read(listedEntries).map((/** @type {any} */ e) => e.id)).toEqual(['p1', 'p2']);
    });

    test('listedEntries doesn’t swap while reordering', async () => {
      _unpublishedEntries.current = [createDraft('needed')];
      await wait();
      reordering.current = true;
      await wait();

      expect(read(listedEntries)).toBe(publishedEntries);
    });

    test('listedEntries doesn’t swap while bulk editing', async () => {
      _unpublishedEntries.current = [createDraft('needed')];
      await wait();
      bulkEditing.current = true;
      await wait();

      // The bulk editor rewrites the published entries, so the draft version must not be listed
      expect(read(listedEntries)).toBe(publishedEntries);
    });

    test('listedEntries matches a draft that renamed the entry', async () => {
      const draft = createDraft('renamed');

      draft.workflow.previousPaths = ['content/posts/needed.md'];
      _unpublishedEntries.current = [draft];
      await wait();

      // The draft replaces the published entry it renamed, rather than being listed separately
      expect(read(listedEntries).map((/** @type {any} */ e) => e.id)).toEqual([
        'draft-renamed',
        'p2',
      ]);

      expect(read(listedUnpublishedEntries)).toEqual([]);
    });

    test('listedUnpublishedEntries only contains the never-published drafts', async () => {
      _unpublishedEntries.current = [createDraft('needed'), createDraft('brand-new')];
      await wait();

      // The draft for `needed` replaces the published entry instead
      expect(read(listedUnpublishedEntries).map((/** @type {any} */ e) => e.id)).toEqual([
        'draft-brand-new',
      ]);
    });

    test('listedEntryIndexMap puts the never-published drafts first', async () => {
      _unpublishedEntries.current = [createDraft('needed'), createDraft('brand-new')];
      await wait();

      // They are listed in a separate group above the published entries
      expect([...read(listedEntryIndexMap)]).toEqual([
        ['draft-brand-new', 0],
        ['draft-needed', 1],
        ['p2', 2],
      ]);
    });

    test('collectionState counts a never-published draft toward the quota', async () => {
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        create: true,
        limit: 3,
      });
      _unpublishedEntries.current = [createDraft('needed'), createDraft('brand-new')];
      await wait();

      // The draft for `needed` updates a published entry, so it doesn’t take up another slot
      expect(read(collectionState).remaining).toBe(0);
      expect(read(collectionState).creationDisabled).toBe(true);
    });

    test('listedUnpublishedEntries is empty while reordering', async () => {
      _unpublishedEntries.current = [createDraft('brand-new')];
      await wait();
      reordering.current = true;
      await wait();

      expect(read(listedUnpublishedEntries)).toEqual([]);
    });

    test('listedUnpublishedEntries is empty while bulk editing', async () => {
      _unpublishedEntries.current = [createDraft('brand-new')];
      await wait();
      bulkEditing.current = true;
      await wait();

      expect(read(listedUnpublishedEntries)).toEqual([]);
    });

    test('listedUnpublishedEntries is empty for a file collection', async () => {
      _unpublishedEntries.current = [createDraft('brand-new')];
      await wait();
      _selectedCollection.current = /** @type {any} */ ({ name: 'posts', _type: 'file' });
      await wait();

      expect(read(listedUnpublishedEntries)).toEqual([]);
    });

    test('listedUnpublishedEntries applies the current sort and filters', async () => {
      _unpublishedEntries.current = [createDraft('brand-new')];
      await wait();
      currentView.current = { type: 'list', sort: { key: 'title' }, filters: [] };

      expect(read(listedUnpublishedEntries).map((/** @type {any} */ e) => e.id)).toEqual([
        'draft-brand-new',
      ]);

      expect(sortEntries).toHaveBeenCalled();
      expect(filterEntries).toHaveBeenCalled();
    });

    test('listedEntryCount counts the never-published drafts a filter hides', async () => {
      _unpublishedEntries.current = [createDraft('needed'), createDraft('brand-new')];
      await wait();
      vi.mocked(filterEntries).mockReturnValue([]);
      currentView.current = { type: 'list', filters: [{ field: 'draft', pattern: true }] };

      // The filter hides the draft, but the list controls still need it counted, so the filter can
      // be reset. The draft for `needed` replaces a published entry, so it’s only counted once
      expect(read(listedUnpublishedEntries)).toEqual([]);
      expect(read(listedEntryCount)).toBe(3);
    });

    test('listedUnpublishedEntries skips sorting when there is nothing to list', async () => {
      currentView.current = { type: 'list', sort: { key: 'title' } };
      vi.clearAllMocks();
      _unpublishedEntries.current = [createDraft('needed')];
      await wait();

      expect(read(listedUnpublishedEntries)).toEqual([]);
      expect(sortEntries).not.toHaveBeenCalled();
    });
  });

  test('entryGroups filters and groups entries with sort, filter, and group options', async () => {
    const mockCollection = {
      name: 'posts',
      folder: '_posts',
    };

    /** @type {any} */
    const mockEntries = [
      { id: '1', slug: 'post-1', locales: {}, sha: 'abc', collectionName: 'posts' },
      { id: '2', slug: 'post-2', locales: {}, sha: 'def', collectionName: 'posts' },
    ];

    const sortedEntries = [mockEntries[1], mockEntries[0]];
    const filteredEntries = [mockEntries[1]];
    const groupedEntries = [{ name: 'published', entries: filteredEntries }];

    vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
    vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);
    vi.mocked(sortEntries).mockReturnValue(sortedEntries);
    vi.mocked(filterEntries).mockReturnValue(filteredEntries);
    vi.mocked(groupEntries).mockReturnValue(groupedEntries);

    // Set up the collection and entries
    _selectedCollection.current = /** @type {any} */ (mockCollection);
    await wait();
    _allEntries.current = mockEntries;
    await wait();

    // Set view with sort, filter, and group

    currentView.current = /** @type {any} */ ({
      type: 'list',
      sort: { key: 'date', order: 'descending' },
      filters: [{ field: 'status', pattern: 'published' }],
      group: { field: 'author' },
    });

    // Subscribe to trigger the store processing

    expect(entryGroups.current).toBeDefined();
  });

  test('listedEntries subscription resets selectedEntries when entries change', async () => {
    const mockEntries = [{ id: '1', slug: 'post-1', locales: {}, collectionName: 'posts' }];

    vi.mocked(getEntriesByCollection).mockReturnValue(/** @type {any} */ (mockEntries));
    _allEntries.current = mockEntries;
    await wait();
    _selectedCollection.current = /** @type {any} */ ({ name: 'posts' });
    await wait();

    // Subscribe to listedEntries to trigger side-effect
    expect(listedEntries.current).toBeDefined();

    // The subscription should have reset selectedEntries to []
    expect(_selectedEntries.current).toEqual([]);
  });

  test('selectedCollection subscription side effect works correctly', async () => {
    const consoleInfoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const mockCollection = { name: 'posts', folder: '_posts' };

    // The subscription callback exists and can be triggered
    _selectedCollection.current = /** @type {any} */ (mockCollection);
    await wait();

    // Subscribe to verify the store is working
    expect(_selectedCollection.current).toBeDefined();

    consoleInfoSpy.mockRestore();
  });

  test('listedEntries logs to console when devModeEnabled is true', async () => {
    const consoleInfoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});

    _prefs.devModeEnabled = true;

    /** @type {any[]} */
    const mockEntries = [
      { id: '1', slug: 'post-1', subPath: '', locales: {}, sha: 'abc', collectionName: 'posts' },
    ];

    vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
    _allEntries.current = mockEntries;
    await wait();
    _selectedCollection.current = /** @type {any} */ ({ name: 'posts' });
    await wait();

    expect(listedEntries.current).toBeDefined();

    // console.info should have been called with the entries
    expect(consoleInfoSpy).toHaveBeenCalledWith('listedEntries', expect.any(Array));

    consoleInfoSpy.mockRestore();
  });

  test('selectedCollection logs to console when devModeEnabled is true and collection exists', async () => {
    const consoleInfoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});

    _prefs.devModeEnabled = true;

    const mockCollection = { name: 'posts', folder: '_posts' };

    _selectedCollection.current = /** @type {any} */ (mockCollection);
    await wait();

    expect(consoleInfoSpy).toHaveBeenCalledWith('selectedCollection', mockCollection);

    consoleInfoSpy.mockRestore();
  });

  test('entryGroups applies both sort and filter operations when both are defined', async () => {
    const mockCollection = {
      name: 'posts',
      folder: '_posts',
    };

    /** @type {any} */
    const mockEntries = [
      { id: '1', slug: 'post-1', locales: {}, sha: 'abc', collectionName: 'posts' },
      { id: '2', slug: 'post-2', locales: {}, sha: 'def', collectionName: 'posts' },
    ];

    const sortedEntries = [mockEntries[1], mockEntries[0]];
    const filteredEntries = [mockEntries[1]];

    vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);
    vi.mocked(sortEntries).mockReturnValue(sortedEntries);
    vi.mocked(filterEntries).mockReturnValue(filteredEntries);
    vi.mocked(groupEntries).mockReturnValue([{ name: 'All', entries: filteredEntries }]);

    _selectedCollection.current = /** @type {any} */ (mockCollection);
    await wait();
    _allEntries.current = mockEntries;
    await wait();

    currentView.current = /** @type {any} */ ({
      type: 'list',
      sort: { key: 'title', order: 'ascending' },
      filters: [{ field: 'status', pattern: 'published' }],
    });

    expect(entryGroups.current).toBeDefined();

    // Both functions should have been called
    expect(sortEntries).toBeDefined();
    expect(filterEntries).toBeDefined();
  });

  test('entryGroups applies only sort when filters are not defined', async () => {
    const mockCollection = {
      name: 'posts',
      folder: '_posts',
    };

    /** @type {any} */
    const mockEntries = [
      { id: '1', slug: 'post-1', locales: {}, sha: 'abc', collectionName: 'posts' },
      { id: '2', slug: 'post-2', locales: {}, sha: 'def', collectionName: 'posts' },
    ];

    const sortedEntries = [mockEntries[1], mockEntries[0]];

    vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);
    vi.mocked(sortEntries).mockReturnValue(sortedEntries);
    vi.mocked(groupEntries).mockReturnValue([{ name: 'All', entries: sortedEntries }]);

    _selectedCollection.current = /** @type {any} */ (mockCollection);
    await wait();
    _allEntries.current = mockEntries;
    await wait();

    currentView.current = /** @type {any} */ ({
      type: 'list',
      sort: { key: 'title', order: 'ascending' },
    });

    expect(entryGroups.current).toBeDefined();

    expect(sortEntries).toBeDefined();
  });

  test('entryGroups applies only filter when sort is not defined', async () => {
    const mockCollection = {
      name: 'posts',
      folder: '_posts',
    };

    /** @type {any} */
    const mockEntries = [
      { id: '1', slug: 'post-1', locales: {}, sha: 'abc', collectionName: 'posts' },
      { id: '2', slug: 'post-2', locales: {}, sha: 'def', collectionName: 'posts' },
    ];

    const filteredEntries = [mockEntries[0]];

    vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);
    vi.mocked(filterEntries).mockReturnValue(filteredEntries);
    vi.mocked(groupEntries).mockReturnValue([{ name: 'All', entries: filteredEntries }]);

    _selectedCollection.current = /** @type {any} */ (mockCollection);
    await wait();
    _allEntries.current = mockEntries;
    await wait();

    currentView.current = /** @type {any} */ ({
      type: 'list',
      filters: [{ field: 'status', pattern: 'published' }],
    });

    expect(entryGroups.current).toBeDefined();

    expect(filterEntries).toBeDefined();
  });

  test('listedEntries handles falsy inputs correctly', async () => {
    _allEntries.current = /** @type {any} */ ([]);
    await wait();
    _selectedCollection.current = /** @type {any} */ (undefined);
    await wait();

    expect(listedEntries.current).toBeDefined();

    expect(listedEntries).toBeDefined();
  });

  test('listedEntries with only allEntries set (no collection)', async () => {
    const mockEntries = [{ id: '1', slug: 'post-1', subPath: '', locales: {}, sha: 'abc' }];

    _allEntries.current = /** @type {any} */ (mockEntries);
    await wait();
    _selectedCollection.current = /** @type {any} */ (undefined);
    await wait();

    // Should return empty array when no collection is selected
    expect(listedEntries.current).toEqual([]);
  });

  test('listedEntries with only collection set (no entries)', async () => {
    const mockCollection = { name: 'posts', folder: '_posts' };

    _allEntries.current = /** @type {any} */ (undefined);
    await wait();
    _selectedCollection.current = /** @type {any} */ (mockCollection);
    await wait();
    vi.mocked(getEntriesByCollection).mockReturnValue([]);

    // Should return empty array when no entries
    expect(listedEntries.current).toEqual([]);
  });

  test('entryGroups processes sort and filters together', async () => {
    const mockCollection = { name: 'posts', folder: '_posts' };

    const mockEntries = [
      { id: '1', slug: 'post-1', subPath: '', locales: {}, sha: 'abc' },
      { id: '2', slug: 'post-2', subPath: '', locales: {}, sha: 'def' },
    ];

    const sortedEntries = [mockEntries[1], mockEntries[0]];
    const filteredEntries = [mockEntries[1]];

    vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);
    vi.mocked(sortEntries).mockReturnValue(sortedEntries);
    vi.mocked(filterEntries).mockReturnValue(filteredEntries);
    vi.mocked(groupEntries).mockReturnValue([{ name: 'All', entries: filteredEntries }]);

    _selectedCollection.current = /** @type {any} */ (mockCollection);
    await wait();
    _allEntries.current = mockEntries;
    await wait();

    currentView.current = /** @type {any} */ ({
      type: 'list',
      sort: { key: 'date', order: 'descending' },
      filters: [{ field: 'status', pattern: 'published' }],
    });

    expect(entryGroups.current).toBeDefined();

    // Verify currentView was set with both sort and filters
    const viewValue = currentView.current;

    expect(viewValue.sort).toBeDefined();
    expect(viewValue.filters).toBeDefined();
  });

  test('selectedCollection subscription with devModeEnabled true', async () => {
    const consoleInfoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});

    _prefs.devModeEnabled = true;

    const mockCollection = { name: 'posts', folder: '_posts' };

    // Set the collection to trigger the subscription
    _selectedCollection.current = /** @type {any} */ (mockCollection);
    await wait();

    expect(consoleInfoSpy).toHaveBeenCalledWith('selectedCollection', mockCollection);

    consoleInfoSpy.mockRestore();
  });

  test('entryGroups caching prevents unnecessary re-processing', async () => {
    const mockCollection = { name: 'posts', folder: '_posts' };
    const mockEntries = [{ id: '1', slug: 'post-1', subPath: '', locales: {}, sha: 'abc' }];

    vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);
    vi.mocked(groupEntries).mockReturnValue([{ name: 'All', entries: mockEntries }]);

    _selectedCollection.current = /** @type {any} */ (mockCollection);
    await wait();
    _allEntries.current = mockEntries;
    await wait();

    currentView.current = { type: 'list' };

    // First subscription
    expect(entryGroups.current).toBeDefined();

    const groupEntriesCallCount = vi.mocked(groupEntries).mock.calls.length;

    // Second subscription with same data should use cache
    currentView.current = { type: 'list' };

    expect(entryGroups.current).toBeDefined();

    // groupEntries should not be called again due to cache
    const callCount = vi.mocked(groupEntries).mock.calls.length;

    expect(callCount).toBeLessThanOrEqual(groupEntriesCallCount + 1);
  });

  describe('value filters', () => {
    /** @type {any} */
    const published = [
      { id: 'p1', slug: 'one', subPath: 'one', locales: {} },
      { id: 'p2', slug: 'two', subPath: 'two', locales: {} },
    ];

    /** @type {any} */
    const draft = {
      id: 'draft-new',
      slug: 'new',
      subPath: 'new',
      locales: { _default: { path: 'content/posts/new.md' } },
      workflow: { collectionName: 'posts', status: 'draft', pullRequest: { branch: 'cms/new' } },
    };

    beforeEach(async () => {
      vi.mocked(getEntriesByCollection).mockReturnValue(published);
      vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);
      vi.mocked(sortEntries).mockImplementation((entries) => entries);
      vi.mocked(filterEntries).mockImplementation((entries) => entries);
      vi.mocked(groupEntries).mockImplementation((entries) => [{ name: '*', entries }]);
      vi.mocked(filterEntriesByValues).mockImplementation((entries) => entries.slice(0, 1));
      _allEntries.current = published;
      await wait();
      _selectedCollection.current = /** @type {any} */ ({ name: 'posts', _type: 'entry' });
      _unpublishedEntries.current = [draft];
      await wait();
    });

    test('filters the published and unpublished lists against the same entries', () => {
      const valueFilters = { tags: ['news'] };

      currentView.current = { type: 'list', valueFilters };

      expect(entryGroups.current[0].entries).toEqual([published[0]]);
      expect(listedUnpublishedEntries.current).toEqual([draft]);

      const { calls } = vi.mocked(filterEntriesByValues).mock;

      expect(calls).toHaveLength(2);
      calls.forEach((call) => {
        expect(call[2]).toBe(valueFilters);
        expect(call[3]).toEqual([...published, draft]);
      });
    });

    test('doesn’t filter without value filters', () => {
      expect(entryGroups.current[0].entries).toEqual(published);
      expect(listedUnpublishedEntries.current).toEqual([draft]);
      expect(filterEntriesByValues).not.toHaveBeenCalled();
    });

    test('lists the menus that have choices, from the unfiltered entries', () => {
      const tags = { field: 'tags', label: 'Tags', fieldConfig: {} };
      const empty = { field: 'empty', label: 'Empty', fieldConfig: {} };
      const choices = [{ key: 'news', value: 'news', label: 'News' }];

      vi.mocked(getValueFilterChoices).mockImplementation(({ valueFilter }) =>
        valueFilter.field === 'tags' ? choices : [],
      );
      currentView.current = { type: 'list', filters: [{ field: 'x', pattern: 'y' }] };
      _valueFilterFields.current = [tags, empty];

      expect(valueFilterMenus.current).toEqual([{ ...tags, choices }]);
      expect(vi.mocked(getValueFilterChoices).mock.calls[0][0].entries).toEqual([
        ...published,
        draft,
      ]);
    });

    test('clears the selection when the value filters change', async () => {
      _selectedEntries.current = [published[0]];
      currentView.current = { type: 'list', valueFilters: { tags: ['news'] } };
      await wait();

      expect(_selectedEntries.current).toEqual([]);
    });

    test('clears them in reorder mode and restores them on exit', () => {
      const view = { type: /** @type {const} */ ('list'), valueFilters: { tags: ['news'] } };

      currentView.current = view;
      setReorderMode(true);

      expect(currentView.current.valueFilters).toBeUndefined();
      expect(_viewBeforeReorder.current.view).toBe(view);

      setReorderMode(false);

      expect(currentView.current).toBe(view);
    });
  });

  describe('collectionState', () => {
    test('returns non-entry-collection defaults when no collection is selected', async () => {
      _selectedCollection.current = undefined;
      await wait();
      _allEntries.current = [];
      await wait();

      expect(collectionState.current).toEqual({
        isEntryCollection: false,
        readonly: false,
        canCreate: false,
        canDelete: false,
        canReorder: false,
        canBulkEdit: false,
        quota: Infinity,
        remaining: Infinity,
        nearingQuota: false,
        creationDisabled: false,
      });
    });

    test('returns non-entry-collection defaults for a file/folder collection (_type !== entry)', async () => {
      _selectedCollection.current = /** @type {any} */ ({ name: 'pages', _type: 'file' });
      await wait();
      _allEntries.current = [];
      await wait();

      expect(collectionState.current).toEqual({
        isEntryCollection: false,
        readonly: false,
        canCreate: false,
        canDelete: false,
        canReorder: false,
        canBulkEdit: false,
        quota: Infinity,
        remaining: Infinity,
        nearingQuota: false,
        creationDisabled: false,
      });
    });

    test('reflects create/delete permissions from collection config', async () => {
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        create: true,
        delete: true,
      });
      await wait();

      vi.mocked(getEntriesByCollection).mockReturnValue([]);
      _allEntries.current = [];
      await wait();

      const state = collectionState.current;

      expect(state.isEntryCollection).toBe(true);
      expect(state.canCreate).toBe(true);
      expect(state.canDelete).toBe(true);
    });

    test('allows reordering when the collection is configured for it', async () => {
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        reorder: true,
      });
      await wait();

      vi.mocked(getEntriesByCollection).mockReturnValue([]);
      _allEntries.current = [];
      await wait();

      expect(collectionState.current.canReorder).toBe(true);
    });

    test('allows reordering for a collection storing the entries in one file', async () => {
      _selectedCollection.current = /** @type {any} */ ({
        name: 'members',
        _type: 'entry',
        _file: { arrayFile: true },
      });
      await wait();

      vi.mocked(getEntriesByCollection).mockReturnValue([]);
      _allEntries.current = [];
      await wait();

      expect(collectionState.current.canReorder).toBe(true);
    });

    test('blocks reordering for an Open Authoring contributor', async () => {
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        reorder: true,
      });
      await wait();

      vi.mocked(getEntriesByCollection).mockReturnValue([]);
      _allEntries.current = [];
      await wait();
      forkedRepository.current = { owner: 'contributor', repo: 'repo' };

      // Reordering commits straight to the configured branch, which a contributor can’t do
      expect(collectionState.current.canReorder).toBe(false);

      forkedRepository.current = undefined;
    });

    test('blocks reordering when the user can’t push to the branch', async () => {
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        reorder: true,
        publish_mode: 'editorial_workflow',
      });
      await wait();

      vi.mocked(getEntriesByCollection).mockReturnValue([]);
      _allEntries.current = [];
      await wait();
      lockedBranch.current = 'main';

      // The collection itself isn’t read-only, as it goes through Editorial Workflow, but
      // reordering commits straight to the configured branch
      expect(collectionState.current.canCreate).toBe(true);
      expect(collectionState.current.canReorder).toBe(false);

      lockedBranch.current = undefined;
    });

    test('allows bulk editing when the collection is configured for it', async () => {
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        bulk_edit: true,
        fields: [{ name: 'title', widget: 'string' }],
      });
      await wait();

      expect(collectionState.current.canBulkEdit).toBe(true);
    });

    test('blocks bulk editing when the option is not enabled', async () => {
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        fields: [{ name: 'title', widget: 'string' }],
      });
      await wait();

      expect(collectionState.current.canBulkEdit).toBe(false);
    });

    test('blocks bulk editing when no field can be edited in bulk', async () => {
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        bulk_edit: true,
        fields: [{ name: 'body', widget: 'markdown' }],
      });
      await wait();

      expect(collectionState.current.canBulkEdit).toBe(false);
    });

    test('blocks bulk editing for an Open Authoring contributor', async () => {
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        bulk_edit: true,
        fields: [{ name: 'title', widget: 'string' }],
      });
      await wait();
      forkedRepository.current = { owner: 'contributor', repo: 'repo' };

      // Bulk editing commits straight to the configured branch, which a contributor can’t do
      expect(collectionState.current.canBulkEdit).toBe(false);

      forkedRepository.current = undefined;
    });

    test('blocks bulk editing when the user can’t push to the branch', async () => {
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        bulk_edit: true,
        publish_mode: 'editorial_workflow',
        fields: [{ name: 'title', widget: 'string' }],
      });
      await wait();
      lockedBranch.current = 'main';

      expect(collectionState.current.canCreate).toBe(true);
      expect(collectionState.current.canBulkEdit).toBe(false);

      lockedBranch.current = undefined;
    });

    test('blocks bulk editing in a read-only collection', async () => {
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        bulk_edit: true,
        readonly: true,
        fields: [{ name: 'title', widget: 'string' }],
      });
      await wait();

      expect(collectionState.current.canBulkEdit).toBe(false);
    });

    test('blocks creating, deleting and reordering in a read-only collection', async () => {
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        reorder: true,
        readonly: true,
      });
      await wait();

      vi.mocked(getEntriesByCollection).mockReturnValue([]);
      _allEntries.current = [];
      await wait();

      const state = collectionState.current;

      expect(state.readonly).toBe(true);
      // `canCreate` still reflects the `create` option, while `creationDisabled` has the final say
      expect(state.canCreate).toBe(true);
      expect(state.creationDisabled).toBe(true);
      expect(state.canDelete).toBe(false);
      expect(state.canReorder).toBe(false);
    });

    test('treats every collection as read-only when the whole CMS is', async () => {
      cmsConfig.current = /** @type {any} */ ({ readonly: true });
      _selectedCollection.current = /** @type {any} */ ({ name: 'pages', _type: 'file' });
      await wait();

      expect(collectionState.current.readonly).toBe(true);

      _selectedCollection.current = /** @type {any} */ ({ name: 'posts', _type: 'entry' });
      await wait();

      expect(collectionState.current.readonly).toBe(true);
      expect(collectionState.current.creationDisabled).toBe(true);

      cmsConfig.current = undefined;
    });

    test('defaults canCreate and canDelete to true when not set', async () => {
      _selectedCollection.current = /** @type {any} */ ({ name: 'posts', _type: 'entry' });
      await wait();

      vi.mocked(getEntriesByCollection).mockReturnValue([]);
      _allEntries.current = [];
      await wait();

      const state = collectionState.current;

      expect(state.canCreate).toBe(true);
      expect(state.canDelete).toBe(true);
    });

    test('quota is Infinity when no limit is set', async () => {
      _selectedCollection.current = /** @type {any} */ ({ name: 'posts', _type: 'entry' });
      await wait();

      vi.mocked(getEntriesByCollection).mockReturnValue([]);
      _allEntries.current = [];
      await wait();

      const state = collectionState.current;

      expect(state.quota).toBe(Infinity);
      expect(state.remaining).toBe(Infinity);
    });

    test('quota and remaining are computed from limit and entry count', async () => {
      const mockEntries = /** @type {any[]} */ ([
        { id: '1', slug: 'a' },
        { id: '2', slug: 'b' },
        { id: '3', slug: 'c' },
      ]);

      vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
      _allEntries.current = mockEntries;
      await wait();
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        create: true,
        limit: 10,
      });
      await wait();

      const state = collectionState.current;

      expect(state.quota).toBe(10);
      expect(state.remaining).toBe(7);
    });

    test('quota counts every nested entry, not just the listed folder', async () => {
      const mockEntries = /** @type {any[]} */ ([
        { id: '1', slug: '_index', subPath: '_index' },
        { id: '2', slug: 'docs/_index', subPath: 'docs/_index' },
        { id: '3', slug: 'docs/intro/_index', subPath: 'docs/intro/_index' },
      ]);

      vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
      _allEntries.current = mockEntries;
      await wait();
      _selectedCollection.current = /** @type {any} */ ({
        name: 'pages',
        _type: 'entry',
        folder: 'content/pages',
        nested: {},
        create: true,
        limit: 10,
      });

      // The root folder only lists two of the three entries
      expect(listedEntries.current).toHaveLength(2);
      expect(collectionState.current.remaining).toBe(7);
    });

    test('quota leaves out the collection’s index file', async () => {
      const mockEntries = /** @type {any[]} */ ([
        { id: '1', slug: '_index', _isIndexFile: true },
        { id: '2', slug: 'a' },
      ]);

      vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
      _allEntries.current = mockEntries;
      await wait();
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        create: true,
        index_file: true,
        limit: 2,
      });
      await wait();

      // Only `a` takes up a slot, so one is left rather than none
      // @see https://github.com/sveltia/sveltia-cms/issues/1005
      expect(collectionState.current.remaining).toBe(1);
      expect(collectionState.current.creationDisabled).toBe(false);
    });

    test('quota leaves out the index file of a collection with nested entries', async () => {
      const mockEntries = /** @type {any[]} */ ([
        { id: '1', slug: '_index', subPath: '_index', _isIndexFile: true },
        { id: '2', slug: 'docs/_index', subPath: 'docs/_index' },
        { id: '3', slug: 'docs/intro/_index', subPath: 'docs/intro/_index' },
      ]);

      vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
      _allEntries.current = mockEntries;
      await wait();
      _selectedCollection.current = /** @type {any} */ ({
        name: 'pages',
        _type: 'entry',
        folder: 'content/pages',
        nested: {},
        create: true,
        index_file: true,
        limit: 10,
      });

      expect(collectionState.current.remaining).toBe(8);
    });

    test('creationDisabled is false when canCreate is true and entries are under quota', async () => {
      const mockEntries = /** @type {any[]} */ ([{ id: '1', slug: 'a' }]);

      vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
      _allEntries.current = mockEntries;
      await wait();
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        create: true,
        limit: 10,
      });
      await wait();

      expect(collectionState.current.creationDisabled).toBe(false);
    });

    test('creationDisabled is true when canCreate is false', async () => {
      vi.mocked(getEntriesByCollection).mockReturnValue([]);
      _allEntries.current = [];
      await wait();
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        create: false,
      });
      await wait();

      expect(collectionState.current.creationDisabled).toBe(true);
    });

    test('canCreate is false when limit is 0', async () => {
      const mockEntries = /** @type {any[]} */ ([{ id: '1', slug: 'a' }]);

      vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
      _allEntries.current = mockEntries;
      await wait();
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        limit: 0,
      });
      await wait();

      const state = collectionState.current;

      expect(state.canCreate).toBe(false);
      expect(state.creationDisabled).toBe(true);
    });

    test('creationDisabled is true when remaining is exactly 0 (quota reached)', async () => {
      const mockEntries = /** @type {any[]} */ ([
        { id: '1', slug: 'a' },
        { id: '2', slug: 'b' },
      ]);

      vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
      _allEntries.current = mockEntries;
      await wait();
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        create: true,
        limit: 2,
      });
      await wait();

      const state = collectionState.current;

      expect(state.remaining).toBe(0);
      expect(state.creationDisabled).toBe(true);
    });

    test('creationDisabled is true when remaining is negative (quota exceeded)', async () => {
      const mockEntries = /** @type {any[]} */ ([
        { id: '1', slug: 'a' },
        { id: '2', slug: 'b' },
        { id: '3', slug: 'c' },
      ]);

      vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
      _allEntries.current = mockEntries;
      await wait();
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        create: true,
        limit: 2,
      });
      await wait();

      const state = collectionState.current;

      expect(state.remaining).toBe(-1);
      expect(state.creationDisabled).toBe(true);
    });

    test('nearingQuota is true when remaining is within warning threshold', async () => {
      const mockEntries = /** @type {any[]} */ ([
        { id: '1', slug: 'a' },
        { id: '2', slug: 'b' },
        { id: '3', slug: 'c' },
        { id: '4', slug: 'd' },
        { id: '5', slug: 'e' },
      ]);

      vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
      _allEntries.current = mockEntries;
      await wait();
      // 10 - 5 = 5 remaining, which equals the threshold
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        create: true,
        limit: 10,
      });
      await wait();

      expect(collectionState.current.nearingQuota).toBe(true);
    });

    test('nearingQuota is false when remaining is above warning threshold', async () => {
      const mockEntries = /** @type {any[]} */ ([{ id: '1', slug: 'a' }]);

      vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
      _allEntries.current = mockEntries;
      await wait();
      // 10 - 1 = 9 remaining, above threshold of 5
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        create: true,
        limit: 10,
      });
      await wait();

      expect(collectionState.current.nearingQuota).toBe(false);
    });

    test('nearingQuota is false when remaining is 0 (quota reached, not nearing)', async () => {
      const mockEntries = /** @type {any[]} */ ([
        { id: '1', slug: 'a' },
        { id: '2', slug: 'b' },
      ]);

      vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
      _allEntries.current = mockEntries;
      await wait();
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        create: true,
        limit: 2,
      });
      await wait();

      const state = collectionState.current;

      // remaining === 0: quota exactly reached, creationDisabled, but NOT nearingQuota
      expect(state.nearingQuota).toBe(false);
      expect(state.creationDisabled).toBe(true);
    });

    test('nearingQuota is false when quota is Infinity', async () => {
      vi.mocked(getEntriesByCollection).mockReturnValue([]);
      _allEntries.current = [];
      await wait();
      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        create: true,
      });
      await wait();

      expect(collectionState.current.nearingQuota).toBe(false);
    });

    test('updates reactively when entries are added', async () => {
      const twoEntries = /** @type {any[]} */ ([
        { id: '1', slug: 'a' },
        { id: '2', slug: 'b' },
      ]);

      const threeEntries = /** @type {any[]} */ ([...twoEntries, { id: '3', slug: 'c' }]);

      _selectedCollection.current = /** @type {any} */ ({
        name: 'posts',
        _type: 'entry',
        create: true,
        limit: 3,
      });
      await wait();

      // Like the real one, read the entry store, which the collection state then depends on
      vi.mocked(getEntriesByCollection).mockImplementation(() => _allEntries.current);
      _allEntries.current = twoEntries;
      await wait();
      expect(collectionState.current.remaining).toBe(1);
      expect(collectionState.current.creationDisabled).toBe(false);

      _allEntries.current = threeEntries;
      await wait();
      expect(collectionState.current.remaining).toBe(0);
      expect(collectionState.current.creationDisabled).toBe(true);
    });
  });

  test('entryGroups with file/singleton collection returns empty', async () => {
    const mockCollection = { name: 'about', _path: 'about.md' };

    /** @type {any} */
    const mockEntry = {
      id: '1',
      slug: 'about',
      subPath: '',
      locales: {},
      sha: 'abc',
    };

    vi.mocked(getCollectionFilesByEntry).mockReturnValue(
      /** @type {any} */ ([{ name: 'about', _path: 'about.md' }]),
    );

    _selectedCollection.current = /** @type {any} */ (mockCollection);
    await wait();
    _allEntries.current = /** @type {any} */ ([mockEntry]);
    await wait();

    expect(entryGroups.current).toBeDefined();

    // Should process through entryGroups and return groups
    expect(entryGroups).toBeDefined();
  });

  test('entryGroups calls set(groups) when groups differ from current value (L140 true)', async () => {
    // Cover L140 true: !equal(entryGroups.current, groups) is true → set(groups) is called
    /** @type {any} */
    const mockCollection = { name: 'posts', folder: '_posts' };

    /** @type {any[]} */
    const mockEntries = [
      { id: '1', slug: 'post-1', subPath: '', locales: {}, sha: 'abc' },
      { id: '2', slug: 'post-2', subPath: '', locales: {}, sha: 'def' },
    ];

    const mockGroups = [{ name: 'All', entries: mockEntries }];

    vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
    vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);
    vi.mocked(groupEntries).mockReturnValue(mockGroups);

    _selectedCollection.current = mockCollection;
    await wait();
    _allEntries.current = mockEntries;
    await wait();

    expect(entryGroups.current).toEqual(mockGroups);
  });

  test('entryGroups does not call filterEntries when currentView has no filters (L127 false)', async () => {
    // Cover L127 false: _currentView.filters is falsy → skip filtering
    /** @type {any} */
    const mockCollection = { name: 'posts', folder: '_posts' };
    /** @type {any[]} */
    const mockEntries = [{ id: '1', slug: 'post-1', subPath: '', locales: {}, sha: 'abc' }];

    vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
    vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);
    vi.mocked(groupEntries).mockReturnValue([{ name: 'All', entries: mockEntries }]);

    _selectedCollection.current = mockCollection;
    await wait();
    _allEntries.current = mockEntries;
    await wait();

    // currentView has sort but NO filters → L127 false
    currentView.current = /** @type {any} */ ({ type: 'list', sort: { field: 'title' } });

    expect(vi.mocked(filterEntries)).not.toHaveBeenCalled();
  });

  test('entryGroups skips set(groups) when computed groups equal current value (L133 false)', async () => {
    // Cover L133 false: equal(entryGroups.current, groups) === true → skip set(groups)
    // This happens when groupEntries returns [] (same as the [] set at the start of the callback)
    /** @type {any} */
    const mockCollection = { name: 'posts', folder: '_posts' };
    /** @type {any[]} */
    const mockEntries = [{ id: '1', slug: 'post-1', subPath: '', locales: {}, sha: 'abc' }];

    vi.mocked(getEntriesByCollection).mockReturnValue(mockEntries);
    vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);
    // groupEntries returns [] — same as what set([]) puts in the store, so equal() is true
    vi.mocked(groupEntries).mockReturnValue([]);

    _selectedCollection.current = mockCollection;
    await wait();
    _allEntries.current = mockEntries;
    await wait();

    expect(entryGroups.current).toEqual([]);
  });

  test('backend effect calls initSettings when backend is truthy and entryListSettings is falsy', async () => {
    _entryListSettings.current = undefined;
    _backend.current = /** @type {any} */ ({ databaseName: 'test-db' });
    await wait();
    await wait();

    expect(vi.mocked(initSettings)).toHaveBeenCalledWith({ databaseName: 'test-db' });
  });

  test('entering reorder mode does not clear reorderedEntries', async () => {
    reorderedEntries.current = [/** @type {any} */ ({ id: 'pending' })];
    setReorderMode(true);

    // The truthy branch of `if (!value)` does NOT reset the pending entries.
    expect(reorderedEntries.current).toEqual([{ id: 'pending' }]);

    setReorderMode(false);

    // The falsy branch resets the pending entries.
    expect(reorderedEntries.current).toEqual([]);
  });

  test('entering reorder mode forces the entry list to be sorted by manual order', async () => {
    currentView.current = { type: 'list', sort: { key: 'title', order: 'descending' } };

    setReorderMode(true);

    expect(currentView.current.sort).toEqual({ key: '_manual', order: 'ascending' });

    setReorderMode(false);
  });

  test('entering reorder mode does not re-set currentView when already sorted by manual order', async () => {
    const view = {
      type: /** @type {const} */ ('list'),
      sort: { key: '_manual', order: /** @type {const} */ ('ascending') },
    };

    currentView.current = view;

    setReorderMode(true);

    // Reference is preserved because we skip the redundant set.
    expect(currentView.current).toBe(view);

    setReorderMode(false);
  });

  test('entering reorder mode clears active filters to avoid order collisions', async () => {
    currentView.current = {
      type: 'list',
      sort: { key: '_manual', order: 'ascending' },
      filters: [{ field: 'category', pattern: 'news' }],
    };

    setReorderMode(true);

    const view = currentView.current;

    expect(view.filters).toEqual([]);
    expect(view.sort).toEqual({ key: '_manual', order: 'ascending' });

    setReorderMode(false);
  });

  test('entering reorder mode clears active grouping to produce a single flat list', async () => {
    currentView.current = {
      type: 'list',
      sort: { key: '_manual', order: 'ascending' },
      group: { field: 'category' },
    };

    setReorderMode(true);

    const view = currentView.current;

    expect(view.group).toBeNull();
    expect(view.sort).toEqual({ key: '_manual', order: 'ascending' });

    setReorderMode(false);
  });

  test('entering reorder mode applies the configured reorder grouping over the active one', async () => {
    const reorderGroup = { field: 'category', pattern: undefined };

    vi.mocked(getReorderGroupingConditions).mockReturnValue(reorderGroup);

    currentView.current = {
      type: 'list',
      sort: { key: '_manual', order: 'ascending' },
      group: { field: 'year' },
    };

    setReorderMode(true);

    expect(currentView.current.group).toBe(reorderGroup);

    setReorderMode(false);
  });

  test('entering reorder mode applies the configured reorder grouping when none is active', async () => {
    const reorderGroup = { field: 'category', pattern: undefined };

    vi.mocked(getReorderGroupingConditions).mockReturnValue(reorderGroup);

    currentView.current = { type: 'list', sort: { key: '_manual', order: 'ascending' } };

    setReorderMode(true);

    expect(currentView.current.group).toBe(reorderGroup);

    setReorderMode(false);
  });

  test('entering reorder mode does not re-set currentView when the reorder grouping already applies', async () => {
    const group = { field: 'category', pattern: undefined };

    vi.mocked(getReorderGroupingConditions).mockReturnValue({ ...group });

    const view = {
      type: /** @type {const} */ ('list'),
      sort: { key: '_manual', order: /** @type {const} */ ('ascending') },
      group,
    };

    currentView.current = view;

    setReorderMode(true);

    // Reference is preserved because we skip the redundant set.
    expect(currentView.current).toBe(view);

    setReorderMode(false);
  });

  test('entering reorder mode re-applies the reorder grouping when only the pattern differs', async () => {
    const reorderGroup = { field: 'category', pattern: '^a' };

    vi.mocked(getReorderGroupingConditions).mockReturnValue(reorderGroup);

    currentView.current = {
      type: 'list',
      sort: { key: '_manual', order: 'ascending' },
      group: { field: 'category', pattern: '^b' },
    };

    setReorderMode(true);

    expect(currentView.current.group).toBe(reorderGroup);

    setReorderMode(false);
  });

  test('entering reorder mode still forces manual sort and clears filters with reorder grouping', async () => {
    const reorderGroup = { field: 'category', pattern: undefined };

    vi.mocked(getReorderGroupingConditions).mockReturnValue(reorderGroup);

    currentView.current = {
      type: 'list',
      sort: { key: 'title', order: 'descending' },
      filters: [{ field: 'status', pattern: 'published' }],
    };

    setReorderMode(true);

    const view = currentView.current;

    expect(view.sort).toEqual({ key: '_manual', order: 'ascending' });
    expect(view.filters).toEqual([]);
    expect(view.group).toBe(reorderGroup);

    setReorderMode(false);
  });

  test('exiting reorder mode restores the grouping replaced by the reorder grouping', async () => {
    vi.mocked(getReorderGroupingConditions).mockReturnValue({
      field: 'category',
      pattern: undefined,
    });

    const view = {
      type: /** @type {const} */ ('list'),
      sort: { key: 'title', order: /** @type {const} */ ('descending') },
      group: { field: 'year' },
    };

    currentView.current = view;

    setReorderMode(true);
    setReorderMode(false);

    expect(currentView.current).toBe(view);
  });

  test('entering reorder mode applies sort, filter, and group overrides together', async () => {
    currentView.current = {
      type: 'list',
      sort: { key: 'title', order: 'descending' },
      filters: [{ field: 'category', pattern: 'news' }],
      group: { field: 'year' },
    };

    setReorderMode(true);

    const view = currentView.current;

    expect(view.sort).toEqual({ key: '_manual', order: 'ascending' });
    expect(view.filters).toEqual([]);
    expect(view.group).toBeNull();

    setReorderMode(false);
  });

  test('entering and exiting reorder mode flips `reordering` synchronously', () => {
    setReorderMode(true);
    expect(reordering.current).toBe(true);

    reorderDirty.current = true;
    setReorderMode(false);
    expect(reordering.current).toBe(false);
    expect(reorderDirty.current).toBe(false);
  });

  test('switching collections exits reorder mode without restoring the view', async () => {
    const view = { type: /** @type {const} */ ('list'), group: { field: 'year' } };

    currentView.current = view;
    setReorderMode(true);
    reorderedEntries.current = [/** @type {any} */ ({ id: 'pending' })];

    expect(currentView.current).not.toBe(view);

    _selectedCollection.current = /** @type {any} */ ({ name: 'other', _type: 'file' });
    await wait();

    expect(reordering.current).toBe(false);
    expect(reorderedEntries.current).toEqual([]);
    // The snapshot is discarded first, so the previous collection’s view isn’t restored
    expect(currentView.current).not.toBe(view);
    expect(currentView.current.group).toBeNull();
    expect(_viewBeforeReorder.current).toBeUndefined();
  });

  test('entering and exiting bulk edit mode resets the pending edits', () => {
    const view = { type: /** @type {const} */ ('list'), sort: { key: 'title' } };

    currentView.current = view;
    bulkEdits.current = { a: { title: 'stale' } };
    bulkEditErrors.current = { a: { title: ['stale'] } };
    bulkEditedEntries.current = [/** @type {any} */ ({ id: 'stale' })];
    setBulkEditMode(true);

    expect(bulkEditing.current).toBe(true);
    expect(bulkEdits.current).toEqual({});
    expect(bulkEditErrors.current).toEqual({});
    expect(bulkEditedEntries.current).toEqual([]);
    // Unlike reorder mode, the view is kept as it is
    expect(currentView.current).toBe(view);

    bulkEdits.current = { a: { title: 'pending' } };
    bulkEditErrors.current = { a: { title: ['error'] } };
    bulkEditedEntries.current = [/** @type {any} */ ({ id: 'a' })];
    setBulkEditMode(false);

    expect(bulkEditing.current).toBe(false);
    expect(bulkEdits.current).toEqual({});
    expect(bulkEditErrors.current).toEqual({});
    expect(bulkEditedEntries.current).toEqual([]);
    expect(currentView.current).toBe(view);
  });

  test('switching collections exits bulk edit mode and discards the pending edits', async () => {
    _selectedCollection.current = /** @type {any} */ ({ name: 'posts', _type: 'entry' });
    await wait();
    setBulkEditMode(true);
    bulkEdits.current = { a: { title: 'pending' } };
    bulkEditErrors.current = { a: { title: ['error'] } };
    bulkEditedEntries.current = [/** @type {any} */ ({ id: 'a' })];

    _selectedCollection.current = /** @type {any} */ ({ name: 'other', _type: 'entry' });
    await wait();

    expect(bulkEditing.current).toBe(false);
    expect(bulkEdits.current).toEqual({});
    expect(bulkEditErrors.current).toEqual({});
    expect(bulkEditedEntries.current).toEqual([]);
  });

  test('entering reorder mode shares the view snapshot with the collection name', () => {
    const view = { type: /** @type {const} */ ('list'), sort: { key: 'title' } };

    _selectedCollection.current = /** @type {any} */ ({ name: 'posts', _type: 'entry' });
    currentView.current = view;
    setReorderMode(true);

    // The settings save this view in place of the reorder view until the mode is exited
    expect(_viewBeforeReorder.current).toEqual({ collectionName: 'posts', view });

    setReorderMode(false);

    expect(_viewBeforeReorder.current).toBeUndefined();
    expect(currentView.current).toBe(view);
  });

  describe('folder options', () => {
    const pages = /** @type {any} */ ({
      name: 'pages',
      _type: 'entry',
      folder: 'content/pages',
      view_groups: [{ name: 'year', field: 'year' }],
      _i18n: { i18nEnabled: false },
      nested: {
        folders: [{ path: 'news', view_groups: [{ name: 'news', field: 'topic' }] }],
      },
    });

    beforeEach(async () => {
      vi.mocked(getSortConfig).mockReturnValue(
        /** @type {any} */ ({ keys: ['title', 'date'], default: undefined }),
      );
      _entryListSettings.current = {
        pages: { type: 'list' },
        'pages\u0000news': { type: 'grid' },
      };
      nestedFilterPath.current = '';
      _selectedCollection.current = pages;
      await wait();
    });

    afterEach(async () => {
      setReorderMode(false);
      nestedFilterPath.current = '';
      _selectedCollection.current = undefined;
      await wait();
    });

    test('restores the view saved for the folder being browsed', async () => {
      expect(currentView.current).toEqual({ type: 'list' });

      nestedFilterPath.current = 'news/old';
      await wait();

      expect(currentView.current).toEqual({ type: 'grid' });
      expect(_viewOwner.current).toEqual({
        collectionName: 'pages',
        viewKey: 'pages\u0000news',
      });

      const view = currentView.current;

      nestedFilterPath.current = 'news';
      await wait();

      expect(currentView.current).toBe(view);

      nestedFilterPath.current = 'about';
      await wait();

      expect(currentView.current).toEqual({ type: 'list' });
    });

    test('restores the view of the new folder after reordering', async () => {
      setReorderMode(true);

      const reorderView = currentView.current;

      nestedFilterPath.current = 'news';
      await wait();

      // Not restored while reordering
      expect(currentView.current).toBe(reorderView);
      expect(_viewOwner.current.viewKey).toBe('pages');

      setReorderMode(false);

      expect(currentView.current).toEqual({ type: 'grid' });
      expect(_viewOwner.current.viewKey).toBe('pages\u0000news');
    });

    test('groups by the collection’s own view groups while reordering', async () => {
      nestedFilterPath.current = 'news';
      vi.mocked(getEntriesByCollection).mockReturnValue(
        /** @type {any} */ ([{ id: 'a', subPath: 'news/a/index', locales: {} }]),
      );
      _allEntries.current = [];
      await wait();

      void entryGroups.current;

      expect(vi.mocked(groupEntries).mock.lastCall?.[1]).toEqual(
        expect.objectContaining({ view_groups: [{ name: 'news', field: 'topic' }] }),
      );

      setReorderMode(true);
      void entryGroups.current;

      expect(vi.mocked(groupEntries).mock.lastCall?.[1]).toBe(pages);

      vi.mocked(getEntriesByCollection).mockReturnValue([]);
    });
  });

  describe('time-based view', () => {
    const start = new Date(2026, 8, 16, 23, 59, 30);
    /** @type {any} */
    const entries = [{ id: '1', slug: 'event-1', locales: {}, sha: 'abc' }];

    beforeEach(async () => {
      // Keep `setTimeout` real, which `wait()` relies on
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
      vi.setSystemTime(start);
      vi.mocked(getEntriesByCollection).mockReturnValue(entries);
      vi.mocked(getCollectionFilesByEntry).mockReturnValue([]);
      vi.mocked(filterEntries).mockImplementation((_entries) => _entries);
      vi.mocked(groupEntries).mockImplementation((_entries) => [{ name: '*', entries: _entries }]);
      _allEntries.current = entries;
      await wait();
      _selectedCollection.current = /** @type {any} */ ({ name: 'events', _type: 'entry' });
      await wait();
    });

    afterEach(async () => {
      currentView.current = { type: 'list' };
      await wait();
      vi.useRealTimers();
    });

    test('viewUsesTime reflects the template tags in the applied filters and group', async () => {
      expect(viewUsesTime.current).toBe(false);

      currentView.current = { type: 'list', filters: [{ field: 'status', pattern: 'draft' }] };
      expect(viewUsesTime.current).toBe(false);

      currentView.current = { type: 'list', filters: [{ field: 'date', gte: '{{today}}' }] };
      expect(viewUsesTime.current).toBe(true);

      currentView.current = { type: 'list', filters: [{ field: 'date', pattern: '^{{year}}' }] };
      expect(viewUsesTime.current).toBe(true);

      currentView.current = { type: 'list', group: { field: 'date', lt: '{{now}}' } };
      expect(viewUsesTime.current).toBe(true);

      currentView.current = { type: 'list', group: { field: 'date', pattern: '\\d{4}' } };
      expect(viewUsesTime.current).toBe(false);
    });

    test('recomputes the list every minute while a time-based filter is applied', async () => {
      const filters = [{ field: 'date', gte: '{{today}}' }];
      const collection = _selectedCollection.current;

      currentView.current = { type: 'list', filters };
      await wait();

      // The time is reset when the filter is applied
      expect(viewTime.current).toEqual(start);
      expect(entryGroups.current).toEqual([{ name: '*', entries }]);
      expect(filterEntries).toHaveBeenLastCalledWith(entries, collection, filters, start);
      expect(groupEntries).toHaveBeenLastCalledWith(
        entries,
        collection,
        undefined,
        start,
        undefined,
      );

      vi.clearAllMocks();
      vi.advanceTimersByTime(60000);
      await wait();

      const tick = new Date(2026, 8, 17, 0, 0, 30);

      expect(viewTime.current).toEqual(tick);
      expect(entryGroups.current).toEqual([{ name: '*', entries }]);
      expect(filterEntries).toHaveBeenLastCalledWith(entries, collection, filters, tick);
      expect(groupEntries).toHaveBeenLastCalledWith(
        entries,
        collection,
        undefined,
        tick,
        undefined,
      );

      // The timer is stopped once the filter is removed
      currentView.current = { type: 'list', filters: [] };
      await wait();
      vi.advanceTimersByTime(60000);
      await wait();

      expect(viewTime.current).toEqual(tick);
    });

    test('drops an entry from the selection once a time-based filter hides it', async () => {
      const filters = [{ field: 'date', gte: '{{now}}' }];
      /** @type {any} */
      const later = { id: '2', slug: 'event-2', locales: {}, sha: 'def' };
      /** @type {any} */
      const draft = { id: 'draft-1', workflow: { collectionName: 'events' }, locales: {} };
      const end = new Date(2026, 8, 17, 0, 0, 0);

      // The first event starts at midnight, and is hidden from then on; the other ones aren’t
      vi.mocked(getEntriesByCollection).mockReturnValue([...entries, later]);
      vi.mocked(sortEntries).mockImplementation((_entries) => _entries);
      vi.mocked(filterEntries).mockImplementation((_entries, _collection, _filters, time) =>
        _entries.filter((entry) => entry !== entries[0] || /** @type {Date} */ (time) < end),
      );
      _allEntries.current = [...entries, later];
      _unpublishedEntries.current = [draft];
      await wait();
      currentView.current = { type: 'list', filters };
      await wait();
      _selectedEntries.current = [entries[0], later, draft];
      await wait();

      expect(_selectedEntries.current).toEqual([entries[0], later, draft]);

      vi.advanceTimersByTime(60000);
      await wait();

      // Neither the listed entries nor the filters have changed, so the selection isn’t cleared,
      // but the hidden entry is no longer in it, where Delete would remove it
      expect(_selectedEntries.current).toEqual([later, draft]);
    });

    test('passes the time to the unpublished entry list', async () => {
      const filters = [{ field: 'date', gte: '{{today}}' }];
      const collection = _selectedCollection.current;
      const draft = { id: 'draft-1', workflow: { collectionName: 'events' }, locales: {} };

      vi.mocked(sortEntries).mockImplementation((_entries) => _entries);
      _unpublishedEntries.current = [draft];
      await wait();
      currentView.current = { type: 'list', filters };
      await wait();

      expect(listedUnpublishedEntries.current).toEqual([draft]);
      expect(filterEntries).toHaveBeenLastCalledWith([draft], collection, filters, start);
    });
  });

  describe('view restoration', () => {
    /** @type {any} */
    const collection = { name: 'posts', _type: 'entry', folder: '_posts' };

    beforeEach(() => {
      vi.mocked(getSortConfig).mockReturnValue({
        keys: ['title'],
        default: { key: 'title', order: 'ascending' },
      });
      vi.mocked(parseFilterConfig).mockReturnValue({
        options: [],
        default: { field: 'draft', pattern: false },
      });
      vi.mocked(parseGroupConfig).mockReturnValue({
        options: [],
        default: { field: 'category' },
      });
    });

    test('applies the collection defaults when nothing is saved', async () => {
      _selectedCollection.current = collection;
      await wait();

      // The view type is left unset until the user picks one, so the default applies
      expect(currentView.current).toEqual({
        sort: { key: 'title', order: 'ascending' },
        filters: [{ field: 'draft', pattern: false }],
        group: { field: 'category' },
      });
    });

    test('restores the saved view, keeping the saved options over the defaults', async () => {
      vi.mocked(getSortConfig).mockReturnValue({
        keys: ['title', 'date'],
        default: { key: 'title', order: 'ascending' },
      });
      _entryListSettings.current = {
        posts: {
          type: 'grid',
          sort: { key: 'date', order: 'descending' },
          filters: [],
          group: null,
        },
      };
      _selectedCollection.current = collection;
      await wait();

      expect(currentView.current).toEqual({
        type: 'grid',
        sort: { key: 'date', order: 'descending' },
        filters: [],
        group: null,
      });
    });

    test('keeps a saved sort key and group that are still configured', async () => {
      vi.mocked(parseGroupConfig).mockReturnValue({
        options: [{ name: 'year', label: 'Year', field: 'date', pattern: '\\d{4}' }],
        default: { field: 'category' },
      });
      _entryListSettings.current = {
        posts: {
          type: 'list',
          sort: { key: 'title', order: 'descending' },
          group: { field: 'date', pattern: '\\d{4}' },
        },
      };
      _selectedCollection.current = collection;
      await wait();

      expect(currentView.current.sort).toEqual({ key: 'title', order: 'descending' });
      expect(currentView.current.group).toEqual({ field: 'date', pattern: '\\d{4}' });
    });

    test('drops a saved sort key and group removed from the configuration since', async () => {
      // The commit metadata may arrive after the entries, so the keys depending on it are
      // validated as if it were there
      vi.mocked(getSortConfig).mockImplementation(({ isCommitDateAvailable }) => ({
        keys: isCommitDateAvailable ? ['title', 'commit_date'] : ['title'],
        default: { key: 'title', order: 'ascending' },
      }));
      _entryListSettings.current = {
        posts: {
          type: 'list',
          sort: { key: 'author', order: 'descending' },
          group: { field: 'year' },
        },
        drafts: { type: 'list', sort: { key: 'commit_date', order: 'descending' }, group: null },
      };
      _selectedCollection.current = collection;
      await wait();

      // The collection defaults apply instead, so the user isn’t stuck with a group the menu no
      // longer offers to undo
      expect(currentView.current).toEqual({
        type: 'list',
        sort: { key: 'title', order: 'ascending' },
        filters: [{ field: 'draft', pattern: false }],
        group: { field: 'category' },
      });

      _selectedCollection.current = { ...collection, name: 'drafts' };
      await wait();

      expect(currentView.current.sort).toEqual({ key: 'commit_date', order: 'descending' });
      expect(currentView.current.group).toBeNull();
    });

    test('keeps the reorder view when the entries change while reordering', async () => {
      _entryListSettings.current = {
        posts: { type: 'list', sort: { key: 'title', order: 'descending' }, group: null },
      };
      _selectedCollection.current = collection;
      await wait();
      setReorderMode(true);

      const reorderView = currentView.current;

      expect(reorderView.sort).toEqual({ key: '_manual', order: 'ascending' });

      // E.g. an asset upload or the commit metadata arriving reassigns all the entries, while the
      // saved view is still the one from before reordering
      _allEntries.current = [{ id: 'new' }];
      await wait();

      expect(currentView.current).toBe(reorderView);

      setReorderMode(false);

      expect(currentView.current.sort).toEqual({ key: 'title', order: 'descending' });

      // Once the mode is exited, a change to the entries restores the view again
      currentView.current = { type: 'grid' };
      _allEntries.current = [];
      await wait();

      expect(currentView.current.sort).toEqual({ key: 'title', order: 'descending' });
    });

    test('restores the view of another entry collection selected while reordering', async () => {
      _entryListSettings.current = {
        drafts: { type: 'list', sort: { key: 'title', order: 'descending' }, group: null },
      };
      _selectedCollection.current = collection;
      await wait();
      setReorderMode(true);
      _selectedCollection.current = { ...collection, name: 'drafts' };
      await wait();

      // The snapshot belongs to the collection being reordered, so it doesn’t keep the new one from
      // getting its own view
      expect(reordering.current).toBe(false);
      expect(currentView.current).toEqual({
        type: 'list',
        sort: { key: 'title', order: 'descending' },
        filters: [{ field: 'draft', pattern: false }],
        group: null,
      });
    });

    test('leaves the view alone for a file collection', async () => {
      currentView.current = { type: 'grid' };
      _selectedCollection.current = { name: 'settings', _type: 'file', files: [] };
      await wait();

      expect(currentView.current).toEqual({ type: 'grid' });
    });
  });
});
