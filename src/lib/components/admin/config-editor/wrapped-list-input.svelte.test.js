import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { getRawConfigSchema } from '$lib/services/config/schema/loader';

import SchemaForm from './schema-form.svelte';

vi.mock('$lib/services/config/schema/loader', async (importOriginal) => ({
  ...(await importOriginal()),
  getRawConfigSchema: vi.fn(),
}));

const text = { type: 'string' };
const value = { $ref: '#/definitions/Value' };
const values = { type: 'array', items: value };

/**
 * The view options and Relation field filters as the generated schema describes them.
 */
const SCHEMA = {
  definitions: {
    Value: { type: ['string', 'number', 'boolean'] },
    ViewFilter: {
      type: 'object',
      properties: { label: text, field: text, eq: value, in: values },
      required: ['field'],
    },
    ViewFilters: {
      type: 'object',
      properties: {
        filters: { type: 'array', items: { $ref: '#/definitions/ViewFilter' } },
        default: text,
      },
      required: ['filters'],
    },
    SortableField: {
      type: 'object',
      properties: { field: text, label: text },
      required: ['field'],
    },
    SortableFields: {
      type: 'object',
      properties: { fields: { type: 'array', items: text } },
      required: ['fields'],
    },
    Collection: {
      properties: {
        view_filters: {
          anyOf: [
            { $ref: '#/definitions/ViewFilters' },
            { type: 'array', items: { $ref: '#/definitions/ViewFilter' } },
          ],
        },
        sortable_fields: {
          anyOf: [
            { $ref: '#/definitions/SortableFields' },
            {
              type: 'array',
              items: { anyOf: [text, { $ref: '#/definitions/SortableField' }] },
            },
          ],
        },
        nested: { $ref: '#/definitions/Nested' },
      },
    },
    Nested: {
      type: 'object',
      properties: { folders: { type: 'array', items: { $ref: '#/definitions/Folder' } } },
    },
    Folder: {
      type: 'object',
      properties: {
        path: text,
        view_filters: {
          anyOf: [
            { $ref: '#/definitions/ViewFilters' },
            { type: 'array', items: { $ref: '#/definitions/ViewFilter' } },
          ],
        },
      },
      required: ['path'],
    },
    CollectionFilter: {
      type: 'object',
      properties: { field: text, value: { anyOf: [{}, { type: 'array', items: {} }] } },
    },
    RelationFieldFilterOptions: {
      type: 'object',
      properties: { field: text, values: { type: 'array', items: {} } },
      required: ['field', 'values'],
    },
    Relation: {
      properties: {
        filters: { type: 'array', items: { $ref: '#/definitions/RelationFieldFilterOptions' } },
      },
    },
  },
};

/**
 * Render the form of an object.
 * @param {string} definitionName Definition of the object.
 * @param {Record<string, any>} initial Object.
 * @returns {Promise<Record<string, any>>} The object, a deep state the form edits.
 */
const renderForm = async (definitionName, initial) => {
  /** @type {Record<string, any>} */
  const target = $state(initial);

  await render(SchemaForm, { props: { definitionName, target } });

  return target;
};

/**
 * Choose an option in a list.
 * @param {string} name Name of the list.
 * @param {string} option Option.
 * @param {number} [index] Which of the lists with the name.
 */
const choose = async (name, option, index = 0) => {
  await page.getByRole('combobox', { name, exact: true }).nth(index).click();
  await page.getByRole('option', { name: option, exact: true }).click();
};

const dialog = page.getByRole('alertdialog', { name: 'Discard Settings' });

