import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { getRawConfigSchema } from '$lib/services/config/schema/loader';
import { dragOnto } from '$lib/test/drag';

import CollectionList from './collection-list.svelte';

vi.mock('$lib/services/config/schema/loader', async (importOriginal) => ({
  ...(await importOriginal()),
  getRawConfigSchema: vi.fn(),
}));

/**
 * A schema with the definitions of the collection list items.
 */
const SCHEMA = {
  definitions: {
    EntryCollection: { properties: { name: { type: 'string' }, folder: { type: 'string' } } },
    FileCollection: { properties: { name: { type: 'string' } } },
    CollectionFile: { properties: { name: { type: 'string' }, file: { type: 'string' } } },
    CollectionGroup: {
      properties: {
        name: { type: 'string' },
        label: { type: 'string' },
        collections: { type: 'array' },
        singletons: { type: 'array' },
      },
      required: ['name'],
    },
    CollectionIndexFile: { type: 'object', properties: { label: { type: 'string' } } },
  },
};

/**
 * Render the list.
 * @param {Record<string, any>} [initialConfig] Configuration.
 * @returns {Promise<{ config: Record<string, any> }>} The configuration, a deep state the list
 * edits.
 */
const renderList = async (
  initialConfig = {
    collections: [
      { name: 'posts', label: 'Posts', folder: 'content/posts', fields: [] },
      { divider: true },
      { name: 'pages', files: [] },
      {},
    ],
    singletons: [{ name: 'about', file: 'content/about.md', fields: [] }],
  },
) => {
  /** @type {Record<string, any>} */
  const config = $state(initialConfig);

  await render(CollectionList, { config, onOpenFieldset: vi.fn() });

  return { config };
};

const listbox = page.getByRole('listbox', { name: 'Collections' });
const moveUp = page.getByRole('button', { name: 'Move Up' });
const moveDown = page.getByRole('button', { name: 'Move Down' });
const deleteButton = page.getByRole('button', { name: 'Delete' });

/**
 * Get the labels of the options in a group of the list.
 * @param {string} group Group name.
 * @returns {string[]} Labels.
 */
const getOptionLabels = (group) =>
  listbox
    .getByRole('group', { name: group })
    .getByRole('option')
    .elements()
    .map((option) => /** @type {string} */ (option.textContent).trim());

