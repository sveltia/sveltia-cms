import { flushSync } from 'svelte';
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { OTHER_GROUP_NAME } from '$lib/services/common/view';
import { cmsConfigVersion } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getCollection, selectedCollection } from '$lib/services/contents/collection';
import { selectedEntries } from '$lib/services/contents/collection/entries';
import { nestedFilterPath } from '$lib/services/contents/collection/nested';
import { setBulkEditMode, setReorderMode } from '$lib/services/contents/collection/view';
import { currentView, entryListSettings } from '$lib/services/contents/collection/view/settings';
import { backupToastState } from '$lib/services/contents/draft/backup';
import { deleteBackup, getBackups } from '$lib/services/contents/draft/backup/storage';
import { retainDeployPolling } from '$lib/services/deployments/poll';
import { env } from '$lib/services/user/env.svelte';
import { allUnpublishedEntries } from '$lib/services/workflow';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { createMockEntry, initTestConfig, setEntries, TEST_IMAGE_URL } from '$lib/test/config';

import EntryList from './entry-list.svelte';

const { mockReleaseDeployPolling } = vi.hoisted(() => ({ mockReleaseDeployPolling: vi.fn() }));

vi.mock('$lib/services/deployments/poll', () => ({
  retainDeployPolling: vi.fn(() => mockReleaseDeployPolling),
}));
vi.mock('$lib/services/contents/draft/backup/storage', async (importOriginal) => ({
  ...(await importOriginal()),
  getBackups: vi.fn(async () => []),
  deleteBackup: vi.fn(),
}));

/**
 * Configuration of the collection the tests list the entries of.
 */
const POSTS = {
  name: 'posts',
  label: 'Posts',
  folder: 'content/posts',
  thumbnail: 'image',
  // The columns of the table view
  summary_fields: ['summary', 'category'],
  fields: [
    { name: 'title', label: 'Title', widget: 'string' },
    { name: 'category', label: 'Category', widget: 'string' },
    { name: 'image', widget: 'image' },
  ],
  view_filters: [{ label: 'Nothing', field: 'title', pattern: 'nothing' }],
  // A saved group is only restored while it’s still configured
  view_groups: [{ label: 'Category', field: 'category' }],
};

/**
 * Configuration of a collection without the table view columns configured.
 */
const NOTES = {
  name: 'notes',
  label: 'Notes',
  folder: 'content/notes',
  fields: [{ name: 'title', label: 'Title', widget: 'string' }],
};

/**
 * Configuration of a collection whose table view has fields alone, without the summary.
 */
const EVENTS = {
  name: 'events',
  label: 'Events',
  folder: 'content/events',
  summary_fields: ['title', 'place'],
  fields: [
    { name: 'title', label: 'Title', widget: 'string' },
    { name: 'place', label: 'Place', widget: 'string' },
  ],
};

/**
 * Configuration of a collection whose groups start collapsed.
 */
const PHOTOS = {
  name: 'photos',
  label: 'Photos',
  folder: 'content/photos',
  fields: [
    { name: 'title', label: 'Title', widget: 'string' },
    { name: 'case', label: 'Case', widget: 'string' },
  ],
  view_groups: { groups: [{ name: 'case', label: 'Case', field: 'case', collapsed: true }] },
};

/**
 * Configuration of a nested collection with a folder that has its own table columns and summary.
 */
const PAGES = {
  name: 'pages',
  label: 'Pages',
  folder: 'content/pages',
  nested: {
    folders: [
      { path: 'news', summary: '{{date}}: {{title}}', table_columns: ['_summary', 'date'] },
    ],
  },
  fields: [
    { name: 'title', label: 'Title', widget: 'string' },
    { name: 'date', label: 'Date', widget: 'string' },
  ],
};

/**
 * Configuration of a paginated collection with two entries on a page.
 */
const LOGS = {
  name: 'logs',
  label: 'Logs',
  folder: 'content/logs',
  pagination: { per_page: 2 },
  fields: [
    { name: 'title', label: 'Title', widget: 'string' },
    { name: 'category', label: 'Category', widget: 'string' },
  ],
  view_groups: [{ label: 'Category', field: 'category' }],
};

/**
 * Load the configuration of all the collections the tests list the entries of.
 */
const initConfig = async () => {
  await initTestConfig({
    collections: [
      structuredClone(POSTS),
      structuredClone(NOTES),
      structuredClone(PHOTOS),
      structuredClone(EVENTS),
      structuredClone(PAGES),
      structuredClone(LOGS),
    ],
  });
};

