import { parse, stringify } from 'yaml';

import { BASE_CONFIG, expect, GITHUB_CONFIG, test } from '../fixtures/test.js';
import { enableDevMode, openConfigSection } from '../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 */

const CONFIG_PATH = 'static/admin/config.yml';

/**
 * Add an entry collection with the Add menu.
 * @param {Page} page Page.
 * @param {{ name: string, label: string, folder: string }} collection Collection.
 */
const addEntryCollection = async (page, { name, label, folder }) => {
  await page.getByRole('tab', { name: 'Collections' }).click();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Entry Collection' }).click();

  const dialog = page.getByRole('dialog', { name: 'Add Entry Collection' });

  await dialog.getByRole('textbox', { name: 'Name' }).fill(name);
  await dialog.getByRole('textbox', { name: 'Label' }).fill(label);
  await dialog.getByRole('textbox', { name: 'Folder' }).fill(folder);
  await dialog.getByRole('button', { name: 'Add' }).click();
  await expect(dialog).toBeHidden();
};

/**
 * Add a rule on the `title` field to the condition of the selected field.
 * @param {Page} page Page.
 * @param {Locator} rule Group of the rule, which doesn’t exist yet.
 * @param {{ operator: string, value: string }} args Operator and value.
 */
const addTitleRule = async (page, rule, { operator, value }) => {
  await page.getByRole('button', { name: 'Add Rule' }).click();
  await rule.getByRole('combobox', { name: 'Field' }).click();
  await page.getByRole('option', { name: 'title', exact: true }).click();
  await rule.getByRole('combobox', { name: 'Operator' }).click();
  await page.getByRole('option', { name: operator, exact: true }).click();
  await rule.getByRole('textbox', { name: 'Value' }).fill(value);
};

test.describe('fieldsets', () => {
  const configText = stringify(BASE_CONFIG);

  test.use({ config: configText });

  test('moves fields to a fieldset and includes it in a new collection', async ({ cms, page }) => {
    await enableDevMode(page);
    await cms.start({ [CONFIG_PATH]: configText });
    await openConfigSection(page);

    await page.getByRole('tab', { name: 'Collections' }).click();
    await page.getByRole('option', { name: 'Posts' }).click();
    await page.getByRole('tab', { name: 'Fields', exact: true }).click();
    await page.getByRole('treeitem', { name: 'Body text' }).click();
    await page.getByRole('button', { name: 'Extract to Fieldset' }).click();

    const extractDialog = page.getByRole('dialog', { name: 'Extract to Fieldset' });

    await extractDialog.getByRole('textbox', { name: 'Name' }).fill('content');
    await extractDialog.getByRole('button', { name: 'Extract' }).click();
    await expect(page.getByRole('treeitem', { name: 'content Fieldset' })).toBeVisible();

    await addEntryCollection(page, { name: 'news', label: 'News', folder: 'content/news' });
    await page.getByRole('tab', { name: 'Fields', exact: true }).click();
    await page.getByRole('button', { name: 'Add Field', exact: true }).click();

    const addDialog = page.getByRole('dialog', { name: 'Add Field' });

    await addDialog.getByRole('radio', { name: 'Fieldset' }).click();
    await addDialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByRole('treeitem', { name: 'content Fieldset' })).toBeVisible();

    const reloaded = page.waitForEvent('load');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await reloaded;

    const { fieldsets, collections } = parse((await cms.readRepo())[CONFIG_PATH]);

    expect(fieldsets).toEqual({ content: [{ name: 'body', label: 'Body', widget: 'text' }] });
    expect(collections[0].fields).toEqual([
      { name: 'title', label: 'Title' },
      { include: 'content' },
    ]);
    expect(collections[1].fields.at(-1)).toEqual({ include: 'content' });
  });
});

