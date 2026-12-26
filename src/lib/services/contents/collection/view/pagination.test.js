// @vitest-environment happy-dom

import { flushSync } from 'svelte';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { selectedCollection } from '$lib/services/contents/collection';
import { selectedEntries } from '$lib/services/contents/collection/entries';
import { nestedFilterPath } from '$lib/services/contents/collection/nested';
import {
  bulkEditing,
  entryGroups,
  listedUnpublishedEntries,
  reordering,
} from '$lib/services/contents/collection/view';
import { viewGroups } from '$lib/services/contents/collection/view/group';
import { currentView } from '$lib/services/contents/collection/view/settings';

import {
  allSelectableEntries,
  listableGroups,
  pageEntries,
  pageLayout,
  pageSize,
  pageSizes,
  paginating,
  paginationOptions,
  selectionBannerState,
  setGroupExpanded,
  setPage,
  setPageSize,
} from './pagination';

const { mockStates } = vi.hoisted(() => ({
  /**
   * Make a mocked state module.
   * @param {Record<string, any>} values Initial values by export name.
   * @returns {Promise<Record<string, any>>} Exports.
   */
  mockStates: async (values) => {
    const { createRawState } = await import('$lib/services/utils/state.svelte');

    return Object.fromEntries(
      Object.entries(values).map(([name, value]) => [name, createRawState(value)]),
    );
  },
}));

vi.mock('$lib/services/contents/collection', () => mockStates({ selectedCollection: undefined }));
vi.mock('$lib/services/contents/collection/entries', () => mockStates({ selectedEntries: [] }));
vi.mock('$lib/services/contents/collection/nested', () => mockStates({ nestedFilterPath: '' }));
vi.mock('$lib/services/contents/collection/view', () =>
  mockStates({
    bulkEditing: false,
    entryGroups: [],
    listedUnpublishedEntries: [],
    reordering: false,
  }),
);
vi.mock('$lib/services/contents/collection/view/group', () => mockStates({ viewGroups: [] }));
vi.mock('$lib/services/contents/collection/view/list-collection', () =>
  mockStates({ listViewKey: 'posts' }),
);
vi.mock('$lib/services/contents/collection/view/settings', async () => ({
  ...(await mockStates({ currentView: {} })),
  // eslint-disable-next-line jsdoc/require-jsdoc
  getEntryOrderKey: (/** @type {any} */ view) => JSON.stringify([view.sort, view.filters]),
}));

/**
 * Make an entry.
 * @param {string} id ID.
 * @param {boolean} [content] Whether it has content.
 * @returns {any} Entry.
 */
const makeEntry = (id, content = true) => ({
  id,
  locales: { _default: content ? { content: {} } : {} },
});

const entries = Array.from({ length: 60 }, (_value, index) => makeEntry(`e${index + 1}`));

/**
 * Select an entry collection.
 * @param {any} [pagination] Its `pagination` option.
 * @returns {void} Nothing.
 */
const selectCollection = (pagination) => {
  selectedCollection.current = /** @type {any} */ ({
    name: 'posts',
    _type: 'entry',
    _i18n: { defaultLocale: '_default' },
    pagination,
  });
};

