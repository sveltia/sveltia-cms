import { flushSync } from 'svelte';
import { beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { getCollection, selectedCollection } from '$lib/services/contents/collection';
import { selectedEntries } from '$lib/services/contents/collection/entries';
import { nestedFilterPath } from '$lib/services/contents/collection/nested';
import { setBulkEditMode, setReorderMode } from '$lib/services/contents/collection/view';
import { currentView } from '$lib/services/contents/collection/view/settings';
import { env } from '$lib/services/user/env.svelte';
import { allUnpublishedEntries } from '$lib/services/workflow';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { createMockEntry, initTestConfig, setEntries } from '$lib/test/config';

import SecondaryToolbar from './secondary-toolbar.svelte';

describe('SecondaryToolbar', () => {
  beforeAll(async () => {
    await initTestConfig({
      collections: [
        {
          name: 'posts',
          folder: 'content/posts',
          media_folder: 'static/posts',
          public_folder: '/posts',
          fields: [
            { name: 'title', widget: 'string' },
            { name: 'image', widget: 'image' },
            { name: 'draft', widget: 'boolean' },
          ],
          view_filters: [{ label: 'Drafts', field: 'draft', pattern: true }],
          view_groups: [{ label: 'Draft', field: 'draft' }],
        },
        {
          name: 'notes',
          folder: 'content/notes',
          fields: [{ name: 'title', widget: 'string' }],
          table_columns: ['title'],
        },
        {
          name: 'pages',
          folder: 'content/pages',
          fields: [{ name: 'title', widget: 'string' }],
        },
        {
          name: 'books',
          folder: 'content/books',
          fields: [
            { name: 'title', widget: 'string' },
            { name: 'genre', widget: 'select', options: ['fiction', 'poetry'] },
          ],
          view_filters: [{ field: 'genre', label: 'Genre' }],
        },
        {
          name: 'films',
          folder: 'content/films',
          fields: [
            { name: 'title', widget: 'string' },
            { name: 'genre', widget: 'select', options: ['drama', 'comedy'] },
          ],
          view_filters: [
            { label: 'Comedies', field: 'genre', pattern: 'comedy' },
            { field: 'genre', label: 'Genre' },
          ],
        },
        {
          name: 'tags',
          folder: 'content/tags',
          fields: [
            { name: 'title', widget: 'string' },
            { name: 'genre', widget: 'string' },
          ],
          view_filters: [{ field: 'genre', label: 'Genre' }],
        },
        {
          name: 'site',
          folder: 'content/site',
          nested: {
            folders: [
              {
                path: 'news',
                table_columns: ['title'],
                view_groups: [{ label: 'Draft', field: 'draft' }],
              },
            ],
          },
          fields: [
            { name: 'title', widget: 'string' },
            { name: 'draft', widget: 'boolean' },
          ],
        },
        {
          name: 'reports',
          folder: 'content/reports',
          pagination: { per_page: 2 },
          fields: [{ name: 'title', widget: 'string' }],
          view_groups: [{ label: 'Title', field: 'title', collapsed: true }],
        },
        {
          name: 'settings',
          files: [{ name: 'general', file: 'data/general.yml', fields: [{ name: 'x' }] }],
        },
      ],
    });
  });

  beforeEach(() => {
    env.isSmallScreen = false;
    env.isMediumScreen = false;
    env.isLargeScreen = true;
    forkedRepository.current = undefined;
    setReorderMode(false);
    setBulkEditMode(false);
    setEntries([
      createMockEntry({ slug: 'a', content: { _default: { title: 'A', draft: true } } }),
      createMockEntry({ slug: 'b', content: { _default: { title: 'B', draft: false } } }),
    ]);
    selectedCollection.current = getCollection('posts');
  });

  test('offers the list controls for an entry collection', async () => {
    await render(SecondaryToolbar, {});

    const toolbar = page.getByRole('toolbar', { name: 'Entry List' });

    await expect.element(toolbar.getByRole('checkbox', { name: 'Select All' })).toBeVisible();
    await expect.element(toolbar.getByRole('button', { name: 'Sort' })).toBeVisible();
    await expect.element(toolbar.getByRole('button', { name: 'Filter' })).toBeVisible();
    await expect.element(toolbar.getByRole('button', { name: 'Group' })).toBeVisible();
    await expect.element(toolbar.getByRole('radiogroup', { name: 'Switch View' })).toBeVisible();

    const media = toolbar.getByRole('button', { name: 'Show Assets' });

    // `aria-controls` is only set once the pane, which it points to, is shown
    await expect.element(media).toHaveAttribute('aria-pressed', 'false');
    await expect.element(media).toHaveAttribute('aria-expanded', 'false');
    await expect.element(media).not.toHaveAttribute('aria-controls');
    await media.click();
    await expect.poll(() => currentView.current.showMedia).toBe(true);

    const hide = toolbar.getByRole('button', { name: 'Hide Assets' });

    await expect.element(hide).toHaveAttribute('aria-expanded', 'true');
    await expect.element(hide).toHaveAttribute('aria-controls', 'collection-assets');
  });

  test('keeps the controls enabled while a filter hides the drafts', async () => {
    setEntries([
      createMockEntry({ slug: 'a', content: { _default: { title: 'A', draft: false } } }),
    ]);
    allUnpublishedEntries.current = [
      /** @type {any} */ ({
        ...createMockEntry({ slug: 'new', content: { _default: { title: 'New', draft: false } } }),
        workflow: {
          status: 'draft',
          collectionName: 'posts',
          pullRequest: { number: 1, branch: 'cms/posts/new' },
        },
      }),
    ];
    // Neither entry is a draft, so the filter hides both of them. The view is set once the
    // collection’s own has been restored
    flushSync();
    currentView.current = { type: 'list', filters: [{ field: 'draft', pattern: true }] };

    try {
      await render(SecondaryToolbar, {});

      const toolbar = page.getByRole('toolbar', { name: 'Entry List' });

      await expect.element(toolbar.getByRole('checkbox', { name: 'Select All' })).toBeDisabled();
      // The never-published draft counts as well, so the filter can still be reset
      await expect.element(toolbar.getByRole('button', { name: 'Filter' })).toBeEnabled();
      await expect.element(toolbar.getByRole('button', { name: 'Sort' })).toBeEnabled();
    } finally {
      allUnpublishedEntries.current = [];
    }
  });

  test('leaves out the selector on a small screen', async () => {
    env.isSmallScreen = true;

    await render(SecondaryToolbar, {});

    expect(page.getByRole('checkbox').elements()).toHaveLength(0);
    expect(page.getByRole('button', { name: 'Show Assets' }).elements()).toHaveLength(0);
  });

  test('is hidden for a file collection, and while reordering', async () => {
    selectedCollection.current = getCollection('settings');

    const files = await render(SecondaryToolbar, {});

    expect(files.container.querySelector('[role="toolbar"]')).toBeNull();
    await files.unmount();

    selectedCollection.current = getCollection('posts');

    const reorder = await render(SecondaryToolbar, {});

    await expect.element(page.getByRole('toolbar')).toBeVisible();
    setReorderMode(true);
    await expect.poll(() => reorder.container.querySelector('[role="toolbar"]')).toBeNull();
  });

  test('is hidden while bulk editing', async () => {
    const { container } = await render(SecondaryToolbar, {});

    await expect.element(page.getByRole('toolbar')).toBeVisible();
    setBulkEditMode(true);
    await expect.poll(() => container.querySelector('[role="toolbar"]')).toBeNull();
    setBulkEditMode(false);
    await expect.element(page.getByRole('toolbar')).toBeVisible();
  });

  test('offers the table view only with columns and the grid view only with thumbnails', async () => {
    /**
     * Get the names of the view buttons.
     * @returns {(string | null)[]} Names.
     */
    const getViewNames = () =>
      page
        .getByRole('radiogroup', { name: 'Switch View' })
        .getByRole('radio')
        .elements()
        .map((el) => el.getAttribute('aria-label'));

    /**
     * Select a collection with an entry, and render the toolbar for it.
     * @param {string} name Collection name.
     * @returns {Promise<any>} Rendered component.
     */
    const renderFor = async (name) => {
      setEntries([
        createMockEntry({
          slug: 'a',
          folder: `content/${name}`,
          content: { _default: { title: 'A' } },
        }),
      ]);
      selectedCollection.current = getCollection(name);
      flushSync();
      currentView.current = {};

      return render(SecondaryToolbar, {});
    };

    // The posts have thumbnails but no columns: the list view is the default
    const posts = await renderFor('posts');

    await expect.poll(getViewNames).toEqual(['List View', 'Grid View']);
    await expect.element(page.getByRole('radio', { name: 'List View' })).toBeChecked();
    await posts.unmount();

    // The notes have columns but no thumbnails: the table view is the default
    const notes = await renderFor('notes');

    await expect.poll(getViewNames).toEqual(['Table View', 'List View']);
    await expect.element(page.getByRole('radio', { name: 'Table View' })).toBeChecked();
    await notes.unmount();

    // The pages have neither, so there is no view to switch to
    const { container } = await renderFor('pages');

    await expect.element(page.getByRole('toolbar')).toBeVisible();
    expect(page.getByRole('radiogroup', { name: 'Switch View' }).elements()).toHaveLength(0);
    expect(container.querySelector('.wrapper')).not.toBeNull();
  });

  /**
   * Select a collection with two entries of different genres, and render the toolbar for it.
   * @param {string} name Collection name.
   * @param {[string, string]} genres Genres of the entries.
   * @returns {Promise<void>}
   */
  const renderWithGenres = async (name, genres) => {
    setEntries(
      genres.map((genre, index) =>
        createMockEntry({
          slug: `${index}`,
          folder: `content/${name}`,
          content: { _default: { title: `${index}`, genre } },
        }),
      ),
    );
    selectedCollection.current = getCollection(name);
    flushSync();
    currentView.current = {};

    await render(SecondaryToolbar, {});
    await page.getByRole('button', { name: 'Filter' }).click();
  };

  test('offers the value filters of a collection without fixed filters', async () => {
    await renderWithGenres('books', ['poetry', 'fiction']);

    const menu = page.getByRole('menu', { name: 'Filtering Options' });

    await expect.element(menu.getByRole('menuitem', { name: 'Clear Filters' })).toBeDisabled();
    // No divider above the first item
    expect(menu.getByRole('separator').elements()).toHaveLength(1);
    await menu.getByRole('menuitem', { name: 'Genre' }).click();
    await page.getByRole('menuitemcheckbox', { name: 'poetry' }).click();
    await expect.poll(() => currentView.current.valueFilters).toEqual({ genre: ['poetry'] });
  });

  test('lists the value filters below the fixed filters', async () => {
    await renderWithGenres('films', ['drama', 'comedy']);

    const menu = page.getByRole('menu', { name: 'Filtering Options' });

    await expect.element(menu.getByRole('menuitemcheckbox', { name: 'Comedies' })).toBeVisible();
    await expect.element(menu.getByRole('menuitem', { name: 'Genre' })).toBeVisible();
    expect(menu.getByRole('separator').elements()).toHaveLength(2);
  });

  test('leaves a menu with only fixed filters as it was', async () => {
    await render(SecondaryToolbar, {});
    await page.getByRole('button', { name: 'Filter' }).click();

    const menu = page.getByRole('menu', { name: 'Filtering Options' });

    await expect.element(menu.getByRole('menuitemcheckbox', { name: 'Drafts' })).toBeVisible();
    expect(menu.getByRole('menuitem').elements()).toHaveLength(0);
    expect(menu.getByRole('separator').elements()).toHaveLength(0);
  });

  test('picks from a long list of values in a dialog, which closes with its collection', async () => {
    setEntries(
      Array.from({ length: 21 }, (_, index) =>
        createMockEntry({
          slug: `${index}`,
          folder: 'content/tags',
          content: { _default: { title: `${index}`, genre: `genre ${index}` } },
        }),
      ),
    );
    selectedCollection.current = getCollection('tags');
    flushSync();
    currentView.current = {};

    await render(SecondaryToolbar, {});

    /** Open the dialog from the Filter menu. */
    const open = async () => {
      await page.getByRole('button', { name: 'Filter' }).click();
      await page.getByRole('menuitem', { name: '\u2068Genre\u2069…' }).click();
    };

    const dialog = page.getByRole('dialog', { name: 'Genre' });

    await open();
    await expect.element(dialog).toBeVisible();
    await dialog.getByRole('option', { name: 'genre 3', exact: true }).click();
    await dialog.getByRole('button', { name: 'OK' }).click();
    await expect.poll(() => currentView.current.valueFilters).toEqual({ genre: ['genre 3'] });
    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(page.getByRole('button', { name: 'Filter' })).toHaveFocus();

    await page.getByRole('button', { name: 'Filter' }).click();
    await page.getByRole('menuitem', { name: '\u2068Genre\u2069 (1)…' }).click();
    await expect.element(dialog).toBeVisible();
    selectedCollection.current = getCollection('books');
    await expect.element(dialog).not.toBeInTheDocument();
    // The page can be used again
    await expect.poll(() => document.body.inert).toBe(false);
    expect(document.querySelector('dialog')).toBeNull();
  });

  test('offers the controls of the folder being browsed', async () => {
    selectedCollection.current = getCollection('site');
    nestedFilterPath.current = '';

    await render(SecondaryToolbar, {});

    const toolbar = page.getByRole('toolbar', { name: 'Entry List' });
    const group = toolbar.getByRole('button', { name: 'Group' });

    await expect.element(toolbar.getByRole('button', { name: 'Sort' })).toBeInTheDocument();
    await expect.element(group).not.toBeInTheDocument();
    await expect
      .element(toolbar.getByRole('radio', { name: 'Table View' }))
      .not.toBeInTheDocument();

    nestedFilterPath.current = 'news';

    await expect.element(group).toBeInTheDocument();
    await expect.element(toolbar.getByRole('radio', { name: 'Table View' })).toBeInTheDocument();

    nestedFilterPath.current = '';
  });

  test('leaves the entries without a row out of Select All', async () => {
    const [listed, unlisted] = ['a', 'b'].map((slug) =>
      createMockEntry({
        slug,
        folder: 'content/posts',
        content: { _default: { title: slug } },
      }),
    );

    // An entry without content isn’t listed
    delete (/** @type {any} */ (unlisted.locales._default).content);
    setEntries([listed, unlisted]);
    selectedCollection.current = getCollection('posts');

    await render(SecondaryToolbar, {});
    await page.getByRole('checkbox', { name: 'Select All' }).click();
    await expect.poll(() => selectedEntries.current).toEqual([listed]);
    await expect.element(page.getByText('1 of 1 selected')).toBeVisible();
    selectedEntries.current = [];
  });

  test('selects a page at a time, offering to select the rest, in a paginated list', async () => {
    setEntries(
      ['a', 'b', 'c'].map((slug) =>
        createMockEntry({
          slug,
          folder: 'content/reports',
          content: { _default: { title: slug } },
        }),
      ),
    );
    selectedCollection.current = getCollection('reports');

    await render(SecondaryToolbar, {});

    const checkbox = page.getByRole('checkbox', { name: 'Select All' });

    await checkbox.click();
    await expect.poll(() => selectedEntries.current.length).toBe(2);
    await expect.element(page.getByText('2 of 3 selected')).toBeVisible();

    await page.getByRole('button', { name: 'Select all 3 entries' }).click();
    await expect.poll(() => selectedEntries.current.length).toBe(3);

    const clear = page.getByRole('button', { name: 'Clear Selection' });

    clear.element().focus();
    await clear.click();
    await expect.poll(() => selectedEntries.current.length).toBe(0);
    // The button is gone, so the focus goes to the checkbox
    await expect.element(checkbox).toHaveFocus();
  });

  test('selects every entry of a paginated list while all the groups are collapsed', async () => {
    setEntries(
      ['a', 'b', 'c'].map((slug) =>
        createMockEntry({
          slug,
          folder: 'content/reports',
          content: { _default: { title: slug } },
        }),
      ),
    );
    selectedCollection.current = getCollection('reports');
    flushSync();
    currentView.current = { ...currentView.current, group: { field: 'title' } };

    await render(SecondaryToolbar, {});

    const checkbox = page.getByRole('checkbox', { name: 'Select All' });

    await expect.element(checkbox).toBeEnabled();
    await checkbox.click();
    await expect.poll(() => selectedEntries.current.length).toBe(3);
    await expect.element(checkbox).toBeChecked();
    await checkbox.click();
    await expect.poll(() => selectedEntries.current.length).toBe(0);
  });
});