test.describe('field groups of a nested field', () => {
  const configText = stringify({
    ...BASE_CONFIG,
    collections: [
      {
        ...BASE_CONFIG.collections[0],
        fields: [
          { name: 'title', label: 'Title' },
          {
            name: 'meta',
            label: 'Meta',
            widget: 'object',
            fields: [{ name: 'author' }, { name: 'source' }],
          },
        ],
      },
    ],
  });

  test.use({ config: configText });

  test('groups the fields of an Object field and writes them to the file', async ({
    cms,
    page,
  }) => {
    await enableDevMode(page);
    await cms.start({ [CONFIG_PATH]: configText });
    await openConfigSection(page);
    await page.getByRole('tab', { name: 'Collections' }).click();
    await page.getByRole('option', { name: 'Posts' }).click();
    await page.getByRole('tab', { name: 'Fields', exact: true }).click();

    const tree = page.getByRole('tree', { name: 'Fields' });

    // Click the label, as the middle of an open item is its children
    await tree.getByText('Meta', { exact: true }).click();

    const actions = page.getByRole('group', { name: 'Meta', exact: true });

    await actions.getByRole('button', { name: 'Group Fields' }).click();

    let dialog = page.getByRole('dialog', { name: 'Group Fields' });

    await dialog.getByRole('textbox', { name: 'Name' }).fill('main');
    await dialog.getByRole('textbox', { name: 'Label' }).fill('Main');
    await dialog.getByRole('button', { name: 'Group', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(tree.getByRole('treeitem', { name: /Main Field Group/ })).toBeVisible();

    await tree.getByText('Meta', { exact: true }).click();
    await actions.getByRole('button', { name: 'Add Field Group' }).click();
    dialog = page.getByRole('dialog', { name: 'Add Field Group' });
    await dialog.getByRole('textbox', { name: 'Name' }).fill('extra');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dialog).toBeHidden();

    const reloaded = page.waitForEvent('load');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await reloaded;

    const [, meta] = parse((await cms.readRepo())[CONFIG_PATH]).collections[0].fields;

    expect(meta).toEqual({
      name: 'meta',
      label: 'Meta',
      widget: 'object',
      field_groups: [
        { name: 'main', label: 'Main', fields: [{ name: 'author' }, { name: 'source' }] },
        // A new group has no fields yet
        { name: 'extra', fields: [] },
      ],
    });
  });
});

test.describe('test backend', () => {
  const configText = stringify(BASE_CONFIG);

  test.use({ config: configText });

  test.beforeEach(async ({ page }) => {
    await enableDevMode(page);
  });

  test('finds the file, edits the options and collections, and saves the file', async ({
    cms,
    page,
  }) => {
    await cms.start({ [CONFIG_PATH]: configText });
    await openConfigSection(page);

    await expect(page.getByText(/Editing “.static\/admin\/config\.yml.”/)).toBeVisible();

    await page.getByRole('textbox', { name: 'app_title' }).fill('Acme CMS');
    // Nested options, like `slug`, have forms of their own
    await page.getByRole('button', { name: 'slug', exact: true }).click();
    await page.getByRole('combobox', { name: 'encoding' }).click();
    await page.getByRole('option', { name: 'ascii', exact: true }).click();
    await addEntryCollection(page, { name: 'news', label: 'News', folder: 'content/news' });
    await expect(page.getByRole('option', { name: 'News' })).toBeVisible();

    // The page reloads once the file is saved
    const reloaded = page.waitForEvent('load');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await reloaded;

    const saved = parse((await cms.readRepo())[CONFIG_PATH]);

    expect(saved.app_title).toBe('Acme CMS');
    expect(saved.slug).toEqual({ encoding: 'ascii' });
    expect(saved.backend).toEqual(BASE_CONFIG.backend);
    expect(saved.collections.map((/** @type {any} */ { name }) => name)).toEqual(['posts', 'news']);
    expect(saved.collections[1]).toMatchObject({ label: 'News', folder: 'content/news' });
  });

  test('chooses the default template of a collection', async ({ cms, page }) => {
    await cms.start({
      [CONFIG_PATH]: configText,
      '.sveltia/templates/posts/review.json': JSON.stringify({ label: 'Review', content: {} }),
    });
    await openConfigSection(page);

    await page.getByRole('tab', { name: 'Collections' }).click();
    await page.getByRole('option', { name: 'Posts' }).click();
    await page.getByRole('combobox', { name: 'default_template' }).click();
    await page.getByRole('option', { name: 'Review (review)' }).click();

    const reloaded = page.waitForEvent('load');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await reloaded;

    expect(parse((await cms.readRepo())[CONFIG_PATH]).collections[0].default_template).toBe(
      'review',
    );
  });

  test('adds a companion file to a collection', async ({ cms, page }) => {
    await cms.start({ [CONFIG_PATH]: configText });
    await openConfigSection(page);

    await page.getByRole('tab', { name: 'Collections' }).click();
    await page.getByRole('option', { name: 'Posts' }).click();
    await page.getByRole('tab', { name: 'Companion Files' }).click();
    await page.getByRole('button', { name: 'Add Companion File' }).click();

    const dialog = page.getByRole('dialog', { name: 'Add Companion File' });

    await dialog.getByRole('textbox', { name: 'Name' }).fill('details');
    await dialog.getByRole('textbox', { name: 'Label' }).fill('Details');
    await dialog.getByRole('textbox', { name: 'File Path' }).fill('{{slug}}/details');
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect(dialog).toBeHidden();
    // It starts with one field
    await expect(
      page.getByRole('tree', { name: 'Fields' }).getByRole('treeitem', { name: /Title/ }),
    ).toBeVisible();

    const reloaded = page.waitForEvent('load');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await reloaded;

    const text = (await cms.readRepo())[CONFIG_PATH];
    const [posts] = parse(text).collections;

    expect(posts.companion_files).toEqual([
      {
        name: 'details',
        label: 'Details',
        path: '{{slug}}/details',
        fields: [{ name: 'title', label: 'Title', widget: 'string' }],
      },
    ]);
    expect(posts.fields).toEqual(BASE_CONFIG.collections[0].fields);
    expect(text).not.toContain('posts>');
  });

  test('edits the fields of a collection', async ({ cms, page }) => {
    await cms.start({ [CONFIG_PATH]: configText });
    await openConfigSection(page);

    await page.getByRole('tab', { name: 'Collections' }).click();
    await page.getByRole('option', { name: 'Posts' }).click();
    await page.getByRole('tab', { name: 'Fields', exact: true }).click();

    const tree = page.getByRole('tree', { name: 'Fields' });
    const toolbar = page.getByRole('toolbar', { name: 'Fields' });

    // Change the type of the Body field
    await tree.getByRole('treeitem', { name: /Body/ }).click();
    await page.getByRole('combobox', { name: 'Field Type' }).click();
    await page.getByRole('option', { name: 'markdown', exact: true }).click();
    await expect(tree.getByRole('treeitem', { name: /Body/ })).toContainText('markdown');

    // Add an Object field with a subfield
    await page.getByRole('button', { name: 'Add Field' }).click();

    let dialog = page.getByRole('dialog', { name: 'Add Field' });

    await dialog.getByRole('textbox', { name: 'Name' }).fill('meta');
    await dialog.getByRole('textbox', { name: 'Label' }).fill('Meta');
    await dialog.getByRole('combobox', { name: 'Field Type' }).click();
    await page.getByRole('option', { name: 'object', exact: true }).click();
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect(dialog).toBeHidden();

    await page.getByRole('button', { name: 'Add Subfield' }).click();
    dialog = page.getByRole('dialog', { name: 'Add Field' });
    await dialog.getByRole('textbox', { name: 'Name' }).fill('author');
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect(tree.getByRole('treeitem', { name: /author/ })).toBeVisible();

    // Move the Meta field above the Body field, then delete the Title field
    // Click the label, as the middle of an open item is its children
    await tree.getByText('Meta', { exact: true }).click();
    await toolbar.getByRole('button', { name: 'Move Up' }).click();
    await tree.getByRole('treeitem', { name: /Title/ }).click();
    await toolbar.getByRole('button', { name: 'Delete' }).click();
    await page
      .getByRole('alertdialog', { name: 'Delete' })
      .getByRole('button', { name: 'Delete' })
      .click();

    await expect(tree.getByRole('treeitem', { name: /Title/ })).toBeHidden();

    // Add a Select field with its options, one per line
    await tree.getByRole('treeitem', { name: /Body/ }).click();
    await toolbar.getByRole('button', { name: 'Add Field' }).click();
    dialog = page.getByRole('dialog', { name: 'Add Field' });
    await dialog.getByRole('textbox', { name: 'Name' }).fill('category');
    await dialog.getByRole('combobox', { name: 'Field Type' }).click();
    await page.getByRole('option', { name: 'select', exact: true }).click();
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect(dialog).toBeHidden();
    await page.getByRole('textbox', { name: 'options', exact: true }).fill('news\nevents');
    await page.getByRole('textbox', { name: 'options', exact: true }).blur();

    const reloaded = page.waitForEvent('load');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    // The values of the deleted field are offered to be removed from the content as well
    await page
      .getByRole('dialog', { name: 'Update Content' })
      .getByRole('button', { name: 'Save Configuration Only' })
      .click();
    await reloaded;

    const saved = parse((await cms.readRepo())[CONFIG_PATH]);

    expect(saved.collections[0].fields).toEqual([
      {
        name: 'meta',
        label: 'Meta',
        widget: 'object',
        fields: [{ name: 'author', widget: 'string' }],
      },
      { name: 'body', label: 'Body', widget: 'markdown' },
      { name: 'category', widget: 'select', options: ['news', 'events'] },
    ]);
  });

  test('adds a condition with two rules to a field', async ({ cms, page }) => {
    await cms.start({ [CONFIG_PATH]: configText });
    await openConfigSection(page);

    await page.getByRole('tab', { name: 'Collections' }).click();
    await page.getByRole('option', { name: 'Posts' }).click();
    await page.getByRole('tab', { name: 'Fields', exact: true }).click();
    await page
      .getByRole('tree', { name: 'Fields' })
      .getByRole('treeitem', { name: /Body/ })
      .click();

    const condition = page.getByRole('group', { name: 'condition', exact: true });
    const first = condition.getByRole('group', { name: /^Rule .?1.?$/ });
    const second = condition.getByRole('group', { name: /^Rule .?2.?$/ });

    await addTitleRule(page, first, { operator: 'eq', value: 'Hello' });
    await addTitleRule(page, second, { operator: 'ne', value: 'Bye' });
    await condition.getByRole('combobox', { name: 'Combine Rules With' }).click();
    await page.getByRole('option', { name: 'any', exact: true }).click();

    const reloaded = page.waitForEvent('load');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await reloaded;

    expect(parse((await cms.readRepo())[CONFIG_PATH]).collections[0].fields[1].condition).toEqual({
      any: [
        { field: 'title', eq: 'Hello' },
        { field: 'title', ne: 'Bye' },
      ],
    });
  });

  test('edits the properties of an Image field', async ({ cms, page }) => {
    await cms.start({ [CONFIG_PATH]: configText });
    await openConfigSection(page);

    await page.getByRole('tab', { name: 'Collections' }).click();
    await page.getByRole('option', { name: 'Posts' }).click();
    await page.getByRole('tab', { name: 'Fields', exact: true }).click();
    await page.getByRole('button', { name: 'Add Field' }).click();

    const dialog = page.getByRole('dialog', { name: 'Add Field' });

    await dialog.getByRole('textbox', { name: 'Name' }).fill('cover');
    await dialog.getByRole('combobox', { name: 'Field Type' }).click();
    await page.getByRole('option', { name: 'image', exact: true }).click();
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect(dialog).toBeHidden();

    const properties = page.getByRole('group', { name: 'fields', exact: true });

    await properties.getByRole('button', { name: 'Add' }).click();
    await page.getByRole('menuitem', { name: 'alt', exact: true }).click();
    // The selected option has a checkmark
    await expect(properties.getByRole('option')).toHaveText([/src/, /alt/]);
    await properties.getByRole('combobox', { name: 'alt' }).click();
    await page.getByRole('option', { name: 'Custom' }).click();
    await properties.getByRole('combobox', { name: 'use_ai' }).click();
    await page.getByRole('option', { name: 'true', exact: true }).click();

    const reloaded = page.waitForEvent('load');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await reloaded;

    expect(parse((await cms.readRepo())[CONFIG_PATH]).collections[0].fields).toContainEqual({
      name: 'cover',
      widget: 'image',
      fields: ['src', { name: 'alt', use_ai: true }],
    });
  });

  test('edits the properties of an SEO field and a field along with them', async ({
    cms,
    page,
  }) => {
    await cms.start({ [CONFIG_PATH]: configText });
    await openConfigSection(page);

    await page.getByRole('tab', { name: 'Collections' }).click();
    await page.getByRole('option', { name: 'Posts' }).click();
    await page.getByRole('tab', { name: 'Fields', exact: true }).click();
    await page.getByRole('button', { name: 'Add Field' }).click();

    const dialog = page.getByRole('dialog', { name: 'Add Field' });

    await dialog.getByRole('textbox', { name: 'Name' }).fill('seo');
    await dialog.getByRole('combobox', { name: 'Field Type' }).click();
    await page.getByRole('option', { name: 'seo', exact: true }).click();
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect(dialog).toBeHidden();

    const properties = page.getByRole('group', { name: 'fields', exact: true });

    // The default properties are kept
    await properties.getByRole('button', { name: 'Add' }).click();
    await page.getByRole('menuitem', { name: 'noindex', exact: true }).click();
    await expect(properties.getByRole('option')).toHaveText([/title/, /description/, /noindex/]);

    // An ordinary field goes under the SEO field in the tree
    await page.getByRole('button', { name: 'Add Subfield' }).click();
    await dialog.getByRole('textbox', { name: 'Name' }).fill('creator');
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect(page.getByRole('treeitem', { name: 'creator string' })).toBeVisible();

    const reloaded = page.waitForEvent('load');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await reloaded;

    expect(parse((await cms.readRepo())[CONFIG_PATH]).collections[0].fields).toContainEqual({
      name: 'seo',
      widget: 'seo',
      fields: ['title', 'description', 'noindex', { name: 'creator', widget: 'string' }],
    });
  });

  test('keeps the changes when the user leaves the section and comes back', async ({
    cms,
    page,
  }) => {
    await cms.start({ [CONFIG_PATH]: configText });
    await openConfigSection(page);

    await page.getByRole('textbox', { name: 'app_title' }).fill('Acme CMS');
    await page.evaluate(() => {
      window.location.hash = '/collections/posts';
    });
    await expect(page.getByRole('main', { name: 'CMS Configuration' })).toBeHidden();
    await openConfigSection(page);

    await expect(page.getByRole('textbox', { name: 'app_title' })).toHaveValue('Acme CMS');
    await expect(page.getByText(/haven’t saved yet have been restored/)).toBeVisible();
  });

  test('sets how images are cropped on upload', async ({ cms, page }) => {
    await cms.start({ [CONFIG_PATH]: configText });
    await openConfigSection(page);

    await page.getByRole('tab', { name: 'Assets' }).click();
    await expect(page.getByRole('textbox', { name: 'media_folder' })).toHaveValue(
      BASE_CONFIG.media_folder,
    );

    const group = page.getByRole('group', { name: 'media_libraries.default.config' });

    await group.getByRole('button', { name: 'transformations' }).click();

    const options = group.getByRole('group', { name: 'raster_image' });

    await options.getByRole('button', { name: 'raster_image' }).click();
    await options.getByRole('spinbutton', { name: 'width' }).fill('1600');
    await options.getByRole('spinbutton', { name: 'height' }).fill('900');
    await options.getByRole('combobox', { name: 'fit' }).click();
    await page.getByRole('option', { name: 'cover', exact: true }).click();

    const reloaded = page.waitForEvent('load');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await reloaded;

    expect(parse((await cms.readRepo())[CONFIG_PATH]).media_libraries).toEqual({
      default: {
        config: { transformations: { raster_image: { width: 1600, height: 900, fit: 'cover' } } },
      },
    });
  });

  test('shows the backend options only once the warning is confirmed', async ({ cms, page }) => {
    await cms.start({ [CONFIG_PATH]: configText });
    await openConfigSection(page);

    await page.getByRole('tab', { name: 'Backend' }).click();
    await expect(page.getByRole('textbox', { name: 'root_dir' })).toBeHidden();
    await page.getByRole('button', { name: 'Edit Backend Options' }).click();
    await page
      .getByRole('alertdialog', { name: 'Edit Backend Options' })
      .getByRole('button', { name: 'Edit' })
      .click();
    await expect(page.getByRole('textbox', { name: 'root_dir' })).toBeVisible();
  });

  test('sets a collection’s slug template', async ({ cms, page }) => {
    await cms.start({ [CONFIG_PATH]: configText });
    await openConfigSection(page);

    await page.getByRole('tab', { name: 'Collections' }).click();
    await page.getByRole('option', { name: 'Posts' }).click();
    await page.getByRole('combobox', { name: 'slug', exact: true }).click();
    await page.getByRole('option', { name: 'Text', exact: true }).click();
    await page.getByRole('textbox', { name: 'slug', exact: true }).fill('{{year}}-{{slug}}');

    const reloaded = page.waitForEvent('load');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await reloaded;

    expect(parse((await cms.readRepo())[CONFIG_PATH]).collections[0].slug).toBe(
      '{{year}}-{{slug}}',
    );
  });

  test('edits the view filters, table columns and index file of a collection', async ({
    cms,
    page,
  }) => {
    await cms.start({ [CONFIG_PATH]: configText });
    await openConfigSection(page);
    await page.getByRole('tab', { name: 'Collections' }).click();
    await page.getByRole('option', { name: 'Posts' }).click();

    /**
     * Choose an option in a list.
     * @param {string} name Name of the list.
     * @param {string} option Option.
     */
    const choose = async (name, option) => {
      await page.getByRole('combobox', { name, exact: true }).click();
      await page.getByRole('option', { name: option, exact: true }).click();
    };

    // An item of a list, whose value keeps its type
    await choose('view_filters', 'List');

    const filters = page.getByRole('group', { name: 'view_filters', exact: true });

    await filters.getByRole('button', { name: 'Add', exact: true }).click();
    await filters.getByRole('textbox', { name: 'label', exact: true }).fill('This Year');
    await filters.getByRole('textbox', { name: 'field', exact: true }).fill('title');
    await choose('gte', 'Number');
    await filters.getByRole('spinbutton', { name: 'gte' }).fill('2026');

    // A list of names
    const columns = page.getByRole('group', { name: 'table_columns', exact: true });

    await columns.getByRole('button', { name: 'Add', exact: true }).click();
    await columns.getByRole('textbox').fill('title');

    // The fields of the index file, which are only discarded once confirmed
    await choose('index_file', 'Custom');
    await page.getByRole('tab', { name: 'Index File' }).click();
    await page.getByRole('button', { name: 'Add Field', exact: true }).click();

    const addDialog = page.getByRole('dialog', { name: 'Add Field' });

    await addDialog.getByRole('textbox', { name: 'Name' }).fill('heading');
    await addDialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(addDialog).toBeHidden();
    await page.getByRole('tab', { name: 'Settings', exact: true }).click();
    await choose('index_file', 'true');
    await page
      .getByRole('alertdialog', { name: 'Discard Settings' })
      .getByRole('button', { name: 'Cancel' })
      .click();
    await expect(page.getByRole('combobox', { name: 'index_file', exact: true })).toHaveText(
      /Custom/,
    );

    const reloaded = page.waitForEvent('load');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await reloaded;

    const [collection] = parse((await cms.readRepo())[CONFIG_PATH]).collections;

    expect(collection.view_filters).toEqual([{ label: 'This Year', field: 'title', gte: 2026 }]);
    expect(collection.table_columns).toEqual(['title']);
    expect(collection.index_file.fields).toMatchObject([{ name: 'heading' }]);
  });

  test('makes a field required in some locales only', async ({ cms, page }) => {
    await cms.start({ [CONFIG_PATH]: configText });
    await openConfigSection(page);

    await page.getByRole('tab', { name: 'Collections' }).click();
    await page.getByRole('option', { name: 'Posts' }).click();
    await page.getByRole('tab', { name: 'Fields', exact: true }).click();
    await page
      .getByRole('tree', { name: 'Fields' })
      .getByRole('treeitem', { name: /Body/ })
      .click();
    await page.getByRole('combobox', { name: 'required', exact: true }).click();
    await page.getByRole('option', { name: 'List', exact: true }).click();
    await page.getByRole('textbox', { name: 'required', exact: true }).fill('en');

    const reloaded = page.waitForEvent('load');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await reloaded;

    expect(parse((await cms.readRepo())[CONFIG_PATH]).collections[0].fields[1]).toEqual({
      name: 'body',
      label: 'Body',
      widget: 'text',
      required: ['en'],
    });
  });

  test('reorders collections and fields by dragging them', async ({ cms, page }) => {
    await cms.start({ [CONFIG_PATH]: configText });
    await openConfigSection(page);
    await addEntryCollection(page, { name: 'news', label: 'News', folder: 'content/news' });

    const listbox = page.getByRole('listbox', { name: 'Collections' });

    // Drop News on the upper half of Posts, so it goes before it
    await listbox
      .getByRole('option', { name: 'News' })
      .dragTo(listbox.getByRole('option', { name: 'Posts' }), {
        targetPosition: { x: 20, y: 2 },
      });
    await expect(listbox.getByRole('option')).toHaveText([/News/, /Posts/]);

    await listbox.getByRole('option', { name: 'Posts' }).click();
    await page.getByRole('tab', { name: 'Fields', exact: true }).click();

    const tree = page.getByRole('tree', { name: 'Fields' });

    await tree
      .getByRole('treeitem', { name: /Body/ })
      .dragTo(tree.getByRole('treeitem', { name: /Title/ }), {
        targetPosition: { x: 20, y: 2 },
      });
    await expect(tree.getByRole('treeitem')).toHaveText([/Body/, /Title/]);

    const reloaded = page.waitForEvent('load');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await reloaded;

    const saved = parse((await cms.readRepo())[CONFIG_PATH]);

    expect(saved.collections.map((/** @type {any} */ { name }) => name)).toEqual(['news', 'posts']);
    expect(saved.collections[1].fields.map((/** @type {any} */ { name }) => name)).toEqual([
      'body',
      'title',
    ]);
  });

  test('reports errors instead of saving', async ({ cms, page }) => {
    await cms.start({ [CONFIG_PATH]: configText });
    await openConfigSection(page);

    await page.getByRole('textbox', { name: 'site_url' }).fill('not a url');
    await page.getByRole('button', { name: 'Save', exact: true }).click();

    await expect(page.getByRole('alert').filter({ hasText: 'has errors' })).toBeVisible();
    expect((await cms.readRepo())[CONFIG_PATH]).toBe(configText);
  });

  test('asks for the path when the file isn’t at a usual place', async ({ cms, page }) => {
    await cms.start({ 'site/config/cms.yml': configText });
    await openConfigSection(page);

    await expect(page.getByText(/couldn’t be found in the repository/)).toBeVisible();
    await page.getByRole('textbox', { name: 'File Path' }).fill('site/config/cms.yml');
    await page.getByRole('button', { name: 'Open' }).click();

    await expect(page.getByText(/Editing “.site\/config\/cms\.yml.”/)).toBeVisible();
  });
});

test.describe('test backend with aliases', () => {
  const configText = [
    'backend: { name: test-repo }',
    'media_folder: static/images',
    'x-title: &title { name: title, label: Title }',
    'collections:',
    '  - { name: posts, label: Posts, folder: content/posts, fields: [*title] }',
    '',
  ].join('\n');

  test.use({ config: configText });

  test('tells the user to edit the file in a text editor', async ({ cms, page }) => {
    await enableDevMode(page);
    await cms.start({ [CONFIG_PATH]: configText });
    await openConfigSection(page);

    await expect(page.getByText(/uses YAML aliases/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
  });
});

test.describe('GitHub', () => {
  const configText = stringify({
    ...GITHUB_CONFIG,
    backend: { ...GITHUB_CONFIG.backend, skip_ci: true },
  });

  test.use({ config: configText });

  test('uses the saved configuration until it’s deployed', async ({ cms, github, page }) => {
    await enableDevMode(page);
    github.commit({ [CONFIG_PATH]: configText });
    await cms.open();
    await openConfigSection(page);

    await page.getByRole('textbox', { name: 'app_title' }).fill('Acme CMS');

    const reloaded = page.waitForEvent('load');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await reloaded;

    expect(parse(/** @type {string} */ (github.readFile(CONFIG_PATH))).app_title).toBe('Acme CMS');
    // A configuration change is always deployed, even with the `skip_ci` option
    expect(github.received.map(({ message }) => message.headline)).toEqual([
      'Update CMS configuration',
    ]);
    // The site still serves the earlier file, but the saved one is used in the meantime
    await expect(page.getByText(/used in this browser until they’re deployed/)).toBeVisible();
    await expect(page).toHaveTitle(/Acme CMS/);
  });

  test('waits for a change to the backend to be deployed', async ({ cms, github, page }) => {
    await enableDevMode(page);
    github.commit({ [CONFIG_PATH]: configText });
    await cms.open();
    await openConfigSection(page);

    await page.getByRole('textbox', { name: 'app_title' }).fill('Acme CMS');
    await page.getByRole('tab', { name: 'Backend' }).click();
    await page.getByRole('button', { name: 'Edit Backend Options' }).click();
    await page
      .getByRole('alertdialog', { name: 'Edit Backend Options' })
      .getByRole('button', { name: 'Edit' })
      .click();
    await page.getByRole('textbox', { name: 'cms_label_prefix' }).fill('cms/');

    const reloaded = page.waitForEvent('load');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await reloaded;

    expect(parse(/** @type {string} */ (github.readFile(CONFIG_PATH))).backend).toMatchObject({
      cms_label_prefix: 'cms/',
    });
    // Nothing saved is used until the site serves it, the other changes included
    await expect(page.getByText(/include the backend options/)).toBeVisible();
    await expect(page).not.toHaveTitle(/Acme CMS/);
  });
});

test.describe('collection groups', () => {
  const configText = stringify({
    ...BASE_CONFIG,
    singletons: [
      { name: 'site', label: 'Site', file: 'data/site.yml', fields: [{ name: 'title' }] },
    ],
  });

  test.use({ config: configText });

  test('adds a group, moves items into it and saves the file', async ({ cms, page }) => {
    await enableDevMode(page);
    await cms.start({ [CONFIG_PATH]: configText });
    await openConfigSection(page);
    await page.getByRole('tab', { name: 'Collections' }).click();
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Collection Group' }).click();

    const dialog = page.getByRole('dialog', { name: 'Add Collection Group' });

    await dialog.getByRole('textbox', { name: 'Name' }).fill('about');
    await dialog.getByRole('textbox', { name: 'Label' }).fill('About Page');
    await dialog.getByRole('button', { name: 'Add' }).click();
    await expect(dialog).toBeHidden();

    const group = page.getByRole('group', { name: 'About Page' });

    await expect(group.getByRole('option', { name: 'Group Settings' })).toBeVisible();

    // Move the collection and the singleton into the group
    // eslint-disable-next-line no-restricted-syntax
    for (const name of ['Posts', 'Site']) {
      // eslint-disable-next-line no-await-in-loop
      await page.getByRole('option', { name, exact: true }).click();
      // eslint-disable-next-line no-await-in-loop
      await page.getByRole('combobox', { name: 'Collection Group' }).click();
      // eslint-disable-next-line no-await-in-loop
      await page.getByRole('option', { name: 'About Page', exact: true }).click();
      // eslint-disable-next-line no-await-in-loop
      await expect(group.getByRole('option', { name, exact: true })).toBeVisible();
    }

    // A singleton can be listed on the Administration page
    await expect(page.getByRole('combobox', { name: 'admin' })).toBeVisible();

    const reloaded = page.waitForEvent('load');

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await reloaded;

    const saved = parse((await cms.readRepo())[CONFIG_PATH]);

    expect(saved).not.toHaveProperty('collections');
    expect(saved).not.toHaveProperty('singletons');
    expect(saved.collection_groups).toEqual([
      {
        name: 'about',
        label: 'About Page',
        collections: BASE_CONFIG.collections,
        singletons: [
          { name: 'site', label: 'Site', file: 'data/site.yml', fields: [{ name: 'title' }] },
        ],
      },
    ]);
  });
});
