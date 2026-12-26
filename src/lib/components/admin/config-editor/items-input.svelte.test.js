import { afterEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { getRawConfigSchema } from '$lib/services/config/schema/loader';
import { dragOnto } from '$lib/test/drag';

import SchemaForm from './schema-form.svelte';

vi.mock('$lib/services/config/schema/loader', async (importOriginal) => ({
  ...(await importOriginal()),
  getRawConfigSchema: vi.fn(),
}));

/**
 * The shapes of the lists of objects in the configuration schema.
 */
const SCHEMA = {
  definitions: {
    Options: {
      properties: {
        editor: { $ref: '#/definitions/EditorOptions' },
        table_columns: {
          type: 'array',
          items: { anyOf: [{ type: 'string' }, { $ref: '#/definitions/TableColumn' }] },
        },
        folders: { type: 'array', items: { $ref: '#/definitions/NestedFolderOptions' } },
        filters: { type: 'array', items: { $ref: '#/definitions/Filter' } },
        collections: {
          type: 'array',
          items: { anyOf: [{ type: 'string' }, { $ref: '#/definitions/RelationCollection' }] },
        },
        toolbar_menus: { type: 'array', items: { $ref: '#/definitions/ToolbarMenu' } },
      },
    },
    RelationCollection: {
      type: 'object',
      properties: { collection: { type: 'string' }, value_field: { type: 'string' } },
      required: ['collection'],
    },
    ToolbarMenu: {
      type: 'object',
      properties: {
        label: { type: 'string' },
        items: { type: 'array', items: { type: 'string' } },
      },
      required: ['label', 'items'],
    },
    EditorOptions: {
      type: 'object',
      properties: {
        preview_sizes: { type: 'array', items: { $ref: '#/definitions/EditorPreviewSize' } },
      },
    },
    EditorPreviewSize: {
      type: 'object',
      properties: { label: { type: 'string' }, width: { type: 'number' } },
      required: ['label', 'width'],
    },
    TableColumn: {
      type: 'object',
      properties: { field: { type: 'string' }, label: { type: 'string' } },
      required: ['field'],
    },
    NestedFolderOptions: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        summary: { type: 'string' },
        table_columns: {
          type: 'array',
          items: { anyOf: [{ type: 'string' }, { $ref: '#/definitions/TableColumn' }] },
        },
      },
      required: ['path'],
    },
    Filter: {
      type: 'object',
      properties: { field: { type: 'string' }, values: { type: 'array', items: {} } },
      required: ['field', 'values'],
    },
  },
};

/**
 * Render a form of the options.
 * @param {Record<string, any>} target Object to edit, a deep state.
 */
const renderForm = async (target) => {
  vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);
  await render(SchemaForm, { props: { definitionName: 'Options', target } });
};

/**
 * Get the input of an option, which holds those of the lists nested in it too.
 * @param {string} name Option name.
 * @returns {import('vitest/browser').Locator} Group.
 */
const getInput = (name) => page.getByRole('group', { name, exact: true });
/**
 * Get the toolbar of the list of an option.
 * @param {string} name Option name.
 * @returns {import('vitest/browser').Locator} Toolbar.
 */
const getToolbar = (name) => page.getByRole('toolbar', { name, exact: true });

/**
 * Get an item of the list of an option.
 * @param {string} list Option name.
 * @param {string} name Item name.
 * @returns {import('vitest/browser').Locator} Option.
 */
const getItem = (list, name) =>
  page.getByRole('listbox', { name: list, exact: true }).getByRole('option', { name });

/**
 * Get the names listed by an option.
 * @param {string} name Option name.
 * @returns {string[]} Names, without the check mark of the selected one.
 */
const getNames = (name) =>
  page
    .getByRole('listbox', { name, exact: true })
    .getByRole('option')
    .elements()
    .map((element) => /** @type {string} */ (element.textContent).trim().replace(/\s*check$/, ''));