describe('CollectionList', () => {
  beforeEach(() => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);
  });

  afterEach(() => {
    vi.mocked(getRawConfigSchema).mockReset();
  });

  test('lists the collections and singletons, nothing selected', async () => {
    await renderList();

    await expect.element(listbox.getByRole('option', { name: 'Posts' })).toBeVisible();
    expect(getOptionLabels('Collections')).toEqual(['Posts', 'Divider', 'pages', 'Unnamed']);
    expect(getOptionLabels('Singletons')).toEqual(['about']);
    await expect.element(moveUp).toBeDisabled();
    await expect.element(moveDown).toBeDisabled();
    await expect.element(deleteButton).toBeDisabled();
    expect(page.getByRole('heading').elements()).toHaveLength(0);
  });

  test('drops the selection along with the list it’s in', async () => {
    const { config } = await renderList();

    await listbox.getByRole('option', { name: 'about' }).click();
    await expect.element(page.getByRole('heading', { name: 'about' })).toBeVisible();

    delete config.singletons;
    await expect.element(page.getByRole('heading', { name: 'about' })).not.toBeInTheDocument();
    await expect.element(deleteButton).toBeDisabled();
  });

  test('shows the settings of the selected collection, which can be edited', async () => {
    const { config } = await renderList();

    await listbox.getByRole('option', { name: 'Posts' }).click();

    await expect.element(page.getByRole('heading', { name: 'Posts' })).toBeVisible();
    await expect
      .element(page.getByRole('tab', { name: 'Settings' }))
      .toHaveAttribute('aria-selected', 'true');
    await expect.element(page.getByRole('tab', { name: 'Fields' })).toBeVisible();

    const folder = page.getByRole('textbox', { name: 'folder' });

    await expect.element(folder).toHaveValue('content/posts');
    await folder.fill('content/blog');
    expect(config.collections[0].folder).toBe('content/blog');

    await listbox.getByRole('option', { name: 'pages' }).click();
    await expect.element(page.getByRole('heading', { name: 'pages' })).toBeVisible();
    await expect.element(page.getByRole('textbox', { name: 'folder' })).not.toBeInTheDocument();

    await listbox.getByRole('option', { name: 'about' }).click();
    await expect.element(page.getByRole('heading', { name: 'about' })).toBeVisible();
    await expect
      .element(page.getByRole('textbox', { name: 'file' }))
      .toHaveValue('content/about.md');
  });

  test('shows the fields, or the files of a file collection, in a tab of their own', async () => {
    const { config } = await renderList({
      collections: [
        { name: 'posts', label: 'Posts', folder: 'content/posts', fields: [{ name: 'title' }] },
        { name: 'pages', files: [{ name: 'home', label: 'Home', file: 'content/home.md' }] },
      ],
      singletons: [{ name: 'about', file: 'content/about.md' }],
    });

    const settingsTab = page.getByRole('tab', { name: 'Settings' });
    const folder = page.getByRole('textbox', { name: 'folder' });
    const tree = page.getByRole('tree', { name: 'Fields' });

    await listbox.getByRole('option', { name: 'Posts' }).click();
    await expect.element(folder).toBeVisible();
    await expect.element(tree).not.toBeInTheDocument();

    await page.getByRole('tab', { name: 'Fields' }).click();
    await expect
      .element(page.getByRole('tab', { name: 'Fields' }))
      .toHaveAttribute('aria-selected', 'true');
    await expect.element(settingsTab).toHaveAttribute('aria-selected', 'false');
    await expect.element(tree.getByRole('treeitem', { name: 'title string' })).toBeVisible();
    await expect.element(folder).not.toBeInTheDocument();

    // The tree edits the fields of the collection
    await page.getByRole('button', { name: 'Add Field' }).click();

    const dialog = page.getByRole('dialog', { name: 'Add Field' });

    await dialog.getByRole('textbox', { name: 'Name' }).fill('body');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect.poll(() => config.collections[0].fields).toHaveLength(2);
    expect(config.collections[0].fields[1]).toEqual({ name: 'body', widget: 'string' });

    // The tab stays selected for a file collection, which has files instead
    await listbox.getByRole('option', { name: 'pages' }).click();
    await expect.element(page.getByRole('heading', { name: 'pages' })).toBeVisible();
    await expect
      .element(page.getByRole('tab', { name: 'Files' }))
      .toHaveAttribute('aria-selected', 'true');
    await expect.element(page.getByRole('tab', { name: 'Fields' })).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('listbox', { name: 'Files' }).getByRole('option', { name: 'Home' }))
      .toBeVisible();

    await listbox.getByRole('option', { name: 'about' }).click();
    await expect.element(page.getByRole('heading', { name: 'about' })).toBeVisible();
    await expect
      .element(page.getByRole('tab', { name: 'Fields' }))
      .toHaveAttribute('aria-selected', 'true');
    await expect.element(page.getByText('There are no fields.')).toBeVisible();

    await settingsTab.click();
    await expect.element(settingsTab).toHaveAttribute('aria-selected', 'true');
    await expect
      .element(page.getByRole('textbox', { name: 'file' }))
      .toHaveValue('content/about.md');
    await expect.element(page.getByText('There are no fields.')).not.toBeVisible();
  });

  test('has nothing to edit for a divider', async () => {
    await renderList();
    await listbox.getByRole('option', { name: 'Divider' }).click();

    await expect.element(page.getByRole('heading', { name: 'Divider' })).toBeVisible();
    await expect.element(page.getByText('There is nothing to edit here.')).toBeVisible();
  });

  test('moves the selected item up and down within its list', async () => {
    const { config } = await renderList();

    await listbox.getByRole('option', { name: 'Posts' }).click();
    await expect.element(moveUp).toBeDisabled();
    await expect.element(moveDown).toBeEnabled();

    await moveDown.click();
    expect(config.collections.map((/** @type {any} */ item) => item.name)).toEqual([
      undefined,
      'posts',
      'pages',
      undefined,
    ]);
    expect(config.collections[0]).toEqual({ divider: true });
    // The moved item stays selected
    await expect
      .element(listbox.getByRole('option', { name: 'Posts' }))
      .toHaveAttribute('aria-selected', 'true');
    await expect.element(moveUp).toBeEnabled();

    await moveUp.click();
    expect(config.collections[0].name).toBe('posts');
    await expect.element(moveUp).toBeDisabled();

    // The last item can’t be moved further down
    await listbox.getByRole('option', { name: 'Unnamed' }).click();
    await expect.element(moveDown).toBeDisabled();

    // Nor can the only singleton
    await listbox.getByRole('option', { name: 'about' }).click();
    await expect.element(moveUp).toBeDisabled();
    await expect.element(moveDown).toBeDisabled();
  });

  test('reorders the items of a list by dragging them, keeping the selection', async () => {
    const { config } = await renderList();
    const posts = listbox.getByRole('option', { name: 'Posts' });
    const pages = listbox.getByRole('option', { name: 'pages' });
    const about = listbox.getByRole('option', { name: 'about' });

    await pages.click();

    // Drop Posts after pages, which moves pages up
    dragOnto(posts.element(), pages.element(), { position: 'after' });
    await expect
      .poll(() => config.collections.map((/** @type {any} */ item) => item.name))
      .toEqual([undefined, 'pages', 'posts', undefined]);
    await expect.element(pages).toHaveAttribute('aria-selected', 'true');
    await moveUp.click();
    expect(config.collections[0].name).toBe('pages');

    // An item can’t be dropped into the other list
    dragOnto(about.element(), posts.element());
    expect(config.singletons.map((/** @type {any} */ item) => item.name)).toEqual(['about']);

    // Dragging a selected item keeps it selected, and the selection is kept in the other list
    await about.click();
    dragOnto(posts.element(), listbox.getByRole('option', { name: 'pages' }).element());
    await expect
      .poll(() => config.collections.map((/** @type {any} */ item) => item.name))
      .toEqual(['posts', 'pages', undefined, undefined]);
    await expect.element(about).toHaveAttribute('aria-selected', 'true');
  });

  test('deletes a collection once confirmed', async () => {
    const { config } = await renderList();

    await listbox.getByRole('option', { name: 'Posts' }).click();
    await deleteButton.click();

    const dialog = page.getByRole('alertdialog', { name: 'Delete' });

    await expect
      .element(dialog)
      .toMatchTextContent(
        'Delete “\u2068Posts\u2069”? Its content files are kept in the repository.',
      );
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(config.collections).toHaveLength(4);

    await deleteButton.click();
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect.poll(() => config.collections).toHaveLength(3);
    expect(config.collections[0]).toEqual({ divider: true });
    await expect.element(page.getByRole('heading')).not.toBeInTheDocument();
    await expect.element(deleteButton).toBeDisabled();
  });

  test('deletes a divider once confirmed', async () => {
    const { config } = await renderList();

    await listbox.getByRole('option', { name: 'Divider' }).click();
    await deleteButton.click();

    const dialog = page.getByRole('alertdialog', { name: 'Delete' });

    await expect.element(dialog).toMatchTextContent('Delete this divider?');
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect.poll(() => config.collections).toHaveLength(3);
    expect(config.collections.map((/** @type {any} */ item) => item.name)).toEqual([
      'posts',
      'pages',
      undefined,
    ]);
  });

  test('removes the singleton list along with its last item', async () => {
    const { config } = await renderList();

    await listbox.getByRole('option', { name: 'about' }).click();
    await deleteButton.click();

    const dialog = page.getByRole('alertdialog', { name: 'Delete' });

    await expect.element(dialog).toMatchTextContent('Delete “\u2068about\u2069”?');
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect.poll(() => config).not.toHaveProperty('singletons');
    await expect
      .element(listbox.getByRole('group', { name: 'Singletons' }))
      .not.toBeInTheDocument();
  });

  test('adds an entry collection, a file collection and a singleton', async () => {
    const { config } = await renderList({ collections: [] });

    await page.getByRole('button', { name: 'Add' }).click();
    await page.getByRole('menuitem', { name: 'Entry Collection' }).click();

    let dialog = page.getByRole('dialog', { name: 'Add Entry Collection' });

    await dialog.getByRole('textbox', { name: 'Name' }).fill('posts');
    await dialog.getByRole('textbox', { name: 'Label' }).fill('Posts');
    await dialog.getByRole('textbox', { name: 'Folder' }).fill('content/posts');
    await dialog.getByRole('button', { name: 'Add' }).click();

    await expect.poll(() => config.collections).toHaveLength(1);
    expect(config.collections[0]).toEqual({
      name: 'posts',
      label: 'Posts',
      folder: 'content/posts',
      create: true,
      fields: [{ name: 'title', label: 'Title', widget: 'string' }],
    });
    // The new item is selected
    await expect.element(page.getByRole('heading', { name: 'Posts' })).toBeVisible();

    await page.getByRole('button', { name: 'Add' }).click();
    await page.getByRole('menuitem', { name: 'File Collection' }).click();
    dialog = page.getByRole('dialog', { name: 'Add File Collection' });
    await dialog.getByRole('textbox', { name: 'Name' }).fill('pages');
    await dialog.getByRole('textbox', { name: 'File' }).fill('content/home.md');
    await dialog.getByRole('button', { name: 'Add' }).click();

    await expect.poll(() => config.collections).toHaveLength(2);
    expect(config.collections[1].files).toHaveLength(1);
    await expect.element(page.getByRole('heading', { name: 'pages' })).toBeVisible();

    await page.getByRole('button', { name: 'Add' }).click();
    await page.getByRole('menuitem', { name: 'Singleton' }).click();
    dialog = page.getByRole('dialog', { name: 'Add Singleton' });
    await dialog.getByRole('textbox', { name: 'Name' }).fill('about');
    await dialog.getByRole('textbox', { name: 'File' }).fill('content/about.md');
    await dialog.getByRole('button', { name: 'Add' }).click();

    await expect.poll(() => config.singletons).toHaveLength(1);
    expect(config.singletons[0].file).toBe('content/about.md');
    await expect
      .element(
        listbox.getByRole('group', { name: 'Singletons' }).getByRole('option', { name: 'about' }),
      )
      .toHaveAttribute('aria-selected', 'true');
  });

  test('adds a divider to the collections', async () => {
    const { config } = await renderList({});

    await page.getByRole('button', { name: 'Add' }).click();
    await page.getByRole('menuitem', { name: 'Divider' }).click();

    expect(config.collections).toEqual([{ divider: true }]);
    await expect.element(page.getByRole('heading', { name: 'Divider' })).toBeVisible();
  });

  test('edits the fields of the index file, in a tab of its own', async () => {
    const { config } = await renderList({
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          fields: [{ name: 'title' }],
          index_file: { name: '_index' },
        },
        { name: 'docs', folder: 'content/docs', fields: [], index_file: true },
      ],
    });

    const indexTab = page.getByRole('tab', { name: 'Index File' });
    const notice = page.getByText(/^The index file uses the fields of the collection\./);
    const tree = page.getByRole('tree', { name: 'Fields' });

    await listbox.getByRole('option', { name: 'Posts' }).click();
    await indexTab.click();
    await expect.element(notice).toBeVisible();
    // Showing the tab changes nothing
    expect(config.collections[0].index_file).toEqual({ name: '_index' });

    await page.getByRole('button', { name: 'Add Field' }).click();

    const dialog = page.getByRole('dialog', { name: 'Add Field' });

    await dialog.getByRole('textbox', { name: 'Name' }).fill('heading');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect.element(tree.getByRole('treeitem', { name: 'heading string' })).toBeVisible();
    expect(config.collections[0].index_file.fields).toEqual([
      { name: 'heading', widget: 'string' },
    ]);
    expect(config.collections[0].fields).toEqual([{ name: 'title' }]);

    // The last field gone, the option is too, rather than left as an empty list
    await deleteButton.last().click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect.poll(() => config.collections[0].index_file).toEqual({ name: '_index' });
    await expect.element(notice).toBeVisible();

    // Another collection whose index file has no options has no such tab
    await listbox.getByRole('option', { name: 'docs' }).click();
    await expect.element(indexTab).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('tab', { name: 'Settings' }))
      .toHaveAttribute('aria-selected', 'true');
    await expect.element(page.getByRole('textbox', { name: 'folder' })).toBeVisible();
  });

  test('groups the fields of the index file, and drops the option along with the last group', async () => {
    const { config } = await renderList({
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          fields: [{ name: 'title' }],
          index_file: { fields: [{ name: 'heading' }] },
        },
      ],
    });

    await listbox.getByRole('option', { name: 'Posts' }).click();
    await page.getByRole('tab', { name: 'Index File' }).click();
    await page.getByRole('button', { name: 'Group Fields' }).click();

    const dialog = page.getByRole('dialog', { name: 'Group Fields' });

    await dialog.getByRole('textbox', { name: 'Name' }).fill('main');
    await dialog.getByRole('button', { name: 'Group' }).click();
    await expect
      .poll(() => config.collections[0].index_file.field_groups?.[0].fields)
      .toEqual([{ name: 'heading' }]);

    await page.getByRole('button', { name: 'Ungroup Fields' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Ungroup Fields' }).click();
    await expect
      .poll(() => config.collections[0].index_file)
      .toEqual({ fields: [{ name: 'heading' }] });
  });

  test('goes back to the settings as the index file is turned off', async () => {
    const { config } = await renderList({
      collections: [
        { name: 'posts', label: 'Posts', folder: 'content/posts', index_file: { fields: [] } },
      ],
    });

    await listbox.getByRole('option', { name: 'Posts' }).click();
    await page.getByRole('tab', { name: 'Index File' }).click();
    // A list the file has, even an empty one, isn’t described as using the collection’s fields
    await expect
      .element(page.getByRole('tabpanel', { name: 'Index File' }).getByText('There are no fields.'))
      .toBeVisible();

    delete config.collections[0].index_file;
    await expect.element(page.getByRole('tab', { name: 'Index File' })).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('tab', { name: 'Settings' }))
      .toHaveAttribute('aria-selected', 'true');
    await expect.element(page.getByRole('textbox', { name: 'folder' })).toBeVisible();
  });
});

