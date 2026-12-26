import { describe, expect, test } from 'vitest';

import {
  DEFAULT_PAGE_SIZE,
  getPageOfPosition,
  getPagePickerItems,
  getPageSizes,
  getSelectionBannerState,
  paginateGroups,
  pickPageSize,
  resolvePaginationOptions,
  togglePageSelection,
} from './pagination';

/**
 * Make a group of numbered items.
 * @param {string} name Group name.
 * @param {number} count Number of items.
 * @returns {{ name: string, entries: string[] }} Group.
 */
const makeGroup = (name, count) => ({
  name,
  entries: Array.from({ length: count }, (_value, index) => `${name}${index + 1}`),
});

/**
 * Get a compact form of the groups of a page.
 * @param {any[]} groups Groups.
 * @returns {string[]} Each group as its name and items.
 */
const summarize = (groups) => groups.map((group) => `${group.name}:${group.entries.join(',')}`);

describe('resolvePaginationOptions()', () => {
  test('is disabled by default', () => {
    expect(resolvePaginationOptions(undefined)).toBeUndefined();
    expect(resolvePaginationOptions(false)).toBeUndefined();
  });

  test('is enabled with the default size or the given one', () => {
    expect(resolvePaginationOptions(true)).toEqual({ perPage: DEFAULT_PAGE_SIZE });
    expect(resolvePaginationOptions({})).toEqual({ perPage: 25 });
    expect(resolvePaginationOptions({ per_page: 10 })).toEqual({ perPage: 10 });
  });

  test('ignores invalid values', () => {
    expect(resolvePaginationOptions(null)).toBeUndefined();
    expect(resolvePaginationOptions(/** @type {any} */ ('yes'))).toBeUndefined();
    expect(resolvePaginationOptions({ per_page: 0 })).toEqual({ perPage: 25 });
    expect(resolvePaginationOptions({ per_page: -1 })).toEqual({ perPage: 25 });
    expect(resolvePaginationOptions({ per_page: 2.5 })).toEqual({ perPage: 25 });
  });
});

describe('page sizes', () => {
  test('offers the usual sizes along with the configured one', () => {
    expect(getPageSizes(25)).toEqual([25, 50, 100]);
    expect(getPageSizes(10)).toEqual([10, 25, 50, 100]);
    expect(getPageSizes(200)).toEqual([25, 50, 100, 200]);
  });

  test('ignores a saved size that isn’t offered', () => {
    expect(pickPageSize(50, [25, 50], 25)).toBe(50);
    expect(pickPageSize(30, [25, 50], 25)).toBe(25);
    expect(pickPageSize(undefined, [25, 50], 25)).toBe(25);
  });

  test('finds the page of a position', () => {
    expect(getPageOfPosition(0, 25)).toBe(1);
    expect(getPageOfPosition(1, 25)).toBe(1);
    expect(getPageOfPosition(25, 25)).toBe(1);
    expect(getPageOfPosition(26, 25)).toBe(2);
    expect(getPageOfPosition(101, 50)).toBe(3);
  });
});