describe('view options', () => {
  beforeEach(() => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);
  });

  afterEach(() => {
    vi.mocked(getRawConfigSchema).mockReset();
  });

  test('keeps the type of each value while the form is opened', async () => {
    const initial = {
      view_filters: [{ field: 'year', eq: '2024', in: [2024, '2024', true, '', 1.23456789012] }],
    };

    const target = await renderForm('Collection', initial);

    await page.getByRole('option', { name: 'year' }).click();
    await expect.element(page.getByRole('textbox', { name: 'eq' })).toHaveValue('2024');
    await expect
      .element(page.getByRole('combobox', { name: 'eq', exact: true }))
      .toHaveTextContent('Text');
    await expect.element(page.getByRole('textbox', { name: 'in 2' })).toHaveValue('2024');
    await expect
      .element(page.getByRole('spinbutton', { name: 'in 5' }))
      .toHaveValue('1.23456789012');
    // Let the inputs report what they show
    await new Promise((resolve) => {
      setTimeout(resolve, 100);
    });
    expect(target.view_filters).toEqual(initial.view_filters);
  });

  test('chooses the type of a value', async () => {
    const target = await renderForm('Collection', { view_filters: [{ field: 'year' }] });

    await page.getByRole('option', { name: 'year' }).click();
    await choose('eq', 'Number');
    await page.getByRole('spinbutton', { name: 'eq' }).fill('2024');
    await expect.poll(() => target.view_filters[0].eq).toBe(2024);

    await choose('eq', 'Text');
    await page.getByRole('textbox', { name: 'eq' }).fill('2024');
    expect(target.view_filters[0].eq).toBe('2024');

    await choose('eq', 'true');
    expect(target.view_filters[0].eq).toBe(true);

    await choose('eq', 'Default');
    expect(target.view_filters[0]).toEqual({ field: 'year' });
  });

  test('adds and removes the values of a list, saving only those entered', async () => {
    const target = await renderForm('Collection', { view_filters: [{ field: 'year' }] });
    const add = page.getByRole('button', { name: 'Add Value' });

    await page.getByRole('option', { name: 'year' }).click();
    await add.click();
    expect(target.view_filters[0]).toEqual({ field: 'year' });
    await choose('in 1', 'Text');
    await page.getByRole('textbox', { name: 'in 1' }).fill('a');
    await add.click();
    await choose('in 2', 'false');
    expect(target.view_filters[0].in).toEqual(['a', false]);
    await add.click();
    // A row without a value isn’t saved
    expect(target.view_filters[0].in).toEqual(['a', false]);

    await page.getByRole('button', { name: 'Delete Value' }).first().click();
    expect(target.view_filters[0].in).toEqual([false]);
    await page.getByRole('button', { name: 'Delete Value' }).first().click();
    expect(target.view_filters[0]).toEqual({ field: 'year' });
  });

  test('leaves out the values it can’t show', async () => {
    const target = await renderForm('Collection', {
      view_filters: [{ field: 'year', eq: null, in: [{}] }],
    });

    await page.getByRole('option', { name: 'year' }).click();
    await expect.element(page.getByRole('textbox', { name: 'field' })).toBeVisible();
    await expect.element(page.getByRole('combobox', { name: 'eq' })).not.toBeInTheDocument();
    await expect.element(page.getByRole('button', { name: 'Add Value' })).not.toBeInTheDocument();
    expect(target.view_filters).toEqual([{ field: 'year', eq: null, in: [{}] }]);
  });

  test('switches between a list and an object, carrying the items over', async () => {
    const list = [{ field: 'year' }];
    const target = await renderForm('Collection', { view_filters: list });

    await choose('view_filters', 'Custom');
    expect(target.view_filters).toEqual({ filters: list });
    await expect.element(page.getByRole('textbox', { name: 'default' })).toBeVisible();

    await choose('view_filters', 'List');
    expect(target.view_filters).toEqual(list);
    await expect.element(dialog).not.toBeInTheDocument();
  });

  test('asks before a choice that loses something, and keeps the value if declined', async () => {
    const initial = { filters: [{ field: 'year' }], default: 'recent' };
    const target = await renderForm('Collection', { view_filters: initial });
    const select = page.getByRole('combobox', { name: 'view_filters', exact: true });

    await choose('view_filters', 'List');
    await expect.element(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(select).toHaveTextContent('Custom');
    expect(target.view_filters).toEqual(initial);

    await choose('view_filters', 'List');
    await dialog.getByRole('button', { name: 'Discard' }).click();
    await expect.poll(() => target.view_filters).toEqual([{ field: 'year' }]);

    await choose('view_filters', 'Default');
    await dialog.getByRole('button', { name: 'Discard' }).click();
    await expect.poll(() => target).toEqual({});
  });

  test('stays on a list while it’s empty, and keeps a required list of an object', async () => {
    const target = await renderForm('Collection', {});

    await choose('view_filters', 'List');
    expect(target).toEqual({});
    await page.getByRole('button', { name: 'Add' }).click();
    expect(target.view_filters).toEqual([{ field: '' }]);
    await page.getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect.poll(() => target).toEqual({});
    await expect
      .element(page.getByRole('combobox', { name: 'view_filters', exact: true }))
      .toHaveTextContent('List');

    await choose('view_filters', 'Custom');
    expect(target.view_filters).toEqual({ filters: [] });
    await page.getByRole('button', { name: 'Add' }).click();
    await page.getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect.poll(() => target.view_filters).toEqual({ filters: [] });

    await choose('view_filters', 'Default');
    await expect.poll(() => target).toEqual({});
  });

  test('keeps the sortable field objects a list of names can’t hold, unless confirmed', async () => {
    const initial = ['title', { field: 'date', label: 'Date' }];
    const target = await renderForm('Collection', { sortable_fields: initial });

    await choose('sortable_fields', 'Custom');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    expect(target.sortable_fields).toEqual(initial);

    await choose('sortable_fields', 'Custom');
    await dialog.getByRole('button', { name: 'Discard' }).click();
    await expect.poll(() => target.sortable_fields).toEqual({ fields: ['title', 'date'] });

    await choose('sortable_fields', 'List');
    expect(target.sortable_fields).toEqual(['title', 'date']);
  });

  test('edits the view filters of a folder of nested entries', async () => {
    const target = await renderForm('Collection', {
      nested: { folders: [{ path: 'news', view_filters: [{ field: 'year', eq: '2024' }] }] },
    });

    await page.getByRole('option', { name: 'news' }).click();
    // The first one is the collection’s own
    await choose('view_filters', 'Custom', 1);
    expect(target.nested.folders[0].view_filters).toEqual({
      filters: [{ field: 'year', eq: '2024' }],
    });
  });

  test('edits the values of a collection filter, one or a list', async () => {
    const target = await renderForm('CollectionFilter', { field: 'draft' });
    const add = page.getByRole('button', { name: 'Add Value' });

    await add.click();
    await choose('value 1', 'false');
    expect(target.value).toBe(false);
    await add.click();
    await choose('value 2', 'Text');
    await page.getByRole('textbox', { name: 'value 2' }).fill('a');
    expect(target.value).toEqual([false, 'a']);
  });

  test('keeps the input of a single value while its text is replaced', async () => {
    const target = await renderForm('CollectionFilter', { field: 'status', value: 'draft' });
    const input = page.getByRole('textbox', { name: 'value 1' });

    await input.clear();
    expect(target).toEqual({ field: 'status' });
    await input.fill('published');
    expect(target.value).toBe('published');
  });

  test('keeps the input of a number written with an exponent', async () => {
    const target = await renderForm('CollectionFilter', { field: 'ratio', value: 1 });
    const input = page.getByRole('spinbutton', { name: 'value 1' });

    await input.fill('0.0000001');
    await expect.poll(() => target.value).toBe(1e-7);
    await expect.element(input).toHaveValue('0.0000001');
  });

  test('edits the filters of a Relation field', async () => {
    const target = await renderForm('Relation', {});

    await page.getByRole('button', { name: 'Add' }).click();
    expect(target.filters).toEqual([{ field: '' }]);
    await page.getByRole('textbox', { name: 'field' }).fill('status');
    await page.getByRole('button', { name: 'Add Value' }).click();
    await choose('values 1', 'Text');
    await page.getByRole('textbox', { name: 'values 1' }).fill('{{slug}}');
    expect(target.filters).toEqual([{ field: 'status', values: ['{{slug}}'] }]);
  });
});