describe('CollectionList with collection groups', () => {
  beforeEach(() => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);
  });

  afterEach(() => {
    vi.mocked(getRawConfigSchema).mockReset();
  });

  /**
   * Render a list with two groups.
   * @returns {Promise<{ config: Record<string, any> }>} Configuration.
   */
  const renderGroups = () =>
    renderList({
      collections: [{ name: 'posts', folder: 'content/posts', fields: [] }],
      collection_groups: [
        {
          name: 'about',
          label: 'About Page',
          collections: [{ name: 'team', folder: 'content/team', fields: [] }],
          singletons: [{ name: 'history', file: 'content/history.md', fields: [] }],
        },
        { name: 'blog' },
      ],
      singletons: [{ name: 'site', file: 'content/site.md', fields: [] }],
    });

  /**
   * Get the option standing for the settings of the first group.
   * @returns {import('vitest/browser').Locator} Option.
   */
  const groupSettings = () =>
    listbox
      .getByRole('group', { name: 'About Page' })
      .getByRole('option', { name: 'Group Settings' });

  /**
   * Choose an item in the Collection Group list.
   * @param {string} name Choice.
   */
  const chooseGroup = async (name) => {
    await page.getByRole('combobox', { name: 'Collection Group' }).click();
    await page.getByRole('option', { name, exact: true }).click();
  };

  /**
   * Add an item with the Add menu.
   * @param {string} name Menu item.
   */
  const openAddMenu = async (name) => {
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('menuitem', { name, exact: true }).click();
  };

  test('lists the groups between the root collections and singletons', async () => {
    await renderGroups();

    await expect.element(listbox).toBeVisible();
    expect(
      listbox
        .getByRole('option')
        .elements()
        .map((option) => /** @type {string} */ (option.textContent).trim()),
    ).toEqual(['posts', 'Group Settings', 'team', 'history', 'Group Settings', 'site']);
    expect(getOptionLabels('About Page')).toEqual(['Group Settings', 'team', 'history']);
    expect(getOptionLabels('blog')).toEqual(['Group Settings']);
  });

  test('edits the settings of a group, and moves it up and down', async () => {
    const { config } = await renderGroups();

    await groupSettings().click();
    await expect.element(page.getByRole('heading', { name: 'About Page' })).toBeVisible();
    await expect.element(moveUp).toBeDisabled();
    await expect.element(moveDown).toBeEnabled();
    await expect.element(page.getByRole('textbox', { name: 'name' })).toHaveValue('about');
    await expect
      .element(page.getByRole('textbox', { name: 'collections' }))
      .not.toBeInTheDocument();

    await page.getByRole('textbox', { name: 'label' }).fill('About');
    expect(config.collection_groups[0].label).toBe('About');
    await expect.element(listbox.getByRole('group', { name: 'About' })).toBeVisible();

    await moveDown.click();
    expect(config.collection_groups.map((/** @type {any} */ g) => g.name)).toEqual([
      'blog',
      'about',
    ]);
    await expect.element(moveDown).toBeDisabled();
    await moveUp.click();
    expect(config.collection_groups[0].name).toBe('about');
  });

  test('reorders groups by dragging their settings', async () => {
    const { config } = await renderGroups();
    const blog = listbox.getByRole('group', { name: 'blog' }).getByRole('option');

    await expect.element(blog).toBeVisible();
    dragOnto(blog.element(), groupSettings().element(), { position: 'before' });
    await expect
      .poll(() => config.collection_groups.map((/** @type {any} */ g) => g.name))
      .toEqual(['blog', 'about']);
  });

  test('adds a group, checking its name', async () => {
    const { config } = await renderGroups();

    await openAddMenu('Collection Group');

    const dialog = page.getByRole('dialog', { name: 'Add Collection Group' });

    await dialog.getByRole('textbox', { name: 'Name' }).fill('about');
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect.element(dialog.getByRole('alert')).toHaveTextContent('This name is already used.');
    await dialog.getByRole('textbox', { name: 'Name' }).fill('docs');
    await dialog.getByRole('button', { name: 'Add' }).click();

    await expect.poll(() => config.collection_groups).toHaveLength(3);
    expect(config.collection_groups[2]).toEqual({ name: 'docs' });
    await expect.element(page.getByRole('heading', { name: 'docs' })).toBeVisible();
  });

  test('adds new items to the selected group', async () => {
    const { config } = await renderGroups();

    await listbox.getByRole('option', { name: 'team' }).click();
    await openAddMenu('Divider');
    expect(config.collection_groups[0].collections[1]).toEqual({ divider: true });

    await listbox.getByRole('group', { name: 'blog' }).getByRole('option').click();
    await openAddMenu('Singleton');

    const dialog = page.getByRole('dialog', { name: 'Add Singleton' });

    await dialog.getByRole('textbox', { name: 'Name' }).fill('intro');
    await dialog.getByRole('textbox', { name: 'File' }).fill('content/intro.md');
    await dialog.getByRole('button', { name: 'Add' }).click();

    await expect.poll(() => config.collection_groups[1].singletons).toHaveLength(1);
    expect(config.singletons).toHaveLength(1);
  });

  test('moves an item between the root and groups, keeping it selected', async () => {
    const { config } = await renderGroups();

    await listbox.getByRole('option', { name: 'posts' }).click();
    await chooseGroup('blog');
    await expect.poll(() => config).not.toHaveProperty('collections');
    expect(config.collection_groups[1].collections.map((/** @type {any} */ c) => c.name)).toEqual([
      'posts',
    ]);
    await expect
      .element(listbox.getByRole('group', { name: 'blog' }).getByRole('option', { name: 'posts' }))
      .toHaveAttribute('aria-selected', 'true');

    await chooseGroup('None');
    await expect.poll(() => config.collections).toHaveLength(1);
    expect(config.collection_groups[1]).toEqual({ name: 'blog' });
  });

  test('reorders and deletes an item within a group', async () => {
    const { config } = await renderGroups();

    await listbox.getByRole('option', { name: 'history' }).click();
    await expect.element(moveUp).toBeDisabled();
    await deleteButton.click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect.poll(() => config.collection_groups[0]).not.toHaveProperty('singletons');
  });

  test('deletes a group along with its items', async () => {
    const { config } = await renderGroups();

    await groupSettings().click();
    await deleteButton.click();

    const dialog = page.getByRole('alertdialog', { name: 'Delete' });

    await expect
      .element(dialog)
      .toMatchTextContent('Delete “\u2068About Page\u2069” and everything in it?');
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect.poll(() => config.collection_groups).toHaveLength(1);
    expect(config.collections).toHaveLength(1);
    await expect.element(deleteButton).toBeDisabled();
  });

  test('ungroups a group, keeping its items', async () => {
    const { config } = await renderGroups();

    await groupSettings().click();
    await page.getByRole('button', { name: 'Ungroup' }).click();
    await page
      .getByRole('alertdialog', { name: 'Ungroup' })
      .getByRole('button', { name: 'Ungroup' })
      .click();

    await expect.poll(() => config.collection_groups).toHaveLength(1);
    expect(config.collections.map((/** @type {any} */ c) => c.name)).toEqual(['posts', 'team']);
    expect(config.singletons.map((/** @type {any} */ c) => c.name)).toEqual(['site', 'history']);
    await expect.element(page.getByRole('heading')).not.toBeInTheDocument();
  });

  test('offers companion files for an entry collection that supports them', async () => {
    const { config } = await renderList();
    const tab = page.getByRole('tab', { name: 'Companion Files' });

    await listbox.getByRole('option', { name: 'pages' }).click();
    await expect.element(tab).not.toBeInTheDocument();

    await listbox.getByRole('option', { name: 'Posts' }).click();
    await tab.click();
    await expect.element(page.getByRole('button', { name: 'Add Companion File' })).toBeEnabled();

    // Not supported, so the tab goes away
    config.collections[0].nested = { depth: 2 };
    await expect.element(tab).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('tab', { name: 'Settings' }))
      .toHaveAttribute('aria-selected', 'true');
  });

  test('keeps the companion files of an unsupported collection to be deleted', async () => {
    await renderList({
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          nested: { depth: 2 },
          fields: [],
          companion_files: [{ name: 'a', path: '{{slug}}/a', fields: [] }],
        },
      ],
    });

    await listbox.getByRole('option', { name: 'Posts' }).click();
    await page.getByRole('tab', { name: 'Companion Files' }).click();
    await expect.element(page.getByText(/can’t be used with/)).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Add Companion File' })).toBeDisabled();
  });
});