describe('ItemsInput', () => {
  afterEach(() => {
    vi.mocked(getRawConfigSchema).mockReset();
  });

  test('shows the lists without changing anything', async () => {
    const target = $state(
      /** @type {Record<string, any>} */ ({
        table_columns: ['title', { field: 'date', label: 'Published' }],
        folders: [{ path: 'news', table_columns: ['title'] }],
      }),
    );

    const before = JSON.stringify(target);

    await renderForm(target);
    await expect.element(page.getByRole('option').first()).toBeVisible();
    expect(getNames('table_columns')).toEqual(['title', 'Published']);
    expect(getNames('folders')).toEqual(['news']);

    await getItem('table_columns', 'Published').click();
    await expect.element(page.getByRole('textbox', { name: 'field' })).toHaveValue('date');
    await getItem('table_columns', 'title').click();
    await expect.element(page.getByRole('textbox', { name: 'field' })).toHaveValue('title');
    await getItem('folders', 'news').click();
    await expect.element(page.getByRole('textbox', { name: 'summary' })).toBeVisible();

    expect(JSON.stringify(target)).toBe(before);
  });

  test('leaves out a list with an item it can’t show, or that can’t be completed', async () => {
    const target = $state(/** @type {Record<string, any>} */ ({ table_columns: ['title', 1] }));

    await renderForm(target);
    await expect.element(getInput('folders')).toBeVisible();
    expect(getInput('table_columns').elements()).toHaveLength(0);
    expect(getInput('filters').elements()).toHaveLength(0);
    expect(target.table_columns).toEqual(['title', 1]);
  });

  test('adds, edits and deletes items, leaving an emptied list out', async () => {
    const target = $state(/** @type {Record<string, any>} */ ({}));

    await renderForm(target);
    await getToolbar('folders').getByRole('button', { name: 'Add' }).click();

    expect(target.folders).toEqual([{ path: '' }]);
    expect(getNames('folders')).toEqual(['Unnamed']);

    await userEvent.fill(page.getByRole('textbox', { name: 'path' }), 'news');
    await getToolbar('folders').getByRole('button', { name: 'Add' }).click();

    expect(target.folders).toEqual([{ path: 'news' }, { path: '' }]);

    await getToolbar('folders').getByRole('button', { name: 'Delete' }).click();
    await expect.element(page.getByText('Delete “\u2068Unnamed\u2069”?')).toBeVisible();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect.poll(() => target.folders).toEqual([{ path: 'news' }]);

    await getItem('folders', 'news').click();
    await getToolbar('folders').getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect.poll(() => 'folders' in target).toBe(false);
  });

  test('reorders items with the buttons and by dragging, keeping the selection', async () => {
    const target = $state(
      /** @type {Record<string, any>} */ ({ folders: [{ path: 'a' }, { path: 'b' }] }),
    );

    await renderForm(target);

    await getItem('folders', 'a').click();
    await getToolbar('folders').getByRole('button', { name: 'Move Down' }).click();
    expect(target.folders).toEqual([{ path: 'b' }, { path: 'a' }]);
    await expect.element(page.getByRole('textbox', { name: 'path' })).toHaveValue('a');

    dragOnto(getItem('folders', 'a').element(), getItem('folders', 'b').element());
    await expect.poll(() => target.folders).toEqual([{ path: 'a' }, { path: 'b' }]);
    await expect.element(page.getByRole('textbox', { name: 'path' })).toHaveValue('a');
  });

  test('adds a name to a list taking strings, focused, and switches it to an object', async () => {
    const target = $state(/** @type {Record<string, any>} */ ({ table_columns: ['title'] }));

    await renderForm(target);

    const list = getInput('table_columns');

    await getToolbar('table_columns').getByRole('button', { name: 'Add' }).click();
    expect(target.table_columns).toEqual(['title', '']);

    const field = page.getByRole('textbox', { name: 'field' });

    await expect.element(field).toHaveFocus();
    await userEvent.keyboard('date');
    expect(target.table_columns).toEqual(['title', 'date']);
    await expect.element(field).toHaveFocus();

    await list.getByRole('combobox').click();
    await page.getByRole('option', { name: 'Custom' }).click();
    expect(target.table_columns).toEqual(['title', { field: 'date' }]);

    await list.getByRole('combobox').click();
    await page.getByRole('option', { name: 'Default' }).click();
    expect(target.table_columns).toEqual(['title', 'date']);

    // An object with other options can’t be turned back into a name without losing them
    await list.getByRole('combobox').click();
    await page.getByRole('option', { name: 'Custom' }).click();
    await userEvent.fill(page.getByRole('textbox', { name: 'label' }), 'Published');
    expect(target.table_columns).toEqual(['title', { field: 'date', label: 'Published' }]);
    await expect.element(list.getByRole('combobox')).not.toBeInTheDocument();
  });

  test('leaves the options the list of collections replaces out of a Relation field', async () => {
    vi.mocked(getRawConfigSchema).mockReturnValue({
      definitions: {
        ...SCHEMA.definitions,
        RelationField: {
          properties: {
            collection: { type: 'string' },
            file: { type: 'string' },
            collections: SCHEMA.definitions.Options.properties.collections,
          },
        },
      },
    });

    const target = $state(/** @type {Record<string, any>} */ ({ collections: ['posts'] }));

    await render(SchemaForm, { props: { definitionName: 'RelationField', target } });

    await expect.element(getItem('collections', 'posts')).toBeVisible();
    expect(page.getByRole('textbox', { name: 'collection', exact: true }).elements()).toHaveLength(
      0,
    );
    expect(page.getByRole('textbox', { name: 'file' }).elements()).toHaveLength(0);
  });

  test('edits the collections of a Relation field, with names and options', async () => {
    const target = $state(
      /** @type {Record<string, any>} */ ({
        collections: ['posts', { collection: 'pages', value_field: 'title' }],
      }),
    );

    await renderForm(target);
    expect(getNames('collections')).toEqual(['posts', 'pages']);

    await getItem('collections', 'posts').click();
    await userEvent.fill(page.getByRole('textbox', { name: 'collection' }), 'news');
    await getItem('collections', 'pages').click();
    await userEvent.fill(page.getByRole('textbox', { name: 'value_field' }), 'slug');

    expect(target.collections).toEqual(['news', { collection: 'pages', value_field: 'slug' }]);
  });

  test('edits the list of strings of an item, like the buttons of a toolbar menu', async () => {
    const target = $state(/** @type {Record<string, any>} */ ({}));

    await renderForm(target);
    await getToolbar('toolbar_menus').getByRole('button', { name: 'Add' }).click();

    expect(target.toolbar_menus).toEqual([{ label: '' }]);

    await userEvent.fill(page.getByRole('textbox', { name: 'label' }), 'More');
    await userEvent.fill(page.getByRole('textbox', { name: 'items' }), 'bold\nitalic');

    expect(target.toolbar_menus).toEqual([{ label: 'More', items: ['bold', 'italic'] }]);
  });

  test('starts a list in an object that isn’t set, and nests a list in an item', async () => {
    const target = $state(/** @type {Record<string, any>} */ ({ folders: [{ path: 'news' }] }));

    await renderForm(target);
    await page.getByRole('button', { name: 'editor' }).click();
    await getToolbar('preview_sizes').getByRole('button', { name: 'Add' }).click();
    await userEvent.fill(page.getByRole('textbox', { name: 'label' }), 'Phone');

    expect(target.editor).toEqual({ preview_sizes: [{ label: 'Phone', width: 0 }] });

    await getItem('folders', 'news').click();

    // The list of the folder, not the one of the collection
    await getInput('folders')
      .getByRole('toolbar', { name: 'table_columns' })
      .getByRole('button', { name: 'Add' })
      .click();
    await userEvent.keyboard('title');

    expect(target.folders).toEqual([{ path: 'news', table_columns: ['title'] }]);
  });
});
