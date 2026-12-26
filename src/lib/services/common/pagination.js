/**
 * Pagination of a list whose items are all in memory, optionally split into groups that can be
 * collapsed. This module is pure.
 */

import { isObject } from '@sveltia/utils/object';

/**
 * @import { PaginationOptions } from '$lib/types/public';
 */

/**
 * Pagination options resolved for a list.
 * @typedef {object} ResolvedPagination
 * @property {number} perPage Number of items on a page, unless the user picks another size.
 */

/**
 * A group of entries.
 * @typedef {{ name: string, entries: any[] }} PageGroup
 */

/**
 * Number of items on a page when the configuration doesn’t say.
 */
export const DEFAULT_PAGE_SIZE = 25;

/**
 * Page sizes offered to the user, along with the configured one.
 */
export const PAGE_SIZES = [25, 50, 100];

/**
 * Number of pages up to which the page picker lists them all.
 */
const MAX_PICKER_PAGES = 100;

/**
 * Resolve the `pagination` option of a collection. A value of another type is ignored, as if it
 * weren’t there, and an invalid `per_page` gives the default size.
 * @param {boolean | PaginationOptions | null | undefined} option Option value.
 * @returns {ResolvedPagination | undefined} Options, or `undefined` if pagination is disabled.
 */
export const resolvePaginationOptions = (option) => {
  if (option !== true && !isObject(option)) {
    return undefined;
  }

  const perPage = option === true ? undefined : option.per_page;

  return {
    perPage: perPage && Number.isInteger(perPage) && perPage > 0 ? perPage : DEFAULT_PAGE_SIZE,
  };
};

/**
 * Get the page sizes to offer to the user.
 * @param {number} perPage Configured page size.
 * @returns {number[]} Sizes in ascending order, without duplicates.
 */
export const getPageSizes = (perPage) =>
  [...new Set([...PAGE_SIZES, perPage])].sort((a, b) => a - b);

/**
 * Get the page size to use.
 * @param {number | undefined} saved Size the user has picked, if any. Ignored if not offered.
 * @param {number[]} sizes Sizes offered.
 * @param {number} perPage Configured page size.
 * @returns {number} Page size.
 */
export const pickPageSize = (saved, sizes, perPage) =>
  saved !== undefined && sizes.includes(saved) ? saved : perPage;

/**
 * Get the page holding the item at the given position.
 * @param {number} position 1-based position of the item, or `0` if there is none.
 * @param {number} pageSize Number of items on a page.
 * @returns {number} 1-based page number.
 */
export const getPageOfPosition = (position, pageSize) =>
  position > 0 ? Math.floor((position - 1) / pageSize) + 1 : 1;

/**
 * Slice the items of groups into a page. Items are counted across the groups, so a page may hold
 * the end of one group and the start of the next, and a group continued from the previous page is
 * listed again. The items of a collapsed group take no room, and the group, with no items, is
 * listed on the one page where it falls among the others, as is a group with no items at all.
 * @template {PageGroup} G
 * @param {object} args Arguments.
 * @param {G[]} args.groups Groups.
 * @param {number} args.pageSize Number of items on a page.
 * @param {number} args.page 1-based number of the page wanted, which is clamped to the range.
 * @param {(group: G) => boolean} [args.isCollapsed] Whether a group is collapsed.
 * @returns {{
 * groups: G[],
 * total: number,
 * pageCount: number,
 * page: number,
 * first: number,
 * last: number,
 * groupPages: Map<string, number>,
 * }} Groups of the page, each with its items on it, the number of items counted, the number of
 * pages, the page shown, the 1-based positions of its first and last items (both `0` if there is
 * no item), and the first page each group is listed on, by name.
 */
export const paginateGroups = ({ groups, pageSize, page, isCollapsed = () => false }) => {
  let total = 0;

  const layout = groups.map((group) => {
    const items = isCollapsed(group) ? [] : group.entries;
    const start = total;

    total += items.length;

    return { group, items, start };
  });

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(Math.max(1, Math.trunc(page) || 1), pageCount);
  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = startIndex + pageSize;
  /** @type {Map<string, number>} */
  const groupPages = new Map();
  /** @type {G[]} */
  const pageGroups = [];

  layout.forEach(({ group, items, start }) => {
    // A group without room falls on the page of the item that follows it, or the last page
    const firstPage = Math.min(Math.floor(start / pageSize) + 1, pageCount);
    const slice = items.slice(Math.max(0, startIndex - start), Math.max(0, endIndex - start));

    groupPages.set(group.name, firstPage);

    if (items.length ? slice.length : firstPage === currentPage) {
      pageGroups.push({ ...group, entries: slice });
    }
  });

  return {
    groups: pageGroups,
    total,
    pageCount,
    page: currentPage,
    first: total ? startIndex + 1 : 0,
    last: Math.min(endIndex, total),
    groupPages,
  };
};

/**
 * Get the page numbers to list in the page picker. All of them are listed unless there are very
 * many, in which case only the ones around the current page, the first, the last, and others at
 * even intervals are.
 * @param {number} page Current page.
 * @param {number} pageCount Number of pages.
 * @returns {number[]} Page numbers in ascending order.
 */
export const getPagePickerItems = (page, pageCount) => {
  if (pageCount <= MAX_PICKER_PAGES) {
    return Array.from({ length: pageCount }, (_value, index) => index + 1);
  }

  const step = Math.ceil(pageCount / 50);
  const pages = new Set([1, pageCount]);

  for (let number = step; number < pageCount; number += step) {
    pages.add(number);
  }

  for (let number = page - 10; number <= page + 10; number += 1) {
    if (number >= 1 && number <= pageCount) {
      pages.add(number);
    }
  }

  return [...pages].sort((a, b) => a - b);
};

/**
 * Get what the banner offering to select every item should say, if anything, as in Gmail.
 * @template T
 * @param {object} args Arguments.
 * @param {T[]} args.pageItems Selectable items on the current page.
 * @param {T[]} args.allItems All the selectable items of the list.
 * @param {T[]} args.selected Selected items.
 * @returns {{ type: 'page' | 'all', count: number, total: number } | undefined} `page` if every
 * item on the page is selected while others aren’t, and `all` if every item is selected. `count` is
 * the number of items selected on the page or altogether, and `total` the number of all the items.
 * `undefined` if there is nothing to say, including when the page holds all of them.
 */
export const getSelectionBannerState = ({ pageItems, allItems, selected }) => {
  if (allItems.length <= pageItems.length) {
    return undefined;
  }

  const selectedSet = new Set(selected);

  if (allItems.every((item) => selectedSet.has(item))) {
    return { type: 'all', count: allItems.length, total: allItems.length };
  }

  if (pageItems.length && pageItems.every((item) => selectedSet.has(item))) {
    return { type: 'page', count: pageItems.length, total: allItems.length };
  }

  return undefined;
};

/**
 * Get the selection after toggling the current page: its items are removed if all are selected,
 * or else added, and the items selected elsewhere are kept.
 * @template T
 * @param {T[]} selected Selected items.
 * @param {T[]} pageItems Selectable items on the current page.
 * @returns {T[]} New selection.
 */
export const togglePageSelection = (selected, pageItems) => {
  const selectedSet = new Set(selected);

  if (pageItems.every((item) => selectedSet.has(item))) {
    const pageSet = new Set(pageItems);

    return selected.filter((item) => !pageSet.has(item));
  }

  return [...selected, ...pageItems.filter((item) => !selectedSet.has(item))];
};