describe('EntryList', () => {
  beforeAll(initConfig);

  /**
   * Select the collection, with the given saved view. The view is restored from the settings when
   * the collection is selected.
   * @param {any} [view] View settings.
   */
  const selectCollection = (view = { type: 'list' }) => {
    entryListSettings.current = { posts: view };
    selectedCollection.current = getCollection('posts');
  };

  beforeEach(() => {
    env.isSmallScreen = false;
    env.isMediumScreen = false;
    env.isLargeScreen = true;
    forkedRepository.current = undefined;
    selectedCollection.current = undefined;
    vi.mocked(getBackups).mockResolvedValue([]);
    allUnpublishedEntries.current = [];
    setReorderMode(false);
    setBulkEditMode(false);
    window.location.hash = '#/collections/posts';
  });

  test('lists the entries of the selected collection', async () => {
    setEntries([
      createMockEntry({
        slug: 'hello',
        content: { _default: { title: 'Hello', image: TEST_IMAGE_URL } },
      }),
      createMockEntry({ slug: 'world', content: { _default: { title: 'World' } } }),
      // An entry stored in another locale only is listed as well
      createMockEntry({ slug: 'bonjour', content: { fr: { title: 'Bonjour' } } }),
    ]);
    selectCollection();

    await render(EntryList, {});

    const grid = page.getByRole('grid', { name: 'Entries' });

    await expect.element(grid).toHaveAttribute('aria-rowcount', '3');
    await expect.poll(() => grid.getByRole('row').elements().length).toBe(3);
    // The French entry has no title in the default locale, so it’s sorted by the title it’s listed
    // with, like it’s filtered and grouped
    expect(
      grid
        .getByRole('row')
        .elements()
        .map((el) => el.textContent?.trim()),
    ).toEqual(['Bonjour', 'Hello', 'World']);

    // The thumbnail is shown in the view’s size
    await expect
      .poll(() => grid.element().querySelector('.image img')?.getAttribute('src'))
      .toBe(TEST_IMAGE_URL);
    // The thumbnail is loaded once the row has stayed in view for a moment
    await expect
      .poll(() => grid.element().querySelector('.image .preview')?.classList.contains('icon'))
      .toBe(true);

    // Published entries alone don’t ask the backend for the deploy state
    expect(retainDeployPolling).not.toHaveBeenCalled();

    await grid.getByRole('row', { name: 'World' }).click();
    await expect.poll(() => window.location.hash).toBe('#/collections/posts/entries/world');
  });

  test('shows the entries in a table with a header row in the table view', async () => {
    setEntries([
      createMockEntry({
        slug: 'hello',
        content: { _default: { title: 'Hello', category: 'news', image: TEST_IMAGE_URL } },
      }),
      createMockEntry({ slug: 'world', content: { _default: { title: 'World' } } }),
    ]);
    // The table view is the default
    selectCollection({ sort: { key: 'title', order: 'ascending' } });

    const { container } = await render(EntryList, {});
    const grid = page.getByRole('grid', { name: 'Entries' });

    // The header row is counted
    await expect.element(grid).toHaveAttribute('aria-rowcount', '3');
    expect(container.querySelector('.table-view')).not.toBeNull();
    await expect.poll(() => grid.getByRole('row').elements().length).toBe(3);
    await expect.element(grid.getByRole('row').first()).toHaveAttribute('aria-rowindex', '1');

    // A header for the checkbox, the image, each column and the status
    const headers = grid.getByRole('columnheader');

    await expect.poll(() => headers.elements().length).toBe(5);
    await expect
      .element(grid.getByRole('columnheader', { name: 'Title' }))
      .toHaveAttribute('aria-sort', 'ascending');
    // The category isn’t a sort key
    expect(
      grid.getByRole('columnheader', { name: 'Category' }).getByRole('button').elements(),
    ).toHaveLength(0);

    // Each row has a cell for each column
    await expect
      .poll(() => container.querySelector('[data-key="category"]')?.textContent?.trim())
      .toBe('news');
    // The thumbnail is loaded once the row has stayed in view for a moment
    await expect
      .poll(() => grid.element().querySelector('.image .preview')?.classList.contains('icon'))
      .toBe(true);

    // The header sorts the entries
    await grid.getByRole('columnheader', { name: 'Title' }).getByRole('button').click();
    await expect
      .poll(() => currentView.current.sort)
      .toEqual({ key: 'title', order: 'descending' });
    await expect
      .poll(() =>
        grid
          .getByRole('row')
          .elements()
          .slice(1)
          .map((el) => el.querySelector('.title')?.textContent?.trim()),
      )
      .toEqual(['World', 'Hello']);
    // The data rows come after the header row, numbered in the order they are shown
    expect(
      grid
        .getByRole('row')
        .elements()
        .slice(1)
        .map((el) => el.getAttribute('aria-rowindex')),
    ).toEqual(['2', '3']);
  });

  test('renders the rows of the table view in the same update as a sort', async () => {
    setEntries([
      createMockEntry({ slug: 'hello', content: { _default: { title: 'Hello' } } }),
      createMockEntry({ slug: 'world', content: { _default: { title: 'World' } } }),
    ]);
    selectCollection({ sort: { key: 'title', order: 'ascending' } });

    await render(EntryList, {});

    const grid = page.getByRole('grid', { name: 'Entries' });

    await expect.poll(() => grid.getByRole('row').elements().length).toBe(3);

    // Without the rows for a moment, the table’s columns, sized to fit the cells, would collapse
    currentView.current = { ...currentView.current, sort: { key: 'title', order: 'descending' } };
    flushSync();

    expect(
      grid
        .getByRole('row')
        .elements()
        .slice(1)
        .map((el) => el.querySelector('.title')?.textContent?.trim()),
    ).toEqual(['World', 'Hello']);
  });

  test('keeps the rendered groups when the view is switched', async () => {
    setEntries([
      createMockEntry({ slug: 'hello', content: { _default: { title: 'Hello' } } }),
      createMockEntry({ slug: 'world', content: { _default: { title: 'World' } } }),
    ]);
    selectCollection({ sort: { key: 'title', order: 'ascending' } });

    const { container } = await render(EntryList, {});

    await expect.poll(() => container.querySelectorAll('.grid-body').length).toBe(1);

    const body = container.querySelector('.grid-body');

    // Rendering the groups anew would load their rows from the first chunk again
    currentView.current = { ...currentView.current, type: 'list' };
    flushSync();
    expect(container.querySelector('.list-view')).not.toBeNull();
    expect(container.querySelector('.grid-body')).toBe(body);

    currentView.current = { ...currentView.current, type: 'table' };
    flushSync();
    expect(container.querySelector('.table-view')).not.toBeNull();
    expect(container.querySelector('.grid-body')).toBe(body);
  });

  test('leaves out the checkbox header from an Open Authoring contributor', async () => {
    forkedRepository.current = /** @type {any} */ ({ owner: 'me', repo: 'site' });

    try {
      setEntries([createMockEntry({ slug: 'hello', content: { _default: { title: 'Hello' } } })]);
      selectCollection({ type: 'table' });

      const { container } = await render(EntryList, {});

      await expect.poll(() => container.querySelector('[role="columnheader"]')).not.toBeNull();
      expect(container.querySelector('[role="columnheader"].checkbox')).toBeNull();
      expect(container.querySelector('[role="gridcell"].checkbox')).toBeNull();
    } finally {
      forkedRepository.current = undefined;
    }
  });

  test('shows the list view by default without the table columns configured', async () => {
    setEntries([
      createMockEntry({
        slug: 'hello',
        folder: 'content/notes',
        content: { _default: { title: 'Hello' } },
      }),
    ]);
    entryListSettings.current = {};
    selectedCollection.current = getCollection('notes');

    const { container } = await render(EntryList, {});
    const grid = page.getByRole('grid', { name: 'Entries' });

    await expect.element(grid).toHaveAttribute('aria-rowcount', '1');
    expect(container.querySelector('.list-view')).not.toBeNull();
    expect(container.querySelector('.table-view')).toBeNull();
    expect(grid.getByRole('columnheader').elements()).toHaveLength(0);

    // A table view saved before the columns were removed from the configuration isn’t offered
    currentView.current = { ...currentView.current, type: 'table' };
    flushSync();
    expect(container.querySelector('.list-view')).not.toBeNull();
    expect(container.querySelector('.table-view')).toBeNull();
  });

  test('shows the table view as a list on a smaller screen', async () => {
    env.isLargeScreen = false;
    setEntries([createMockEntry({ slug: 'hello', content: { _default: { title: 'Hello' } } })]);
    selectCollection({ type: 'table' });

    const { container } = await render(EntryList, {});
    const grid = page.getByRole('grid', { name: 'Entries' });

    await expect.element(grid).toHaveAttribute('aria-rowcount', '1');
    expect(container.querySelector('.list-view')).not.toBeNull();
    await expect.poll(() => grid.getByRole('row').elements().length).toBe(1);
    expect(grid.getByRole('columnheader').elements()).toHaveLength(0);
    expect(container.querySelector('.title')).toHaveTextContent('Hello');
    expect(container.querySelector('.column')).toBeNull();
  });

  test('starts again from the top when the entries are sorted differently', async () => {
    setEntries(
      Array.from({ length: 80 }, (_, index) =>
        createMockEntry({
          slug: `post-${index}`,
          content: { _default: { title: `Post ${String(index).padStart(2, '0')}` } },
        }),
      ),
    );
    selectCollection({ type: 'list', sort: { key: 'title', order: 'ascending' } });

    // A short list container, so the rows are loaded a chunk at a time as it’s scrolled
    const target = document.createElement('div');

    // In view, as the rows are loaded once the end of the list is visible in the viewport
    Object.assign(target.style, {
      position: 'fixed',
      top: '0',
      left: '0',
      width: '600px',
      height: '300px',
      display: 'flex',
    });
    document.body.appendChild(target);

    try {
      await render(EntryList, { target });

      const grid = page.getByRole('grid', { name: 'Entries' });

      await expect.poll(() => grid.getByRole('row').elements().length).toBe(25);

      // The view around the grid is what scrolls
      const container = /** @type {HTMLElement} */ (grid.element().closest('.list-view'));

      // Scroll to the end until every row is loaded. The jump is instant: with the smooth scrolling
      // Sveltia UI gives every element, Chrome would finish the last scroll after the list has been
      // scrolled back to the top below, moving it down again
      await expect
        .poll(() => {
          container.scrollTo({ top: container.scrollHeight, behavior: 'instant' });

          return grid.getByRole('row').elements().length;
        })
        .toBe(80);

      currentView.current = { ...currentView.current, sort: { key: 'title', order: 'descending' } };

      // The first chunk of the new order is shown from the top, rather than every row loaded so far
      await expect
        .poll(() => grid.getByRole('row').elements()[0]?.textContent?.trim())
        .toBe('Post 79');
      expect(grid.getByRole('row').elements()).toHaveLength(25);
      expect(container.scrollTop).toBe(0);
    } finally {
      target.remove();
    }
  });

  test('lists the unpublished entries ahead of the published ones', async () => {
    setEntries([createMockEntry({ slug: 'hello', content: { _default: { title: 'Hello' } } })]);
    allUnpublishedEntries.current = [
      /** @type {any} */ ({
        ...createMockEntry({
          slug: 'draft',
          content: { _default: { title: 'Draft', image: TEST_IMAGE_URL } },
        }),
        workflow: {
          status: 'draft',
          collectionName: 'posts',
          pullRequest: { number: 1, branch: 'cms/posts/draft' },
        },
      }),
    ];
    selectCollection();

    const { unmount } = await render(EntryList, {});
    const grid = page.getByRole('grid', { name: 'Entries' });

    await expect.element(grid).toHaveAttribute('aria-rowcount', '2');
    await expect.poll(() => grid.getByRole('row').elements().length).toBe(2);
    // The entry rows are numbered across both groups, the unpublished one first. Each group also
    // has a header row, which isn’t numbered
    await expect
      .poll(() =>
        grid
          .getByRole('row')
          .elements()
          .filter((el) => !el.querySelector('[role="columnheader"]'))
          .map((el) => el.getAttribute('aria-rowindex')),
      )
      .toEqual(['1', '2']);
    await expect
      .poll(() =>
        grid
          .getByRole('columnheader')
          .elements()
          .map((el) => el.textContent?.trim()),
      )
      .toEqual(['Unpublished Entries', 'Published Entries']);
    await expect
      .poll(() => grid.element().querySelector('.image img')?.getAttribute('src'))
      .toBe(TEST_IMAGE_URL);

    // The deploy state is kept up to date while the unpublished entry’s preview link is shown,
    // with a single hold for the whole list
    expect(retainDeployPolling).toHaveBeenCalledOnce();
    expect(mockReleaseDeployPolling).not.toHaveBeenCalled();

    // Bulk editing takes the links away, and leaving it brings them back
    setBulkEditMode(true);
    await expect.poll(() => mockReleaseDeployPolling.mock.calls.length).toBe(1);
    setBulkEditMode(false);
    await expect.poll(() => vi.mocked(retainDeployPolling).mock.calls.length).toBe(2);

    unmount();
    expect(mockReleaseDeployPolling).toHaveBeenCalledTimes(2);
  });

  test('shows the reorder list while reordering', async () => {
    await initTestConfig({
      collections: [
        {
          name: 'sorted',
          label: 'Sorted',
          folder: 'content/sorted',
          reorder: true,
          thumbnail: 'image',
          fields: [
            { name: 'title', widget: 'string' },
            { name: 'order', widget: 'number' },
            { name: 'image', widget: 'image' },
          ],
        },
      ],
    });

    try {
      setEntries([
        createMockEntry({
          slug: 'a',
          folder: 'content/sorted',
          content: { _default: { title: 'A', order: 1, image: TEST_IMAGE_URL } },
        }),
      ]);
      entryListSettings.current = { sorted: { type: 'grid' } };
      selectedCollection.current = getCollection('sorted');
      // Selecting a collection leaves the reorder mode, so enter it once that has settled
      flushSync();
      setReorderMode(true);

      await render(EntryList, {});

      // The reorder list is always a list
      const grid = page.getByRole('grid', { name: 'Entries' });

      await expect.element(grid).not.toHaveClass('grid-view');
      await expect.element(grid.getByRole('button', { name: 'Move Up' })).toBeInTheDocument();
      await expect
        .poll(() => grid.element().querySelector('.image img')?.getAttribute('src'))
        .toBe(TEST_IMAGE_URL);
    } finally {
      setReorderMode(false);
      await initConfig();
    }
  });

  test('shows the bulk editor while bulk editing', async () => {
    setEntries([
      createMockEntry({ slug: 'hello', content: { _default: { title: 'Hello' } } }),
      createMockEntry({ slug: 'world', content: { _default: { title: 'World' } } }),
    ]);
    selectCollection();
    // Selecting a collection leaves the bulk edit mode, so enter it once that has settled
    flushSync();
    setBulkEditMode(true);

    await render(EntryList, {});

    const table = page.getByRole('table', { name: 'Bulk Editor' });

    await expect.element(table).toHaveAttribute('aria-rowcount', '3');
    expect(page.getByRole('grid').elements()).toHaveLength(0);
    await expect
      .poll(() =>
        table
          .getByRole('rowheader')
          .elements()
          .map((el) => el.textContent?.trim()),
      )
      .toEqual(['Hello', 'World']);

    // Leaving the mode brings the entry list back
    setBulkEditMode(false);
    await expect.element(page.getByRole('grid', { name: 'Entries' })).toBeVisible();
    expect(page.getByRole('table').elements()).toHaveLength(0);
  });

  test('groups the entries as configured in the view', async () => {
    setEntries([
      createMockEntry({ slug: 'a', content: { _default: { title: 'A', category: 'news' } } }),
      createMockEntry({ slug: 'b', content: { _default: { title: 'B', category: 'blog' } } }),
    ]);
    selectCollection({ type: 'grid', group: { field: 'category' } });

    const { container } = await render(EntryList, {});

    await expect.poll(() => container.querySelectorAll('[role="rowgroup"]').length).toBe(2);
    expect(container.querySelector('.grid-view')).not.toBeNull();
    // Each group has an expander in the caption
    expect(
      [...container.querySelectorAll('[role="columnheader"] button[aria-expanded]')].map((button) =>
        button.querySelector('.label')?.textContent?.trim(),
      ),
    ).toEqual(['blog', 'news']);
  });

  test('collapses and expands a group, remembering the state in the view', async () => {
    setEntries([
      createMockEntry({ slug: 'a', content: { _default: { title: 'A', category: 'news' } } }),
      createMockEntry({ slug: 'b', content: { _default: { title: 'B', category: 'blog' } } }),
      createMockEntry({ slug: 'c', content: { _default: { title: 'C' } } }),
    ]);
    selectCollection({
      type: 'list',
      group: { field: 'category' },
      collapsedGroups: { '["category"]': ['news'] },
    });

    await render(EntryList, {});

    const grid = page.getByRole('grid', { name: 'Entries' });
    const blog = grid.getByRole('button', { name: 'blog' });
    const news = grid.getByRole('button', { name: 'news' });
    // The entry without a category is in the Other group, shown with its localized label
    const other = grid.getByRole('button', { name: 'Other' });

    // The saved state is restored
    await expect.element(blog).toHaveAttribute('aria-expanded', 'true');
    await expect.element(news).toHaveAttribute('aria-expanded', 'false');
    await expect.element(other).toHaveAttribute('aria-expanded', 'true');
    await expect.element(grid.getByRole('row', { name: 'B' })).toBeInTheDocument();
    await expect.element(grid.getByRole('row', { name: 'C' })).toBeInTheDocument();
    expect(grid.getByRole('row', { name: 'A' }).elements()).toHaveLength(0);

    await blog.click();
    await expect.element(blog).toHaveAttribute('aria-expanded', 'false');
    expect(grid.getByRole('row', { name: 'B' }).elements()).toHaveLength(0);
    expect(currentView.current.collapsedGroups).toEqual({ '["category"]': ['news', 'blog'] });

    await news.click();
    await expect.element(news).toHaveAttribute('aria-expanded', 'true');
    await expect.element(grid.getByRole('row', { name: 'A' })).toBeInTheDocument();
    expect(currentView.current.collapsedGroups).toEqual({ '["category"]': ['blog'] });

    // The Other group is saved under its stable name rather than the label
    await other.click();
    await expect.element(other).toHaveAttribute('aria-expanded', 'false');
    expect(grid.getByRole('row', { name: 'C' }).elements()).toHaveLength(0);
    expect(currentView.current.collapsedGroups).toEqual({
      '["category"]': ['blog', OTHER_GROUP_NAME],
    });
  });

  test('starts the groups collapsed with the `collapsed` option, remembering expanded ones', async () => {
    setEntries([
      createMockEntry({
        folder: 'content/photos',
        slug: 'a',
        content: { _default: { title: 'A', case: 'one' } },
      }),
      createMockEntry({
        folder: 'content/photos',
        slug: 'b',
        content: { _default: { title: 'B', case: 'two' } },
      }),
    ]);
    window.location.hash = '#/collections/photos';
    entryListSettings.current = {
      photos: { type: 'list', group: { field: 'case' }, expandedGroups: { '["case"]': ['two'] } },
    };
    selectedCollection.current = getCollection('photos');

    await render(EntryList, {});

    const grid = page.getByRole('grid', { name: 'Entries' });
    const one = grid.getByRole('button', { name: 'one' });
    const two = grid.getByRole('button', { name: 'two' });

    // A group is collapsed unless the user has expanded it
    await expect.element(one).toHaveAttribute('aria-expanded', 'false');
    await expect.element(two).toHaveAttribute('aria-expanded', 'true');
    await expect.element(grid.getByRole('row', { name: 'B' })).toBeInTheDocument();
    expect(grid.getByRole('row', { name: 'A' }).elements()).toHaveLength(0);

    await one.click();
    await expect.element(one).toHaveAttribute('aria-expanded', 'true');
    await expect.element(grid.getByRole('row', { name: 'A' })).toBeInTheDocument();
    expect(currentView.current.expandedGroups).toEqual({ '["case"]': ['two', 'one'] });
    expect(currentView.current.collapsedGroups).toBeUndefined();

    await two.click();
    await expect.element(two).toHaveAttribute('aria-expanded', 'false');
    expect(currentView.current.expandedGroups).toEqual({ '["case"]': ['one'] });
  });

  describe('drafts only kept in this browser', () => {
    /**
     * Store the backup of a new entry and one of edits to an existing entry.
     */
    const storeBackups = () => {
      const base = { collectionName: 'posts', cmsConfigVersion: cmsConfigVersion.current };

      vi.mocked(getBackups).mockResolvedValue(
        /** @type {any} */ ([
          {
            ...base,
            slug: '?_draft=abc',
            timestamp: new Date(2026, 11, 2),
            currentValues: { _default: { title: 'Summer Trip' } },
          },
          {
            ...base,
            slug: 'hello',
            timestamp: new Date(2026, 11, 1),
            currentValues: { _default: { title: 'Hello Again' } },
          },
        ]),
      );
      setEntries([createMockEntry({ slug: 'hello', content: { _default: { title: 'Hello' } } })]);
    };

    const grid = page.getByRole('grid', { name: 'Entries' });
    const drafts = grid.getByRole('rowgroup', { name: 'Unsaved Drafts' });

    test('lists them above the entries, and opens one', async () => {
      storeBackups();
      selectCollection();

      await render(EntryList, {});

      const trip = drafts.getByRole('row', { name: 'Summer Trip' });

      await expect.element(trip).toHaveAttribute('aria-rowindex', '1');
      await expect
        .element(drafts.getByRole('row', { name: 'Hello Again' }))
        .toHaveAttribute('aria-rowindex', '2');
      await expect
        .element(
          grid
            .getByRole('rowgroup', { name: 'Saved Entries' })
            .getByRole('row', { name: 'Hello', exact: true }),
        )
        .toHaveAttribute('aria-rowindex', '3');
      await expect.element(grid).toHaveAttribute('aria-rowcount', '3');
      await expect.element(trip).toMatchTextContent(/^\s*Summer Trip\s+Not Saved/);
      // Only the entries in the repository can be selected
      expect(drafts.getByRole('checkbox').elements()).toHaveLength(0);

      await trip.click();
      await expect.poll(() => window.location.hash).toBe('#/collections/posts/new');
      expect(window.history.state).toMatchObject({ draftId: 'abc' });
    });

    test('leaves the other columns of the table view empty', async () => {
      storeBackups();
      env.isSmallScreen = false;
      selectCollection({ type: 'table' });

      await render(EntryList, {});

      const trip = drafts.getByRole('row', { name: 'Summer Trip' });

      await expect.element(trip).toHaveAttribute('aria-rowindex', '2');
      await expect
        .element(/** @type {any} */ (trip.element().querySelector('[data-key="category"]')))
        .toHaveTextContent('');
    });

    test('shows the title in the first column of a table without the summary', async () => {
      vi.mocked(getBackups).mockResolvedValue(
        /** @type {any} */ ([
          {
            collectionName: 'events',
            slug: '?_draft=abc',
            timestamp: new Date(),
            currentValues: { _default: { title: 'Summer Trip' } },
          },
        ]),
      );
      setEntries([]);
      entryListSettings.current = { events: { type: 'table' } };
      selectedCollection.current = getCollection('events');

      await render(EntryList, {});
      await expect
        .element(drafts.getByRole('row', { name: 'Summer Trip' }).getByText('Summer Trip'))
        .toBeVisible();
    });

    test('leaves out the cells of a small screen and a collection without thumbnails', async () => {
      env.isSmallScreen = true;
      vi.mocked(getBackups).mockResolvedValue(
        /** @type {any} */ ([
          {
            collectionName: 'notes',
            cmsConfigVersion: cmsConfigVersion.current,
            slug: '?_draft=abc',
            timestamp: new Date(),
            currentValues: {},
          },
        ]),
      );
      setEntries([]);
      selectedCollection.current = getCollection('notes');

      await render(EntryList, {});

      // A draft is listed even if there’s no entry yet
      const untitled = drafts.getByRole('row', { name: 'Untitled' });

      await expect.element(untitled).toBeVisible();
      expect(untitled.element().querySelector('.checkbox, .image')).toBeNull();
    });

    test('discards one with the keyboard, after asking', async () => {
      storeBackups();
      selectCollection();

      await render(EntryList, {});

      const button = drafts.getByRole('button', {
        name: 'Discard Draft “\u2068Summer Trip\u2069”',
      });

      await expect.element(button).toBeVisible();
      /** @type {HTMLElement} */ (button.element()).focus();
      // Moving to another row isn’t held back
      await userEvent.keyboard('{Shift}');
      await userEvent.keyboard('{Enter}');

      const dialog = page.getByRole('alertdialog', { name: 'Discard Draft' });

      await expect.element(dialog).toMatchTextContent(/“\u2068Summer Trip\u2069”/);
      // The row isn’t opened
      expect(window.location.hash).toBe('#/collections/posts');

      await dialog.getByRole('button', { name: 'Discard' }).click();
      await expect
        .poll(() => vi.mocked(deleteBackup).mock.calls)
        .toEqual([['posts', '?_draft=abc']]);
      await expect.poll(() => backupToastState.current.deleted).toBe(true);
    });

    test('tells when the filter leaves no entry besides them', async () => {
      storeBackups();
      selectCollection({ type: 'list', filters: [{ field: 'title', pattern: 'nothing' }] });

      await render(EntryList, {});

      const message = grid.getByRole('columnheader', { name: 'No entries found.' });

      await expect.element(drafts.getByRole('row', { name: 'Summer Trip' })).toBeVisible();
      await expect.element(message).toBeVisible();

      // Not for a collection without any entry, which has nothing to filter
      setEntries([]);
      await expect.element(message).not.toBeInTheDocument();
      await expect.element(drafts.getByRole('row', { name: 'Summer Trip' })).toBeVisible();
    });

    test('hides them while the entries are edited in bulk', async () => {
      storeBackups();
      selectCollection();

      await render(EntryList, {});
      await expect.element(drafts).toBeInTheDocument();

      setBulkEditMode(true);
      await expect.element(drafts).not.toBeInTheDocument();
    });
  });

  describe('with pagination', () => {
    /**
     * Make entries of the paginated collection.
     * @param {string[]} titles Titles.
     * @param {(title: string) => string} [getCategory] Get the category of an entry.
     * @returns {any[]} Entries.
     */
    const makeEntries = (titles, getCategory = () => 'x') =>
      titles.map((title) =>
        createMockEntry({
          slug: title,
          folder: 'content/logs',
          content: { _default: { title, category: getCategory(title) } },
        }),
      );

    /**
     * Select the paginated collection, sorted by title.
     * @param {any} [view] View settings.
     */
    const selectLogs = (view = {}) => {
      entryListSettings.current = {
        logs: { sort: { key: 'title', order: 'ascending' }, ...view },
      };
      selectedCollection.current = getCollection('logs');
    };

    /**
     * Get the titles of the rows of the list.
     * @returns {(string | undefined)[]} Titles.
     */
    const getTitles = () =>
      page
        .getByRole('grid', { name: 'Entries' })
        .getByRole('row')
        .elements()
        .filter((element) => element.getAttribute('aria-rowindex'))
        .map((element) => element.getAttribute('aria-label') ?? undefined);

    /**
     * Find the Next Page button.
     * @returns {ReturnType<typeof page.getByRole>} Locator.
     */
    const next = () => page.getByRole('button', { name: 'Next Page' });

    test('shows a page at a time', async () => {
      setEntries(makeEntries(['a', 'b', 'c', 'd', 'e']));
      selectLogs();

      await render(EntryList, {});

      const grid = page.getByRole('grid', { name: 'Entries' });

      await expect.poll(getTitles).toEqual(['a', 'b']);
      await expect.element(grid).toHaveAttribute('aria-rowcount', '5');
      await expect.element(page.getByText('1–2 of 5')).toBeVisible();

      // Selections are kept across pages
      selectedEntries.current = [allEntries.current[0]];
      await next().click();
      await expect.poll(getTitles).toEqual(['c', 'd']);
      await expect.element(page.getByText('3–4 of 5')).toBeVisible();
      expect(
        grid
          .getByRole('row')
          .elements()
          .map((element) => element.getAttribute('aria-rowindex')),
      ).toEqual(['3', '4']);
      expect(selectedEntries.current).toEqual([allEntries.current[0]]);

      // The page holding the first entry of the current one
      await page.getByRole('combobox', { name: 'Items per Page' }).click();
      await page.getByRole('option', { name: '25 per page' }).click();
      await expect.poll(() => currentView.current.pageSize).toBe(25);
      await expect.poll(getTitles).toEqual(['a', 'b', 'c', 'd', 'e']);
    });

    test('keeps the rows selected when the user returns to a page', async () => {
      setEntries(makeEntries(['a', 'b', 'c']));
      selectLogs();
      await render(EntryList, {});
      await expect.poll(getTitles).toEqual(['a', 'b']);
      selectedEntries.current = allEntries.current.slice(0, 2);

      await next().click();
      await expect.poll(getTitles).toEqual(['c']);
      await page.getByRole('button', { name: 'Previous Page' }).click();
      await expect.poll(getTitles).toEqual(['a', 'b']);

      const row = page.getByRole('row', { name: 'a', exact: true });

      await expect.element(row).toHaveAttribute('aria-selected', 'true');
      // The first press deselects the row
      /** @type {HTMLElement} */ (row.element()).focus();
      await userEvent.keyboard(' ');
      await expect.poll(() => selectedEntries.current).toEqual([allEntries.current[1]]);
      await expect.element(row).toHaveAttribute('aria-selected', 'false');
    });

    test('pins the drafts and the unpublished entries to the first page', async () => {
      setEntries(makeEntries(['b', 'c', 'd']));
      allUnpublishedEntries.current = [
        /** @type {any} */ ({
          ...makeEntries(['new'])[0],
          workflow: {
            status: 'draft',
            collectionName: 'logs',
            pullRequest: { number: 1, branch: 'cms/logs/new' },
          },
        }),
      ];
      selectLogs();

      await render(EntryList, {});

      await expect.poll(getTitles).toEqual(['new', 'b', 'c']);
      await next().click();
      await expect.poll(getTitles).toEqual(['d']);
      expect(page.getByText('Unpublished Entries').elements()).toHaveLength(0);
      expect(page.getByText('Published Entries').elements()).toHaveLength(0);
    });

    test('follows a group that moves to another page', async () => {
      setEntries(makeEntries(['a', 'b', 'c', 'd'], (title) => (title < 'c' ? 'first' : 'second')));
      selectLogs({
        group: { field: 'category' },
        collapsedGroups: { '["category"]': ['second'] },
      });

      await render(EntryList, {});

      // The collapsed group takes no room, so there is one page
      await expect.poll(getTitles).toEqual(['a', 'b']);
      expect(page.getByRole('navigation', { name: 'Pagination' }).elements()).toHaveLength(0);

      // Expanded, it goes to the next page, which is shown
      await page.getByRole('button', { name: 'second' }).click();
      await expect.poll(getTitles).toEqual(['c', 'd']);
    });

    test('lists every entry while bulk editing', async () => {
      setEntries(makeEntries(['a', 'b', 'c']));
      selectLogs();

      await render(EntryList, {});
      await expect.element(page.getByRole('navigation', { name: 'Pagination' })).toBeVisible();

      setBulkEditMode(true);
      await expect
        .poll(() => page.getByRole('navigation', { name: 'Pagination' }).elements().length)
        .toBe(0);
    });
  });

  test('offers to create an entry when there is none', async () => {
    setEntries([]);
    selectCollection();

    await render(EntryList, {});

    await expect.element(page.getByText('This collection has no entries yet.')).toBeVisible();
    await page.getByRole('button', { name: 'Create New Entry' }).click();
    await expect.poll(() => window.location.hash).toBe('#/collections/posts/new');
  });

  test('has the ID the toolbar refers to, once, with entries listed', async () => {
    setEntries([createMockEntry({ slug: 'a', content: { _default: { title: 'A' } } })]);
    selectCollection();

    await render(EntryList, {});

    const grid = page.getByRole('grid', { name: 'Entries' });

    await expect.element(grid).toBeInTheDocument();
    expect(document.querySelectorAll('#entry-list')).toHaveLength(1);
    expect(document.getElementById('entry-list')).toContainElement(grid.element());
  });

  test('reports when the filter matches nothing', async () => {
    setEntries([createMockEntry({ slug: 'a', content: { _default: { title: 'A' } } })]);
    selectCollection({ type: 'list', filters: [{ field: 'title', pattern: 'nothing' }] });

    await render(EntryList, {});
    await expect.element(page.getByText('No entries found.')).toBeVisible();
    // The toolbar, which stays there to reset the filter, refers to the list by this ID
    expect(document.getElementById('entry-list')).toHaveTextContent('No entries found.');
  });

  test('reports a missing collection', async () => {
    selectedCollection.current = undefined;

    await render(EntryList, {});
    await expect.element(page.getByText('Collection not found.')).toBeVisible();
  });

  test('uses the table columns and summary of the folder being browsed', async () => {
    setEntries([
      createMockEntry({
        slug: 'news/launch/index',
        folder: 'content/pages',
        content: { _default: { title: 'Launch', date: '2026-01-02' } },
      }),
    ]);
    entryListSettings.current = {};
    selectedCollection.current = getCollection('pages');
    nestedFilterPath.current = 'news';

    await render(EntryList, {});

    const grid = page.getByRole('grid', { name: 'Entries' });

    await expect.element(grid.getByRole('columnheader', { name: 'Date' })).toBeVisible();
    await expect.element(grid.getByRole('gridcell', { name: '2026-01-02: Launch' })).toBeVisible();

    nestedFilterPath.current = '';
  });
});
