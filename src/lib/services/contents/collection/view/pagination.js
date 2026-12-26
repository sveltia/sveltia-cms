/**
 * State of the entry list pagination. It’s off unless the `pagination` option is set, and in the
 * reorder and bulk edit modes, which work on the whole list. The current page is kept in memory, so
 * it’s the same once the entry editor is closed, and the page size the user picks is saved with the
 * view settings.
 */

import {
  getPageOfPosition,
  getPageSizes,
  getSelectionBannerState,
  paginateGroups,
  pickPageSize,
  resolvePaginationOptions,
} from '$lib/services/common/pagination';
import {
  isCollapsedByDefault,
  isGroupCollapsed,
  setGroupCollapsed,
} from '$lib/services/common/view';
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
import { listViewKey } from '$lib/services/contents/collection/view/list-collection';
import { currentView, getEntryOrderKey } from '$lib/services/contents/collection/view/settings';
import { getEntryLocaleFile } from '$lib/services/contents/entry/paths';
import {
  createDerivedState,
  createRawState,
  createRootEffect,
} from '$lib/services/utils/state.svelte';

/**
 * @import { Entry, InternalEntryCollection } from '$lib/types/private';
 */

/**
 * The groups of the entry list with the entries that can be listed: those without content in the
 * default locale, or the locale shown in its place, have no row.
 * @type {{ readonly current: { name: string, entries: Entry[] }[] }}
 */
export const listableGroups = createDerivedState(() => {
  const collection = selectedCollection.current;
  const groups = entryGroups.current;

  if (!groups.length) {
    return groups;
  }

  const { _i18n } = /** @type {InternalEntryCollection} */ (collection);
  const { defaultLocale } = _i18n;

  return groups.map(({ name, entries }) => ({
    name,
    entries: entries.filter((entry) => !!getEntryLocaleFile(entry, { defaultLocale })?.content),
  }));
});

/**
 * Pagination options of the selected entry collection, or `undefined` if it isn’t paginated. A
 * folder of a nested collection can’t have its own.
 */
export const paginationOptions = createDerivedState(() => {
  const collection = selectedCollection.current;

  if (collection?._type !== 'entry') {
    return undefined;
  }

  return resolvePaginationOptions(collection.pagination);
});

/**
 * Whether the entry list is paginated right now.
 */
export const paginating = createDerivedState(
  () => !!paginationOptions.current && !reordering.current && !bulkEditing.current,
);

/**
 * Page sizes offered to the user.
 */
export const pageSizes = createDerivedState(() => {
  const { perPage } = paginationOptions.current ?? {};

  return perPage ? getPageSizes(perPage) : [];
});

/**
 * Number of entries on a page.
 */
export const pageSize = createDerivedState(() => {
  const { perPage = 0 } = paginationOptions.current ?? {};

  return pickPageSize(currentView.current.pageSize, pageSizes.current, perPage);
});

/**
 * Key of the list being paged through. A page of another list, or of the list in another order or
 * with other filters, starts again from the first one.
 */
export const pageKey = createDerivedState(() =>
  JSON.stringify([
    selectedCollection.current?.name,
    nestedFilterPath.current,
    listViewKey.current,
    getEntryOrderKey(currentView.current),
  ]),
);

/**
 * Page the user is on, along with the key of the list it belongs to.
 */
const pageState = createRawState({ key: '', page: 1 });

// Forget the page once another list is shown, so the list starts from the first page again if the
// user comes back to it, e.g. by undoing a sort. The key above is still needed: it takes effect
// right away, before this runs, so the old page number is never applied to the new list
createRootEffect(() => {
  void pageKey.current;
  pageState.current = { key: '', page: 1 };
});

/**
 * The current page of the entry list, or `undefined` if it isn’t paginated.
 */
export const pageLayout = createDerivedState(() => {
  if (!paginating.current) {
    return undefined;
  }

  const view = currentView.current;
  const collapsedByDefault = isCollapsedByDefault(viewGroups.current, view.group);
  const { key, page } = pageState.current;

  return paginateGroups({
    groups: listableGroups.current,
    pageSize: pageSize.current,
    page: key === pageKey.current ? page : 1,
    // eslint-disable-next-line jsdoc/require-jsdoc
    isCollapsed: ({ name }) => isGroupCollapsed(view, name, collapsedByDefault),
  });
});

/**
 * Go to a page.
 * @param {number} page 1-based page number.
 */
export const setPage = (page) => {
  pageState.current = { key: pageKey.current, page };
};

/**
 * Change the number of entries on a page, keeping the first entry of the current page in view.
 * @param {number} size Page size.
 */
export const setPageSize = (size) => {
  const first = pageLayout.current?.first ?? 0;

  currentView.current = { ...currentView.current, pageSize: size };
  setPage(getPageOfPosition(first, size));
};

/**
 * Collapse or expand a group. As that can move the group to another page, go to the page where it
 * starts unless it’s on the page shown. The page shown is remembered even if it was clamped, or
 * expanding the group again would jump to the page that was left.
 * @param {string} name Group name.
 * @param {boolean} expanded Whether the group is expanded.
 * @returns {boolean} Whether another page is shown, whose rows are rendered anew.
 */
export const setGroupExpanded = (name, expanded) => {
  const previousPage = pageLayout.current?.page;
  const view = currentView.current;
  const collapsedByDefault = isCollapsedByDefault(viewGroups.current, view.group);

  currentView.current = setGroupCollapsed(view, name, !expanded, collapsedByDefault);

  const layout = pageLayout.current;
  const page = layout?.groupPages.get(name);

  if (layout && page !== undefined) {
    setPage(layout.groups.some((group) => group.name === name) ? layout.page : page);
  }

  return pageLayout.current?.page !== previousPage;
};

/**
 * The entries with a row on the current page, which the toolbar checkbox selects. The unpublished
 * entries are only on the first page.
 * @type {{ readonly current: Entry[] }}
 */
export const pageEntries = createDerivedState(() => {
  const layout = pageLayout.current;

  if (!layout) {
    return [];
  }

  return [
    ...(layout.page === 1 ? listedUnpublishedEntries.current : []),
    ...layout.groups.flatMap(({ entries }) => entries),
  ];
});

/**
 * All the entries with a row on any page, including those in collapsed groups.
 * @type {{ readonly current: Entry[] }}
 */
export const allSelectableEntries = createDerivedState(() => [
  ...listedUnpublishedEntries.current,
  ...listableGroups.current.flatMap(({ entries }) => entries),
]);

/**
 * What the banner offering to select all the entries says, or `undefined` if it isn’t shown.
 */
export const selectionBannerState = createDerivedState(() =>
  paginating.current
    ? getSelectionBannerState({
        pageItems: pageEntries.current,
        allItems: allSelectableEntries.current,
        selected: selectedEntries.current,
      })
    : undefined,
);
