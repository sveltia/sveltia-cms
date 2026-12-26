import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { getFieldsetHolder } from '$lib/services/config/editor/fieldsets';
import { getRawConfigSchema } from '$lib/services/config/schema/loader';
import { dragOnto } from '$lib/test/drag';

import FieldTree from './field-tree.svelte';

vi.mock('$lib/services/config/schema/loader', async (importOriginal) => ({
  ...(await importOriginal()),
  getRawConfigSchema: vi.fn(),
}));

const COMMON_PROPERTIES = {
  name: { type: 'string' },
  label: { type: 'string' },
  widget: { type: 'string' },
  fields: { type: 'array' },
  types: { type: 'array' },
  field: { type: 'object' },
};

/**
 * A schema with the definitions of the field types the tests use.
 */
const SCHEMA = {
  definitions: {
    VisibleField: {
      anyOf: [
        { $ref: '#/definitions/StringField' },
        { $ref: '#/definitions/MarkdownField' },
        { $ref: '#/definitions/SelectField' },
      ],
    },
    StringField: {
      properties: {
        ...COMMON_PROPERTIES,
        widget: { const: 'string' },
        default: { type: 'string' },
      },
    },
    MarkdownField: {
      properties: {
        ...COMMON_PROPERTIES,
        widget: { const: 'markdown' },
        minimal: { type: 'boolean' },
      },
    },
    SelectField: {
      required: ['options'],
      properties: { ...COMMON_PROPERTIES, widget: { const: 'select' }, options: { type: 'array' } },
    },
    ListFieldWithSubField: { properties: { ...COMMON_PROPERTIES, summary: { type: 'string' } } },
    ListFieldWithTypes: { properties: { ...COMMON_PROPERTIES, summary: { type: 'string' } } },
    ObjectFieldWithSubFields: {
      properties: { ...COMMON_PROPERTIES, collapsed: { type: 'boolean' } },
    },
    ListFieldWithSubFields: { properties: { ...COMMON_PROPERTIES, summary: { type: 'string' } } },
    ListFieldWithFieldGroups: {
      properties: { ...COMMON_PROPERTIES, field_groups: {}, summary: { type: 'string' } },
    },
    ObjectFieldWithFieldGroups: {
      properties: { ...COMMON_PROPERTIES, field_groups: {}, collapsed: { type: 'boolean' } },
    },
    VariableFieldType: { properties: { ...COMMON_PROPERTIES, summary: { type: 'string' } } },
    FieldGroup: {
      properties: {
        name: { type: 'string' },
        label: { type: 'string' },
        fields: { type: 'array' },
        hidden: { type: 'boolean' },
      },
    },
  },
};

/**
 * Render the tree.
 * @param {Record<string, any>} [initialHolder] Collection holding the fields.
 * @param {Record<string, any>} [fieldsets] Fieldsets.
 * @returns {Promise<{ holder: Record<string, any>, config: Record<string, any>,
 * onOpenFieldset: import('vitest').Mock }>} The holder and the configuration, deep states the tree
 * edits, and the function called to edit a fieldset.
 */
const renderTree = async (
  initialHolder = {
    name: 'posts',
    fields: [
      { name: 'title', label: 'Title' },
      { name: 'body', widget: 'markdown', default: 'Hello' },
      { name: 'tags', widget: 'list', field: { name: 'tag', widget: 'string' } },
      {
        name: 'blocks',
        widget: 'list',
        types: [
          { name: 'hero', label: 'Hero', widget: 'object', fields: [{ name: 'heading' }] },
          { name: 'quote', widget: 'object' },
        ],
      },
      { name: 'meta', widget: 'object', fields: [{ name: 'desc', widget: 'markdown' }] },
    ],
  },
  fieldsets = undefined,
) => {
  /** @type {Record<string, any>} */
  const config = $state({ ...(fieldsets ? { fieldsets } : {}), collections: [initialHolder] });
  const [holder] = config.collections;
  const onOpenFieldset = vi.fn();

  await render(FieldTree, { holder, config, onOpenFieldset });

  return { holder, config, onOpenFieldset };
};

const tree = page.getByRole('tree', { name: 'Fields' });
const addField = page.getByRole('button', { name: 'Add Field', exact: true });
const addSubfield = page.getByRole('button', { name: 'Add Subfield', exact: true });
const addType = page.getByRole('button', { name: 'Add Variable Type', exact: true });
const moveUp = page.getByRole('button', { name: 'Move Up' });
const moveDown = page.getByRole('button', { name: 'Move Down' });
const deleteButton = page.getByRole('button', { name: 'Delete' });
/**
 * Get a tree item.
 * @param {string} name Accessible name: the label, followed by the field type for a field.
 * @returns {import('vitest/browser').Locator} Locator.
 */
const getItem = (name) => tree.getByRole('treeitem', { name, exact: true });

/**
 * Select a tree item by clicking its own row, as the middle of an expanded item is a child.
 * @param {string} name Accessible name.
 */
const selectItem = async (name) => {
  await expect.element(getItem(name)).toBeInTheDocument();

  const row = /** @type {HTMLElement} */ (getItem(name).element().querySelector(':scope > .row'));

  await userEvent.click(row);
  await expect.element(getItem(name)).toHaveAttribute('aria-selected', 'true');
};

/**
 * Add an item with the dialog.
 * @param {string} title Dialog title.
 * @param {object} args What to enter.
 * @param {string} args.name Name.
 * @param {string} [args.label] Label.
 * @param {string} [args.type] Field type.
 */
const addWithDialog = async (title, { name, label, type }) => {
  const dialog = page.getByRole('dialog', { name: title });

  await dialog.getByRole('textbox', { name: 'Name' }).fill(name);

  if (label) {
    await dialog.getByRole('textbox', { name: 'Label' }).fill(label);
  }

  if (type) {
    await dialog.getByRole('combobox', { name: 'Field Type' }).click();
    await page.getByRole('option', { name: type, exact: true }).click();
  }

  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect.element(dialog).not.toBeInTheDocument();
};

/**
 * Get the names of the items in a list.
 * @param {Record<string, any>[]} list List.
 * @returns {string[]} Names.
 */
const getNames = (list) => list.map((item) => item.name);