describe('collection/view/pagination', () => {
  beforeEach(() => {
    /** @type {any} */ (entryGroups).current = [{ name: '*', entries }];
    /** @type {any} */ (listedUnpublishedEntries).current = [];
    /** @type {any} */ (reordering).current = false;
    /** @type {any} */ (bulkEditing).current = false;
    /** @type {any} */ (viewGroups).current = [];
    selectedEntries.current = [];
    currentView.current = {};
    nestedFilterPath.current = '';
    selectCollection(true);
    setPage(1);
  });

  test('is off without the option or an entry collection', () => {
    selectCollection();
    expect(paginationOptions.current).toBeUndefined();
    expect(paginating.current).toBe(false);
    expect(pageLayout.current).toBeUndefined();
    expect(pageEntries.current).toEqual([]);
    expect(pageSizes.current).toEqual([]);
    expect(pageSize.current).toBe(0);
    expect(selectionBannerState.current).toBeUndefined();

    selectedCollection.current = /** @type {any} */ ({ _type: 'file', pagination: true });
    expect(paginationOptions.current).toBeUndefined();
  });

  test('takes the number of entries from the option', () => {
    selectCollection({ per_page: 10 });
    expect(paginationOptions.current).toEqual({ perPage: 10 });
    expect(pageSizes.current).toEqual([10, 25, 50, 100]);
  });

  test('is off while reordering or bulk editing', () => {
    expect(paginating.current).toBe(true);
    /** @type {any} */ (reordering).current = true;
    expect(paginating.current).toBe(false);
    /** @type {any} */ (reordering).current = false;
    /** @type {any} */ (bulkEditing).current = true;
    expect(paginating.current).toBe(false);
  });

  test('leaves out the entries without content before slicing', () => {
    /** @type {any} */ (entryGroups).current = [
      { name: '*', entries: [makeEntry('x', false), ...entries] },
    ];

    expect(listableGroups.current[0].entries).toEqual(entries);
    expect(pageLayout.current?.groups[0].entries).toEqual(entries.slice(0, 25));
    expect(allSelectableEntries.current).toHaveLength(60);

    /** @type {any} */ (entryGroups).current = [];
    expect(listableGroups.current).toEqual([]);
  });

  test('pages through the entries, with the unpublished ones on the first page', () => {
    const unpublished = makeEntry('new');

    /** @type {any} */ (listedUnpublishedEntries).current = [unpublished];
    expect(pageEntries.current).toEqual([unpublished, ...entries.slice(0, 25)]);
    expect(allSelectableEntries.current[0]).toBe(unpublished);

    setPage(2);
    expect(pageEntries.current).toEqual(entries.slice(25, 50));
    expect(pageLayout.current).toMatchObject({ page: 2, total: 60, first: 26, last: 50 });
  });

  test('starts from the first page when the list changes', () => {
    setPage(2);
    expect(pageLayout.current?.page).toBe(2);
    currentView.current = { sort: { key: 'title', order: 'descending' } };
    expect(pageLayout.current?.page).toBe(1);
    currentView.current = {};
    nestedFilterPath.current = 'news';
    expect(pageLayout.current?.page).toBe(1);
  });

  test('starts from the first page again when the user comes back to a list', () => {
    setPage(3);
    currentView.current = { sort: { key: 'title', order: 'ascending' } };
    flushSync();
    currentView.current = {};
    flushSync();
    expect(pageLayout.current?.page).toBe(1);
  });

  test('clamps the page when entries go away', () => {
    setPage(3);
    /** @type {any} */ (entryGroups).current = [{ name: '*', entries: entries.slice(0, 30) }];
    expect(pageLayout.current?.page).toBe(2);
  });

  test('keeps the first entry of the page in view when the size changes', () => {
    setPage(3);
    setPageSize(50);
    expect(currentView.current.pageSize).toBe(50);
    expect(pageSize.current).toBe(50);
    // The 51st entry is on the second page of 50
    expect(pageLayout.current).toMatchObject({ page: 2, first: 51 });

    currentView.current = { pageSize: 33 };
    expect(pageSize.current).toBe(25);

    selectCollection();
    setPageSize(100);
    expect(currentView.current.pageSize).toBe(100);
  });

  test('follows a group that moves to another page', () => {
    /** @type {any} */ (entryGroups).current = [
      { name: 'a', entries: entries.slice(0, 25) },
      { name: 'b', entries: entries.slice(25) },
    ];
    currentView.current = { group: { field: 'x' } };

    // The group is on the current page
    expect(setGroupExpanded('a', true)).toBe(false);
    expect(pageLayout.current?.page).toBe(1);
    // The other one starts on the second page
    expect(setGroupExpanded('b', true)).toBe(true);
    expect(pageLayout.current?.page).toBe(2);
    expect(setGroupExpanded('missing', true)).toBe(false);
    expect(pageLayout.current?.page).toBe(2);
  });

  test('stays on the page shown when a group is collapsed, then expanded', () => {
    /** @type {any} */ (entryGroups).current = [
      { name: 'a', entries: entries.slice(0, 40) },
      { name: 'b', entries: entries.slice(40) },
    ];
    currentView.current = { group: { field: 'x' } };
    setPage(2);

    // The entries left fit on one page
    expect(setGroupExpanded('a', false)).toBe(true);
    expect(currentView.current.collapsedGroups).toEqual({ '["x"]': ['a'] });
    expect(pageLayout.current?.page).toBe(1);

    expect(setGroupExpanded('a', true)).toBe(false);
    expect(pageLayout.current?.page).toBe(1);
  });

  test('only collapses a group in a list that isn’t paginated', () => {
    selectCollection();
    currentView.current = { group: { field: 'x' } };
    expect(setGroupExpanded('a', false)).toBe(false);
    expect(currentView.current.collapsedGroups).toEqual({ '["x"]': ['a'] });
    expect(pageLayout.current).toBeUndefined();
  });

  test('gives the collapsed groups no room', () => {
    /** @type {any} */ (entryGroups).current = [
      { name: 'a', entries: entries.slice(0, 40) },
      { name: 'b', entries: entries.slice(40) },
    ];
    currentView.current = { group: { field: 'x' }, collapsedGroups: { '["x"]': ['a'] } };

    expect(pageLayout.current?.total).toBe(20);
    expect(pageEntries.current).toEqual(entries.slice(40));
    // Select All covers the collapsed group as well
    expect(allSelectableEntries.current).toEqual(entries);
  });

  test('describes the selection', () => {
    selectedEntries.current = entries.slice(0, 25);
    expect(selectionBannerState.current).toEqual({ type: 'page', count: 25, total: 60 });
    selectedEntries.current = [...entries];
    expect(selectionBannerState.current).toEqual({ type: 'all', count: 60, total: 60 });
  });
});