describe('paginateGroups()', () => {
  const groups = [makeGroup('a', 3), makeGroup('b', 4)];

  test('slices across the groups', () => {
    const page1 = paginateGroups({ groups, pageSize: 2, page: 1 });
    const page2 = paginateGroups({ groups, pageSize: 2, page: 2 });

    expect(summarize(page1.groups)).toEqual(['a:a1,a2']);
    expect(summarize(page2.groups)).toEqual(['a:a3', 'b:b1']);
    expect(page2).toMatchObject({ total: 7, pageCount: 4, page: 2, first: 3, last: 4 });
    expect([...page2.groupPages]).toEqual([
      ['a', 1],
      ['b', 2],
    ]);
  });

  test('clamps the page', () => {
    expect(paginateGroups({ groups, pageSize: 2, page: 99 })).toMatchObject({
      page: 4,
      first: 7,
      last: 7,
    });
    expect(paginateGroups({ groups, pageSize: 2, page: 0 }).page).toBe(1);
    expect(paginateGroups({ groups, pageSize: 2, page: NaN }).page).toBe(1);
  });

  test('handles an empty list', () => {
    expect(paginateGroups({ groups: [], pageSize: 25, page: 3 })).toMatchObject({
      groups: [],
      total: 0,
      pageCount: 1,
      page: 1,
      first: 0,
      last: 0,
    });
  });

  test('gives collapsed groups no room and lists them once', () => {
    const list = [makeGroup('a', 4), makeGroup('b', 9), makeGroup('c', 4)];
    /**
     * Check whether a group is collapsed.
     * @param {{ name: string }} group Group.
     * @returns {boolean} Result.
     */
    const isCollapsed = ({ name }) => name === 'b';

    const pages = [1, 2].map((page) =>
      paginateGroups({ groups: list, pageSize: 4, page, isCollapsed }),
    );

    expect(pages[0].total).toBe(8);
    // At the page boundary, the collapsed group goes to the next page
    expect(summarize(pages[0].groups)).toEqual(['a:a1,a2,a3,a4']);
    expect(summarize(pages[1].groups)).toEqual(['b:', 'c:c1,c2,c3,c4']);
    expect(pages[1].groupPages.get('b')).toBe(2);
  });

  test('lists trailing collapsed groups on the last page', () => {
    const result = paginateGroups({
      groups: [makeGroup('a', 4), makeGroup('b', 2)],
      pageSize: 4,
      page: 1,
      // eslint-disable-next-line jsdoc/require-jsdoc
      isCollapsed: ({ name }) => name === 'b',
    });

    expect(result.pageCount).toBe(1);
    expect(summarize(result.groups)).toEqual(['a:a1,a2,a3,a4', 'b:']);
  });

  test('has one page when every group is collapsed', () => {
    const result = paginateGroups({
      groups,
      pageSize: 2,
      page: 3,
      // eslint-disable-next-line jsdoc/require-jsdoc
      isCollapsed: () => true,
    });

    expect(result).toMatchObject({ total: 0, pageCount: 1, page: 1, first: 0, last: 0 });
    expect(summarize(result.groups)).toEqual(['a:', 'b:']);
  });
});

describe('getPagePickerItems()', () => {
  test('lists all the pages when there are few', () => {
    expect(getPagePickerItems(1, 3)).toEqual([1, 2, 3]);
    expect(getPagePickerItems(1, 100)).toHaveLength(100);
  });

  test('samples many pages, keeping the neighbors of the current one', () => {
    const items = getPagePickerItems(5000, 10000);

    expect(items.length).toBeLessThan(80);
    expect(items[0]).toBe(1);
    expect(items.at(-1)).toBe(10000);
    expect(items).toContain(4990);
    expect(items).toContain(5010);
    expect(items).toEqual([...items].sort((a, b) => a - b));
  });

  test('stays within the range at either end', () => {
    expect(getPagePickerItems(1, 101)[0]).toBe(1);
    expect(getPagePickerItems(101, 101).at(-1)).toBe(101);
  });
});

describe('getSelectionBannerState()', () => {
  const allItems = ['a', 'b', 'c', 'd'];
  const pageItems = ['a', 'b'];

  test('says nothing when the page holds everything', () => {
    expect(
      getSelectionBannerState({ pageItems: allItems, allItems, selected: allItems }),
    ).toBeUndefined();
  });

  test('says nothing for a partly selected page', () => {
    expect(getSelectionBannerState({ pageItems, allItems, selected: ['a'] })).toBeUndefined();
    expect(getSelectionBannerState({ pageItems: [], allItems, selected: [] })).toBeUndefined();
  });

  test('offers to select everything once the page is selected', () => {
    expect(getSelectionBannerState({ pageItems, allItems, selected: ['a', 'b'] })).toEqual({
      type: 'page',
      count: 2,
      total: 4,
    });
  });

  test('says that everything is selected', () => {
    expect(getSelectionBannerState({ pageItems, allItems, selected: allItems })).toEqual({
      type: 'all',
      count: 4,
      total: 4,
    });
  });
});

describe('togglePageSelection()', () => {
  test('adds the page to the selection', () => {
    expect(togglePageSelection(['x', 'a'], ['a', 'b'])).toEqual(['x', 'a', 'b']);
  });

  test('removes only the page’s items', () => {
    expect(togglePageSelection(['x', 'a', 'b'], ['a', 'b'])).toEqual(['x']);
  });
});