describe('FieldTree', () => {
  beforeEach(() => {
    vi.mocked(getRawConfigSchema).mockReturnValue(SCHEMA);
  });

  afterEach(() => {
    vi.mocked(getRawConfigSchema).mockReset();
  });

  test('shows the fields with their types, and the subfields and variable types', async () => {
    await renderTree();

    await expect.element(tree).toBeVisible();

    const items = tree.getByRole('treeitem').elements();

    expect(items.map((item) => /** @type {HTMLElement} */ (item).dataset.label)).toEqual([
      'Title',
      'body',
      'tags',
      'tag',
      'blocks',
      'Hero',
      'heading',
      'quote',
      'meta',
      'desc',
    ]);
    await expect.element(getItem('Title string')).toHaveAttribute('aria-level', '1');
    await expect.element(getItem('body markdown')).toBeVisible();
    await expect.element(getItem('tag string')).toHaveAttribute('aria-level', '2');
    await expect.element(getItem('heading string')).toHaveAttribute('aria-level', '3');
    await expect.element(getItem('desc markdown')).toBeVisible();
    // A variable type has no field type, and its own icon
    await expect.element(getItem('Hero')).toHaveAttribute('aria-expanded', 'true');
    await expect.element(getItem('quote')).not.toHaveAttribute('aria-expanded');
    expect(
      getItem('Hero').element().querySelector(':scope > .row > .icon')?.textContent?.trim(),
    ).toBe('category');
    expect(
      getItem('Title string').element().querySelector(':scope > .row > .icon')?.textContent?.trim(),
    ).toBe('text_fields');
    // The type is read out as part of the name, but only the icon shows it
    expect(
      getComputedStyle(
        /** @type {Element} */ (getItem('Title string').element().querySelector('.type')),
      ).clipPath,
    ).toBe('inset(50%)');
    // Each field type has an icon of its own
    expect(
      getItem('body markdown')
        .element()
        .querySelector(':scope > .row > .icon')
        ?.textContent?.trim(),
    ).toBe('article');

    // Nothing is selected
    await expect.element(addField).toBeEnabled();
    await expect.element(addSubfield).toBeDisabled();
    await expect.element(moveUp).toBeDisabled();
    await expect.element(moveDown).toBeDisabled();
    await expect.element(deleteButton).toBeDisabled();
    expect(page.getByRole('heading').elements()).toHaveLength(0);
  });

  test('says there are no fields', async () => {
    await renderTree({ name: 'posts' });

    await expect.element(page.getByText('There are no fields.')).toBeVisible();
    await expect.element(tree).not.toBeInTheDocument();
  });

  test('shows the settings of the selected field, without adding a type to it', async () => {
    const { holder } = await renderTree();

    await selectItem('Title string');
    await expect.element(page.getByRole('heading', { name: 'Title' })).toBeVisible();

    const typeSelect = page.getByRole('combobox', { name: 'Field Type' });

    await expect.element(typeSelect).toHaveTextContent('string');
    // The options handled by the tree are left out
    await expect.element(page.getByRole('textbox', { name: 'default' })).toBeVisible();
    await expect.element(page.getByRole('textbox', { name: 'widget' })).not.toBeInTheDocument();
    expect(holder.fields[0]).toEqual({ name: 'title', label: 'Title' });

    // Choosing the type it already has doesn’t add it
    await typeSelect.click();
    // Each type is shown with its icon, which isn’t part of its name
    expect(
      page.getByRole('option', { name: 'markdown', exact: true }).element().querySelector('.icon')
        ?.textContent,
    ).toBe('article');
    await page.getByRole('option', { name: 'string', exact: true }).click();
    expect(holder.fields[0]).not.toHaveProperty('widget');

    await page.getByRole('textbox', { name: 'default' }).fill('Untitled');
    expect(holder.fields[0].default).toBe('Untitled');

    // A variable type has no field type
    await selectItem('Hero');
    await expect.element(page.getByRole('heading', { name: 'Hero' })).toBeVisible();
    await expect
      .element(page.getByRole('combobox', { name: 'Field Type' }))
      .not.toBeInTheDocument();
    await expect.element(page.getByRole('textbox', { name: 'summary' })).toBeVisible();

    // A field without a label or name is unnamed
    holder.fields.push({ widget: 'markdown' });
    await selectItem('Unnamed markdown');
    await expect.element(page.getByRole('heading', { name: 'Unnamed' })).toBeVisible();
  });

  test('edits the condition of a field, but not of a variable type', async () => {
    const { holder } = await renderTree();
    const condition = page.getByRole('group', { name: 'condition' });

    await selectItem('body markdown');
    await condition.getByRole('button', { name: 'Add Rule' }).click();
    expect(holder.fields[1].condition).toEqual({ field: '' });

    await selectItem('Hero');
    await expect.element(condition).not.toBeInTheDocument();

    // The single subfield of a List field has one
    await selectItem('tag string');
    await expect.element(condition).toBeVisible();
  });

  test('links a built-in field type to its documentation', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);

    onTestFinished(() => {
      open.mockRestore();
    });

    const { holder } = await renderTree();

    await selectItem('body markdown');

    const help = page.getByRole('button', {
      name: /^Documentation for the .+markdown.+ field type$/,
    });

    await help.click();
    expect(open).toHaveBeenCalledWith(
      'https://sveltiacms.app/docs/fields/markdown',
      '_blank',
      'noopener,noreferrer',
    );

    // A custom type has no page
    holder.fields.push({ name: 'score', widget: 'rating' });
    await selectItem('score rating');
    await expect.element(page.getByRole('heading', { name: 'score' })).toBeVisible();
    await expect.element(help).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('button', { name: /^Documentation for the/ }))
      .not.toBeInTheDocument();
  });

  test('changes the type of the selected field', async () => {
    const { holder } = await renderTree();

    await selectItem('body markdown');

    const typeSelect = page.getByRole('combobox', { name: 'Field Type' });

    await expect.element(typeSelect).toHaveTextContent('markdown');
    await typeSelect.click();
    await page.getByRole('option', { name: 'select', exact: true }).click();

    // The option the new type doesn’t take is removed, and the one it requires added
    await expect
      .poll(() => holder.fields[1])
      .toEqual({
        name: 'body',
        widget: 'select',
        options: [],
      });
    await expect.element(getItem('body select')).toHaveAttribute('aria-selected', 'true');
    await expect
      .element(page.getByRole('combobox', { name: 'Field Type' }))
      .toHaveTextContent('select');
  });

  test('adds a field next to the selected one, or to the top level', async () => {
    const { holder } = await renderTree();

    // Nothing selected: to the top level
    await addField.click();
    await addWithDialog('Add Field', { name: 'date', label: 'Date', type: 'markdown' });
    await expect.poll(() => holder.fields).toHaveLength(6);
    expect(holder.fields[5]).toEqual({ name: 'date', label: 'Date', widget: 'markdown' });
    await expect.element(getItem('Date markdown')).toHaveAttribute('aria-selected', 'true');
    await expect.element(page.getByRole('heading', { name: 'Date' })).toBeVisible();

    // Next to a subfield
    await selectItem('desc markdown');
    await addField.click();
    await addWithDialog('Add Field', { name: 'image' });
    await expect.poll(() => getNames(holder.fields[4].fields)).toEqual(['desc', 'image']);
    expect(holder.fields[4].fields[1]).toEqual({ name: 'image', widget: 'string' });
    await expect.element(getItem('image string')).toHaveAttribute('aria-selected', 'true');

    // Next to a variable type
    await selectItem('quote');
    await addField.click();
    await addWithDialog('Add Variable Type', { name: 'gallery' });
    await expect.poll(() => getNames(holder.fields[3].types)).toEqual(['hero', 'quote', 'gallery']);
    expect(holder.fields[3].types[2]).toEqual({ name: 'gallery', widget: 'object', fields: [] });

    // The single subfield of a List field has no list: to the top level
    await selectItem('tag string');
    await addField.click();
    await addWithDialog('Add Field', { name: 'author' });
    await expect.poll(() => holder.fields).toHaveLength(7);
    expect(holder.fields[6].name).toBe('author');
  });

  test('adds a subfield or variable type to the selected item', async () => {
    const { holder } = await renderTree();

    // An Object field with subfields
    await selectItem('meta object');
    await expect.element(addSubfield).toBeEnabled();
    await addSubfield.click();
    await addWithDialog('Add Field', { name: 'keywords', type: 'select' });
    await expect.poll(() => getNames(holder.fields[4].fields)).toEqual(['desc', 'keywords']);
    expect(holder.fields[4].fields[1]).toEqual({ name: 'keywords', widget: 'select', options: [] });
    await expect.element(getItem('keywords select')).toHaveAttribute('aria-selected', 'true');

    // A List field with variable types
    await selectItem('blocks list');
    await expect.element(addType).toBeEnabled();
    await addType.click();
    await expect.element(page.getByRole('dialog', { name: 'Add Variable Type' })).toBeVisible();
    await expect
      .element(page.getByRole('dialog').getByRole('combobox', { name: 'Field Type' }))
      .not.toBeInTheDocument();
    await addWithDialog('Add Variable Type', { name: 'video', label: 'Video' });
    await expect.poll(() => getNames(holder.fields[3].types)).toEqual(['hero', 'quote', 'video']);
    await expect.element(getItem('Video')).toHaveAttribute('aria-selected', 'true');

    // A variable type, which starts without subfields
    await selectItem('quote');
    await addSubfield.click();
    await addWithDialog('Add Field', { name: 'text' });
    await expect
      .poll(() => holder.fields[3].types[1].fields)
      .toEqual([{ name: 'text', widget: 'string' }]);
    await expect.element(getItem('quote')).toHaveAttribute('aria-expanded', 'true');
    await expect.element(getItem('text string')).toHaveAttribute('aria-selected', 'true');

    // A field that can’t have subfields, or a List field with a single subfield
    await selectItem('body markdown');
    await expect.element(addSubfield).toBeDisabled();
    await selectItem('tags list');
    await expect.element(addSubfield).toBeDisabled();
  });

  test('keeps the dialog open while the name is wrong', async () => {
    const { holder } = await renderTree();

    await addField.click();

    const dialog = page.getByRole('dialog', { name: 'Add Field' });
    const name = dialog.getByRole('textbox', { name: 'Name' });
    const add = dialog.getByRole('button', { name: 'Add', exact: true });

    await add.click();
    await expect.element(dialog.getByRole('alert')).toHaveTextContent('Enter a name.');
    await name.fill('body');
    await expect.element(dialog.getByRole('alert')).toHaveTextContent('This name is already used.');
    await name.fill('cover');
    await add.click();
    await expect.poll(() => holder.fields).toHaveLength(6);
  });

  test('moves the selected item up and down within its list', async () => {
    const { holder } = await renderTree();

    await selectItem('Title string');
    await expect.element(moveUp).toBeDisabled();
    await expect.element(moveDown).toBeEnabled();

    await moveDown.click();
    expect(getNames(holder.fields)).toEqual(['body', 'title', 'tags', 'blocks', 'meta']);
    // The moved item stays selected
    await expect.element(getItem('Title string')).toHaveAttribute('aria-selected', 'true');
    await expect.element(moveUp).toBeEnabled();

    await moveUp.click();
    expect(getNames(holder.fields)).toEqual(['title', 'body', 'tags', 'blocks', 'meta']);
    await expect.element(moveUp).toBeDisabled();

    // The last item can’t be moved further down
    await selectItem('meta object');
    await expect.element(moveDown).toBeDisabled();

    // A variable type moves within its list
    await selectItem('Hero');
    await moveDown.click();
    expect(getNames(holder.fields[3].types)).toEqual(['quote', 'hero']);
    await expect.element(moveDown).toBeDisabled();

    // The single subfield of a List field has no list
    await selectItem('tag string');
    await expect.element(moveUp).toBeDisabled();
    await expect.element(moveDown).toBeDisabled();
  });

  test('reorders fields and variable types by dragging them within their list', async () => {
    const { holder } = await renderTree();

    await selectItem('Title string');
    // Drop Title after meta, the last field
    dragOnto(getItem('Title string').element(), getItem('meta object').element(), {
      position: 'after',
    });
    await expect
      .poll(() => getNames(holder.fields))
      .toEqual(['body', 'tags', 'blocks', 'meta', 'title']);
    // The dragged item stays selected
    await expect.element(getItem('Title string')).toHaveAttribute('aria-selected', 'true');
    await expect.element(moveDown).toBeDisabled();

    // A variable type moves within its list, but not into another one
    dragOnto(getItem('quote').element(), getItem('Hero').element());
    await expect.poll(() => getNames(holder.fields[2].types)).toEqual(['quote', 'hero']);
    dragOnto(getItem('heading string').element(), getItem('desc markdown').element());
    expect(getNames(holder.fields[3].fields)).toEqual(['desc']);
    expect(getNames(holder.fields[2].types[1].fields)).toEqual(['heading']);

    // The single subfield of a List field can’t be dragged, nor does it drag the List field
    expect(getItem('tag string').element().getAttribute('draggable')).not.toBe('true');
    dragOnto(getItem('tag string').element(), getItem('Title string').element(), {
      position: 'after',
    });
    expect(getNames(holder.fields)).toEqual(['body', 'tags', 'blocks', 'meta', 'title']);
    expect(getItem('Hero').element().getAttribute('draggable')).toBe('true');
  });

  test('deletes the selected item once confirmed', async () => {
    const { holder } = await renderTree();

    await selectItem('body markdown');
    await deleteButton.click();

    const dialog = page.getByRole('alertdialog', { name: 'Delete' });

    await expect
      .element(dialog)
      .toMatchTextContent(
        'Delete “\u2068body\u2069”? Values entered in it are kept in the content files unless you choose to remove them when saving.',
      );
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(holder.fields).toHaveLength(5);

    await deleteButton.click();
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect.poll(() => getNames(holder.fields)).toEqual(['title', 'tags', 'blocks', 'meta']);
    await expect.element(getItem('body markdown')).not.toBeInTheDocument();
    await expect.element(page.getByRole('heading')).not.toBeInTheDocument();
    await expect.element(deleteButton).toBeDisabled();

    // Deleting the single subfield of a List field makes it a simple list
    await selectItem('tag string');
    await deleteButton.click();
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect.poll(() => holder.fields[1]).toEqual({ name: 'tags', widget: 'list' });
  });

  test('shows the fieldset includes, which can be moved, deleted and opened', async () => {
    const { holder, onOpenFieldset } = await renderTree(
      {
        name: 'posts',
        fields: [
          { include: 'seo' },
          { name: 'title' },
          { name: 'blocks', widget: 'list', types: [{ include: 'missing' }] },
        ],
      },
      { seo: [{ name: 'description' }] },
    );

    const editFieldset = page.getByRole('button', { name: 'Edit Fieldset' });

    await selectItem('seo Fieldset');
    await expect.element(page.getByRole('group', { name: 'condition' })).not.toBeInTheDocument();
    await expect.element(page.getByRole('heading', { name: 'seo' })).toBeVisible();
    await expect.element(page.getByText(/^The fields of this fieldset are defined/)).toBeVisible();
    await expect.element(page.getByRole('combobox')).not.toBeInTheDocument();
    await expect.element(page.getByRole('textbox')).not.toBeInTheDocument();
    await expect.element(addSubfield).toBeDisabled();
    await editFieldset.click();
    expect(onOpenFieldset).toHaveBeenCalledExactlyOnceWith('seo');

    await moveDown.click();
    await expect
      .poll(() => holder.fields.slice(0, 2))
      .toEqual([{ name: 'title' }, { include: 'seo' }]);

    // One in a list of variable types is no different, but there’s nothing to open if the fieldset
    // doesn’t exist
    await selectItem('missing Fieldset');
    await expect.element(page.getByText('This fieldset is not defined.')).toBeVisible();
    await expect.element(addSubfield).toBeDisabled();
    await expect.element(editFieldset).not.toBeInTheDocument();

    await selectItem('seo Fieldset');
    await deleteButton.click();
    await page
      .getByRole('alertdialog', { name: 'Delete' })
      .getByRole('button', { name: 'Delete' })
      .click();
    await expect.poll(() => getNames(holder.fields)).toEqual(['title', 'blocks']);
  });

  test('includes a fieldset in place of a new field or variable type', async () => {
    const { holder } = await renderTree(undefined, {
      seo: [{ name: 'description' }],
      sections: [{ name: 'banner', widget: 'object', fields: [{ name: 'text' }] }],
    });

    await addField.click();

    const dialog = page.getByRole('dialog', { name: 'Add Field' });

    await dialog.getByRole('radio', { name: 'Fieldset' }).click();
    await expect.element(dialog.getByRole('combobox')).toHaveTextContent('seo');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect.poll(() => holder.fields.at(-1)).toEqual({ include: 'seo' });
    await expect.element(getItem('seo Fieldset')).toHaveAttribute('aria-selected', 'true');

    // The names of its fields are taken from now on
    await addField.click();
    await dialog.getByRole('textbox', { name: 'Name' }).fill('description');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect.element(dialog.getByRole('alert')).toHaveTextContent('This name is already used.');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();

    // Only a fieldset holding Object fields can be used in a list of variable types
    await selectItem('blocks list');
    await addType.click();

    const typeDialog = page.getByRole('dialog', { name: 'Add Variable Type' });

    await typeDialog.getByRole('radio', { name: 'Fieldset' }).click();
    await expect.element(typeDialog.getByRole('combobox')).toHaveTextContent('sections');
    await typeDialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect.poll(() => holder.fields[3].types.at(-1)).toEqual({ include: 'sections' });
  });

  test('moves fields to a new fieldset', async () => {
    const { holder, config } = await renderTree();
    const extract = page.getByRole('button', { name: 'Extract to Fieldset' });
    const dialog = page.getByRole('dialog', { name: 'Extract to Fieldset' });
    const submit = dialog.getByRole('button', { name: 'Extract' });

    // Without a selection, the top-level fields are offered, none checked
    await extract.click();
    await expect.poll(() => dialog.getByRole('checkbox').elements()).toHaveLength(5);
    await dialog.getByRole('textbox', { name: 'Name' }).fill('common');
    await submit.click();
    await expect.element(dialog.getByRole('alert')).toHaveTextContent('Select at least one field.');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();

    await selectItem('body markdown');
    await extract.click();
    await expect.element(dialog.getByRole('checkbox', { name: 'body' })).toBeChecked();
    await dialog.getByRole('textbox', { name: 'Name' }).fill('common');
    await dialog.getByRole('checkbox', { name: 'meta' }).click();
    await dialog.getByRole('checkbox', { name: 'tags' }).click();
    await dialog.getByRole('checkbox', { name: 'tags' }).click();
    await submit.click();
    await expect.element(getItem('common Fieldset')).toHaveAttribute('aria-selected', 'true');
    expect(holder.fields[1]).toEqual({ include: 'common' });
    expect(getNames(holder.fields)).toEqual(['title', undefined, 'tags', 'blocks']);
    expect(getNames(config.fieldsets.common)).toEqual(['body', 'meta']);

    // Variable types can be moved as well; `quote` has no subfields
    await selectItem('Hero');
    await extract.click();
    await expect.poll(() => dialog.getByRole('checkbox').elements()).toHaveLength(1);
    await dialog.getByRole('textbox', { name: 'Name' }).fill('blocks');
    await submit.click();
    await expect.poll(() => holder.fields[3].types[0]).toEqual({ include: 'blocks' });
    expect(getNames(config.fieldsets.blocks)).toEqual(['hero']);
  });

  test('takes the default properties of an SEO field into account', async () => {
    const { holder } = await renderTree(
      { name: 'posts', fields: [{ name: 'seo', widget: 'seo' }] },
      {
        meta: [{ name: 'description', widget: 'text' }],
        social: [{ name: 'creator', widget: 'string' }],
      },
    );

    await selectItem('seo seo');
    await addSubfield.click();

    const dialog = page.getByRole('dialog', { name: 'Add Field' });

    // The other fieldset has a field named like one of the properties
    await dialog.getByRole('radio', { name: 'Fieldset' }).click();
    await dialog.getByRole('combobox', { name: 'Fieldset' }).click();
    await expect.poll(() => page.getByRole('option').elements()).toHaveLength(1);
    await page.getByRole('option', { name: 'social' }).click();
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect
      .poll(() => holder.fields[0].fields)
      .toEqual(['title', 'description', { include: 'social' }]);
  });

  test('edits the ordinary fields of an SEO field, not its properties', async () => {
    const { holder, config } = await renderTree({
      name: 'posts',
      fields: [
        {
          name: 'seo',
          widget: 'seo',
          fields: ['title', { name: 'noindex' }, { name: 'creator', widget: 'string' }],
        },
      ],
    });

    await expect.element(getItem('creator string')).toBeInTheDocument();
    await expect.element(getItem('noindex string')).not.toBeInTheDocument();

    // A name one of the properties has is taken
    await selectItem('seo seo');
    await addSubfield.click();

    const addDialog = page.getByRole('dialog', { name: 'Add Field' });

    await addDialog.getByRole('textbox', { name: 'Name' }).fill('title');
    await addDialog.getByRole('button', { name: 'Add' }).click();
    await expect.element(addDialog.getByRole('alert')).toBeVisible();
    await addDialog.getByRole('textbox', { name: 'Name' }).fill('card');
    await addDialog.getByRole('button', { name: 'Add' }).click();
    await expect.poll(() => holder.fields[0].fields.at(-1).name).toBe('card');
    await expect.element(getItem('card string')).toHaveAttribute('aria-selected', 'true');

    // Only the fields can be moved to a fieldset
    await page.getByRole('button', { name: 'Extract to Fieldset' }).click();

    const dialog = page.getByRole('dialog', { name: 'Extract to Fieldset' });

    await expect.poll(() => dialog.getByRole('checkbox').elements()).toHaveLength(2);
    await dialog.getByRole('textbox', { name: 'Name' }).fill('social');
    await dialog.getByRole('checkbox', { name: 'creator' }).click();
    await dialog.getByRole('button', { name: 'Extract' }).click();
    await expect
      .poll(() => holder.fields[0].fields)
      .toEqual(['title', { name: 'noindex' }, { include: 'social' }]);
    expect(getNames(config.fieldsets.social)).toEqual(['creator', 'card']);
  });

  describe('field groups', () => {
    const groupFieldsButton = page.getByRole('button', { name: 'Group Fields' });
    const addGroupButton = page.getByRole('button', { name: 'Add Field Group' });
    const ungroupButton = page.getByRole('button', { name: 'Ungroup Fields' });

    /**
     * A collection whose fields are in two groups.
     * @returns {Record<string, any>} Collection.
     */
    const createGrouped = () => ({
      name: 'posts',
      field_groups: [
        { name: 'content', label: 'Content', fields: [{ name: 'title' }, { name: 'body' }] },
        { name: 'meta', fields: [{ name: 'author' }] },
      ],
    });

    test('shows the groups with their fields, and the settings of a group', async () => {
      await renderTree(createGrouped());

      await expect.element(getItem('Content Field Group')).toHaveAttribute('aria-level', '1');
      await expect.element(getItem('title string')).toHaveAttribute('aria-level', '2');
      await expect.element(getItem('meta Field Group')).toBeVisible();
      expect(
        getItem('meta Field Group')
          .element()
          .querySelector(':scope > .row > .icon')
          ?.textContent?.trim(),
      ).toBe('tab');

      await selectItem('Content Field Group');
      await expect.element(page.getByRole('heading', { name: 'Content' })).toBeVisible();
      // A group has no type, and its fields are in the tree
      await expect
        .element(page.getByRole('combobox', { name: 'Field Type' }))
        .not.toBeInTheDocument();
      await expect.element(page.getByRole('textbox', { name: 'label' })).toHaveValue('Content');
      await expect.element(page.getByRole('textbox', { name: 'fields' })).not.toBeInTheDocument();
      // A group has no subfields
      await expect.element(addSubfield).toBeDisabled();
    });

    test('has nothing to extract from a group without fields', async () => {
      await renderTree({ name: 'posts', field_groups: [{ name: 'meta' }] });

      await selectItem('meta Field Group');
      await expect.element(page.getByRole('heading', { name: 'meta' })).toBeVisible();
      await expect
        .element(page.getByRole('button', { name: 'Extract to Fieldset' }))
        .toBeDisabled();
    });

    test('adds a field to the selected group, with a name unique across the groups', async () => {
      const { holder } = await renderTree(createGrouped());

      await selectItem('meta Field Group');
      await addField.click();

      const dialog = page.getByRole('dialog', { name: 'Add Field' });

      await dialog.getByRole('textbox', { name: 'Name' }).fill('title');
      await dialog.getByRole('button', { name: 'Add', exact: true }).click();
      await expect.element(dialog.getByText('This name is already used.')).toBeVisible();

      await dialog.getByRole('textbox', { name: 'Name' }).fill('date');
      await dialog.getByRole('button', { name: 'Add', exact: true }).click();
      await expect.element(dialog).not.toBeInTheDocument();

      expect(getNames(holder.field_groups[1].fields)).toEqual(['author', 'date']);
      await expect.element(getItem('date string')).toHaveAttribute('aria-selected', 'true');

      // With a field selected, the new one goes next to it, and with nothing selected, to the
      // last group
      await addField.click();
      await addWithDialog('Add Field', { name: 'updated' });
      expect(getNames(holder.field_groups[1].fields)).toEqual(['author', 'date', 'updated']);
    });

    test('offers no fieldset with a field that another group has', async () => {
      await renderTree(createGrouped(), {
        heading: [{ name: 'title' }],
        extra: [{ name: 'rating' }],
      });

      await selectItem('meta Field Group');
      await addField.click();

      const dialog = page.getByRole('dialog', { name: 'Add Field' });

      await dialog.getByRole('radio', { name: 'Fieldset' }).click();
      await expect.element(dialog.getByRole('combobox')).toHaveTextContent('extra');
    });

    test('adds a field to the last group with nothing selected', async () => {
      const grouped = createGrouped();

      // An item that isn’t a group is skipped
      grouped.field_groups.push(null);

      const { holder } = await renderTree(grouped);

      await addField.click();
      await addWithDialog('Add Field', { name: 'date' });
      expect(getNames(holder.field_groups[1].fields)).toEqual(['author', 'date']);
    });

    test('adds a field to an empty list of groups as a plain field', async () => {
      const { holder } = await renderTree({ name: 'posts', field_groups: [] });

      await expect.element(page.getByText('There are no fields.')).toBeVisible();
      await addField.click();
      await addWithDialog('Add Field', { name: 'title' });

      expect(holder).toEqual({ name: 'posts', fields: [{ name: 'title', widget: 'string' }] });
    });

    test('moves a field to another group', async () => {
      const { holder } = await renderTree(createGrouped());

      await selectItem('author string');

      const groupSelect = page.getByRole('combobox', { name: 'Field Group' });

      await expect.element(groupSelect).toHaveTextContent('meta');
      await groupSelect.click();
      await page.getByRole('option', { name: 'Content', exact: true }).click();

      expect(getNames(holder.field_groups[0].fields)).toEqual(['title', 'body', 'author']);
      expect(holder.field_groups[1].fields).toEqual([]);
      await expect.element(getItem('author string')).toHaveAttribute('aria-level', '2');

      // A field in a single group can’t be moved
      holder.field_groups.pop();
      await expect.element(groupSelect).not.toBeInTheDocument();
    });

    test('leaves out the items of the groups list that aren’t groups', async () => {
      const grouped = createGrouped();

      grouped.field_groups.splice(1, 0, null);
      await renderTree(grouped);

      expect(tree.getByRole('treeitem', { name: /Field Group$/ }).elements()).toHaveLength(2);
      await selectItem('author string');

      const groupSelect = page.getByRole('combobox', { name: 'Field Group' });

      await groupSelect.click();
      expect(page.getByRole('option').elements()).toHaveLength(2);
    });

    test('groups the fields, adds a group, and ungroups them', async () => {
      const { holder } = await renderTree({ name: 'posts', fields: [{ name: 'title' }] });

      await expect.element(addGroupButton).not.toBeInTheDocument();
      await expect.element(ungroupButton).not.toBeInTheDocument();
      await groupFieldsButton.click();

      const dialog = page.getByRole('dialog', { name: 'Group Fields' });

      await dialog.getByRole('textbox', { name: 'Name' }).fill('main');
      await dialog.getByRole('textbox', { name: 'Label' }).fill('Main');
      await dialog.getByRole('button', { name: 'Group', exact: true }).click();
      // The dialog keeps its title as it closes
      await expect.element(dialog).not.toBeInTheDocument();
      expect(page.getByRole('dialog', { name: 'Add Field Group' }).elements()).toHaveLength(0);

      expect(holder).toEqual({
        name: 'posts',
        field_groups: [{ name: 'main', label: 'Main', fields: [{ name: 'title' }] }],
      });
      await expect.element(getItem('Main Field Group')).toHaveAttribute('aria-selected', 'true');

      await addGroupButton.click();

      const addDialog = page.getByRole('dialog', { name: 'Add Field Group' });

      await addDialog.getByRole('textbox', { name: 'Name' }).fill('main');
      await addDialog.getByRole('button', { name: 'Add', exact: true }).click();
      await expect.element(addDialog.getByText('This name is already used.')).toBeVisible();
      await addDialog.getByRole('textbox', { name: 'Name' }).fill('meta');
      await addDialog.getByRole('button', { name: 'Add', exact: true }).click();
      await expect.element(addDialog).not.toBeInTheDocument();

      expect(getNames(holder.field_groups)).toEqual(['main', 'meta']);
      await expect.element(getItem('meta Field Group')).toHaveAttribute('aria-selected', 'true');

      await ungroupButton.click();

      const confirm = page.getByRole('alertdialog', { name: 'Ungroup Fields' });

      await expect
        .element(confirm)
        .toMatchTextContent('Take the fields out of their groups? The groups and their options');
      await confirm.getByRole('button', { name: 'Ungroup Fields' }).click();
      await expect.element(confirm).not.toBeInTheDocument();

      expect(holder).toEqual({ name: 'posts', fields: [{ name: 'title' }] });
      await expect.element(getItem('title string')).toHaveAttribute('aria-level', '1');
      await expect.element(groupFieldsButton).toBeVisible();
    });

    test('keeps a selected field when the fields are ungrouped', async () => {
      await renderTree(createGrouped());

      await selectItem('author string');
      await ungroupButton.click();
      await page
        .getByRole('alertdialog', { name: 'Ungroup Fields' })
        .getByRole('button', { name: 'Ungroup Fields' })
        .click();

      await expect.element(getItem('author string')).toHaveAttribute('aria-selected', 'true');
    });

    test('deletes a group with its fields once confirmed', async () => {
      const { holder } = await renderTree(createGrouped());

      await selectItem('Content Field Group');
      await deleteButton.click();

      const confirm = page.getByRole('alertdialog', { name: 'Delete' });

      await expect.element(confirm).toMatchTextContent(/Delete .*Content.* and its fields\?/);
      await confirm.getByRole('button', { name: 'Delete' }).click();
      await expect.element(confirm).not.toBeInTheDocument();

      expect(getNames(holder.field_groups)).toEqual(['meta']);
    });

    test('doesn’t offer groups for the fields of a fieldset', async () => {
      /** @type {Record<string, any>} */
      const config = $state({ fieldsets: { seo: [{ name: 'description' }] } });

      await render(FieldTree, {
        holder: { fields: config.fieldsets.seo },
        config,
        fieldsetName: 'seo',
        onOpenFieldset: vi.fn(),
      });

      await expect.element(getItem('description string')).toBeVisible();
      await expect.element(groupFieldsButton).not.toBeInTheDocument();
    });

    test('extracts the fields of the selected group to a fieldset', async () => {
      const { config, holder } = await renderTree(createGrouped());

      await selectItem('meta Field Group');
      await expect.element(page.getByRole('group', { name: 'condition' })).not.toBeInTheDocument();
      await page.getByRole('button', { name: 'Extract to Fieldset' }).click();

      const dialog = page.getByRole('dialog', { name: 'Extract to Fieldset' });

      await expect.element(dialog.getByRole('checkbox', { name: 'author' })).toBeVisible();
      expect(dialog.getByRole('checkbox').elements()).toHaveLength(1);
      await dialog.getByRole('checkbox', { name: 'author' }).click();
      await dialog.getByRole('textbox', { name: 'Name' }).fill('people');
      await dialog.getByRole('button', { name: 'Extract', exact: true }).click();
      await expect.element(dialog).not.toBeInTheDocument();

      expect(config.fieldsets).toEqual({ people: [{ name: 'author' }] });
      expect(holder.field_groups[1].fields).toEqual([{ include: 'people' }]);
    });
  });

  describe('nested field groups', () => {
    const toolbar = page.getByRole('toolbar', { name: 'Fields' });
    const topGroupButton = toolbar.getByRole('button', { name: 'Group Fields' });

    /**
     * Get a button of the group actions of a nested holder, in the settings.
     * @param {string} holderName Label of the holder.
     * @param {string} name Button name.
     * @returns {import('vitest/browser').Locator} Locator.
     */
    const getNestedButton = (holderName, name) =>
      page.getByRole('group', { name: holderName, exact: true }).getByRole('button', { name });

    /**
     * A collection with an Object field, a List field and a variable type, whose fields can be
     * grouped.
     * @returns {Record<string, any>} Collection.
     */
    const createNested = () => ({
      name: 'posts',
      fields: [
        {
          name: 'meta',
          widget: 'object',
          field_groups: [
            { name: 'seo', fields: [{ name: 'title' }] },
            { name: 'social', fields: [{ name: 'card' }] },
          ],
        },
        { name: 'rows', widget: 'list', fields: [{ name: 'text' }] },
        {
          name: 'blocks',
          widget: 'list',
          types: [{ name: 'hero', widget: 'object', fields: [{ name: 'image' }] }],
        },
      ],
    });

    /**
     * Group the fields of the selected holder, or add a group to it.
     * @param {string} title Dialog title.
     * @param {string} name Group name.
     * @param {string} ok Label of the button submitting the dialog.
     */
    const submitGroup = async (title, name, ok) => {
      const dialog = page.getByRole('dialog', { name: title });

      await dialog.getByRole('textbox', { name: 'Name' }).fill(name);
      await dialog.getByRole('button', { name: ok, exact: true }).click();
      await expect.element(dialog).not.toBeInTheDocument();
    };

    test('shows the groups of a nested field as its children', async () => {
      await renderTree(createNested());

      await expect.element(getItem('meta object')).toHaveAttribute('aria-level', '1');
      await expect.element(getItem('seo Field Group')).toHaveAttribute('aria-level', '2');
      await expect.element(getItem('title string')).toHaveAttribute('aria-level', '3');

      await selectItem('seo Field Group');

      // The settings have the actions of the holder of a selected group
      await expect.element(getNestedButton('meta', 'Add Field Group')).toBeVisible();
      await expect.element(getNestedButton('meta', 'Ungroup Fields')).toBeVisible();
      // And the toolbar keeps those of the top level
      await expect.element(topGroupButton).toBeVisible();
    });

    test('adds a field to the last or the selected group of a nested holder', async () => {
      const { holder } = await renderTree(createNested());
      const [meta] = holder.fields;

      await selectItem('meta object');
      await addSubfield.click();
      await addWithDialog('Add Field', { name: 'date' });

      expect(getNames(meta.field_groups[1].fields)).toEqual(['card', 'date']);
      await expect.element(getItem('date string')).toHaveAttribute('aria-selected', 'true');
      expect(meta).not.toHaveProperty('fields');

      // Add Field adds a sibling, in the same group as the selected field
      await selectItem('title string');
      await addField.click();
      await addWithDialog('Add Field', { name: 'updated' });
      expect(getNames(meta.field_groups[0].fields)).toEqual(['title', 'updated']);

      // So a grouped field gets a sibling rather than a subfield
      await selectItem('meta object');
      await addField.click();
      await addWithDialog('Add Field', { name: 'extra' });
      expect(getNames(holder.fields)).toEqual(['meta', 'rows', 'blocks', 'extra']);

      await selectItem('seo Field Group');
      await addField.click();

      // Names are unique across the groups of the holder
      const dialog = page.getByRole('dialog', { name: 'Add Field' });

      await dialog.getByRole('textbox', { name: 'Name' }).fill('card');
      await dialog.getByRole('button', { name: 'Add', exact: true }).click();
      await expect.element(dialog.getByRole('alert')).toBeVisible();
      await dialog.getByRole('textbox', { name: 'Name' }).fill('slug');
      await dialog.getByRole('button', { name: 'Add', exact: true }).click();
      await expect.element(dialog).not.toBeInTheDocument();

      expect(getNames(meta.field_groups[0].fields)).toEqual(['title', 'updated', 'slug']);
    });

    test('adds a sibling of a grouped field in the group of a top-level one', async () => {
      const nested = createNested();

      const { holder } = await renderTree({
        name: 'posts',
        field_groups: [
          { name: 'main', fields: [nested.fields[0]] },
          { name: 'other', fields: [] },
        ],
      });

      await selectItem('meta object');
      await addField.click();
      await addWithDialog('Add Field', { name: 'date' });

      expect(getNames(holder.field_groups[0].fields)).toEqual(['meta', 'date']);
      expect(holder.field_groups[1].fields).toEqual([]);
    });

    test('opens a collapsed holder as a subfield is added to one of its groups', async () => {
      await renderTree(createNested());

      const holder = getItem('meta object');

      await selectItem('meta object');

      if (holder.element().getAttribute('aria-expanded') === 'true') {
        await userEvent.keyboard('{ArrowLeft}');
      }

      await expect.element(holder).toHaveAttribute('aria-expanded', 'false');
      await addSubfield.click();
      await addWithDialog('Add Field', { name: 'date' });
      await expect.element(holder).toHaveAttribute('aria-expanded', 'true');
      await expect.element(getItem('date string')).toBeVisible();
    });

    test('groups the fields of a List field and a variable type, then ungroups them', async () => {
      const { holder } = await renderTree(createNested());
      const [, rows, blocks] = holder.fields;

      await selectItem('rows list');
      // The top-level actions stay reachable
      await expect.element(topGroupButton).toBeVisible();
      await getNestedButton('rows', 'Group Fields').click();
      await submitGroup('Group Fields', 'main', 'Group');

      expect($state.snapshot(rows)).toEqual({
        name: 'rows',
        widget: 'list',
        field_groups: [{ name: 'main', fields: [{ name: 'text' }] }],
      });
      expect(holder).not.toHaveProperty('field_groups');
      await expect.element(getItem('main Field Group')).toHaveAttribute('aria-selected', 'true');

      await getNestedButton('rows', 'Add Field Group').click();
      await submitGroup('Add Field Group', 'extra', 'Add');
      expect(getNames(rows.field_groups)).toEqual(['main', 'extra']);

      await selectItem('hero');
      await getNestedButton('hero', 'Group Fields').click();
      await submitGroup('Group Fields', 'main', 'Group');
      expect(getNames(blocks.types[0].field_groups)).toEqual(['main']);

      await selectItem('rows list');
      await getNestedButton('rows', 'Ungroup Fields').click();

      const confirm = page.getByRole('alertdialog', { name: 'Ungroup Fields' });

      await confirm.getByRole('button', { name: 'Ungroup Fields' }).click();
      await expect.element(confirm).not.toBeInTheDocument();

      expect(rows).not.toHaveProperty('field_groups');
      expect(getNames(rows.fields)).toEqual(['text']);
    });

    test('groups the top level while a nested holder or group is selected', async () => {
      const { holder } = await renderTree(createNested());

      await selectItem('seo Field Group');
      await topGroupButton.click();
      await submitGroup('Group Fields', 'main', 'Group');

      expect(getNames(holder.field_groups)).toEqual(['main']);
      expect(getNames(holder.field_groups[0].fields)).toEqual(['meta', 'rows', 'blocks']);

      // Ungrouping the top level keeps a selected nested group
      await selectItem('seo Field Group');
      await toolbar.getByRole('button', { name: 'Ungroup Fields' }).click();

      const confirm = page.getByRole('alertdialog', { name: 'Ungroup Fields' });

      await confirm.getByRole('button', { name: 'Ungroup Fields' }).click();
      await expect.element(confirm).not.toBeInTheDocument();
      await expect.element(getItem('seo Field Group')).toHaveAttribute('aria-selected', 'true');

      // While that of its holder clears it
      await getNestedButton('meta', 'Ungroup Fields').click();
      await confirm.getByRole('button', { name: 'Ungroup Fields' }).click();
      await expect.element(confirm).not.toBeInTheDocument();
      expect(getNames(holder.fields[0].fields)).toEqual(['title', 'card']);
    });

    test('moves a field between the groups of its own holder', async () => {
      const { holder } = await renderTree(createNested());
      const [meta] = holder.fields;

      await selectItem('title string');

      const groupSelect = page.getByRole('combobox', { name: 'Field Group' });

      await groupSelect.click();
      await page.getByRole('option', { name: 'social', exact: true }).click();

      expect(meta.field_groups[0].fields).toEqual([]);
      expect(getNames(meta.field_groups[1].fields)).toEqual(['card', 'title']);
    });

    test('deletes a nested group, leaving no empty list in a List field', async () => {
      const nested = createNested();

      nested.fields[1] = {
        name: 'rows',
        widget: 'list',
        field_groups: [{ name: 'only', fields: [{ name: 'text' }] }],
      };

      const { holder } = await renderTree(nested);

      await selectItem('only Field Group');
      await deleteButton.click();

      const confirm = page.getByRole('alertdialog', { name: 'Delete' });

      await confirm.getByRole('button', { name: 'Delete' }).click();
      await expect.element(confirm).not.toBeInTheDocument();

      expect($state.snapshot(holder.fields[1])).toEqual({ name: 'rows', widget: 'list' });
    });

    test('groups the fields of a nested field in a fieldset, not those of the fieldset', async () => {
      /** @type {Record<string, any>} */
      const config = $state({
        fieldsets: { people: [{ name: 'box', widget: 'object', fields: [{ name: 'a' }] }] },
      });

      await render(FieldTree, {
        holder: getFieldsetHolder(config, 'people'),
        config,
        fieldsetName: 'people',
        onOpenFieldset: vi.fn(),
      });
      await expect.element(topGroupButton).not.toBeInTheDocument();
      await selectItem('box object');
      await getNestedButton('box', 'Group Fields').click();
      await submitGroup('Group Fields', 'main', 'Group');

      expect(getNames(config.fieldsets.people[0].field_groups)).toEqual(['main']);
    });
  });
});
