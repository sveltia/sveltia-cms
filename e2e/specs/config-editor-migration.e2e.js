import { parse, stringify } from 'yaml';

import { BASE_CONFIG, expect, test } from '../fixtures/test.js';
import { enableDevMode, openConfigSection } from '../fixtures/ui.js';

/**
 * @import { Page } from '@playwright/test';
 */

const CONFIG_PATH = 'static/admin/config.yml';

const CONFIG = {
  ...BASE_CONFIG,
  collections: [
    {
      ...BASE_CONFIG.collections[0],
      summary: '{{author}}: {{title}}',
      sortable_fields: ['title', 'author'],
      fields: [
        { name: 'title', label: 'Title' },
        { name: 'author', label: 'Author' },
        { name: 'links', label: 'Links', widget: 'list', fields: [{ name: 'url' }] },
        { name: 'body', label: 'Body', widget: 'text' },
      ],
    },
  ],
};

const configText = stringify(CONFIG);

const FILES = {
  [CONFIG_PATH]: configText,
  'content/posts/a.md':
    '---\ntitle: A\nauthor: Jane\nlinks:\n  - url: https://example.com\n---\nFirst.\n',
  'content/posts/b.md': '---\ntitle: B\nauthor: John\n---\nSecond.\n',
};

/**
 * Get the front matter of a content file.
 * @param {string} text File content.
 * @returns {Record<string, any>} Front matter.
 */
const getFrontMatter = (text) => parse(text.split(/^---$/m)[1]);

/**
 * Open the field tree of the Posts collection.
 * @param {Page} page Page.
 */
const openFields = async (page) => {
  await page.getByRole('tab', { name: 'Collections' }).click();
  await page.getByRole('option', { name: 'Posts' }).click();
  await page.getByRole('tab', { name: 'Fields', exact: true }).click();
};

/**
 * Rename the field selected in the field tree.
 * @param {Page} page Page.
 * @param {string} name New name.
 */
const renameSelectedField = async (page, name) => {
  const input = page.getByRole('textbox', { name: 'name', exact: true });

  await input.fill(name);
  await input.blur();
};

/**
 * Click the Save button of the editor.
 * @param {Page} page Page.
 */
const clickSave = async (page) => {
  await page.getByRole('button', { name: 'Save', exact: true }).click();
};

test.describe('content updated along with the configuration', () => {
  test.use({ config: configText });

  test.beforeEach(async ({ cms, page }) => {
    await enableDevMode(page);
    await cms.start(FILES);
    await openConfigSection(page);
    await openFields(page);
  });

  test('renames a field in the configuration and the content in one save', async ({
    cms,
    page,
  }) => {
    await page.getByRole('tree', { name: 'Fields' }).getByText('Author', { exact: true }).click();
    await renameSelectedField(page, 'writer');
    await clickSave(page);

    const dialog = page.getByRole('dialog', { name: 'Update Content' });

    await expect(dialog.getByRole('checkbox', { name: 'Posts: author → writer' })).toBeChecked();
    await expect(dialog.getByText(/2.? content files will be updated/)).toBeVisible();

    const reloaded = page.waitForEvent('load');

    await dialog.getByRole('button', { name: 'Save and Update Content' }).click();
    await reloaded;

    const files = await cms.readRepo();
    const [posts] = parse(files[CONFIG_PATH]).collections;

    expect(posts.fields[1].name).toBe('writer');
    expect(posts.summary).toBe('{{writer}}: {{title}}');
    expect(posts.sortable_fields).toEqual(['title', 'writer']);

    const a = getFrontMatter(files['content/posts/a.md']);
    const b = getFrontMatter(files['content/posts/b.md']);

    expect([a.writer, b.writer]).toEqual(['Jane', 'John']);
    expect([a.author, b.author]).toEqual([undefined, undefined]);

    // Saving again, with an unrelated change, finds nothing to update in the content
    await openConfigSection(page);
    // The test site still serves the earlier configuration
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('textbox', { name: 'app_title' }).fill('Acme CMS');

    const reloadedAgain = page.waitForEvent('load');

    await clickSave(page);
    await reloadedAgain;

    expect((await cms.readRepo())['content/posts/a.md']).toBe(files['content/posts/a.md']);
  });

  test('can save the configuration only', async ({ cms, page }) => {
    await page.getByRole('tree', { name: 'Fields' }).getByText('Author', { exact: true }).click();
    await renameSelectedField(page, 'writer');
    await clickSave(page);

    const reloaded = page.waitForEvent('load');

    await page
      .getByRole('dialog', { name: 'Update Content' })
      .getByRole('button', { name: 'Save Configuration Only' })
      .click();
    await reloaded;

    const files = await cms.readRepo();

    expect(parse(files[CONFIG_PATH]).collections[0].fields[1].name).toBe('writer');
    expect(files['content/posts/a.md']).toBe(FILES['content/posts/a.md']);
    expect(files['content/posts/b.md']).toBe(FILES['content/posts/b.md']);
  });

  test('removes the values of a deleted field when asked to', async ({ cms, page }) => {
    // No option refers to the Links field, so the configuration stays valid without it
    await page.getByRole('tree', { name: 'Fields' }).getByText('Links', { exact: true }).click();
    await page
      .getByRole('toolbar', { name: 'Fields' })
      .getByRole('button', { name: 'Delete' })
      .click();
    await page
      .getByRole('alertdialog', { name: 'Delete' })
      .getByRole('button', { name: 'Delete' })
      .click();
    await clickSave(page);

    const dialog = page.getByRole('dialog', { name: 'Update Content' });
    const checkbox = dialog.getByRole('checkbox', { name: 'Posts: links' });

    await expect(checkbox).not.toBeChecked();
    await checkbox.click();
    await expect(dialog.getByText(/Deleted values can’t be restored/)).toBeVisible();

    const reloaded = page.waitForEvent('load');

    await dialog.getByRole('button', { name: 'Save and Update Content' }).click();
    await reloaded;

    const files = await cms.readRepo();

    expect(getFrontMatter(files['content/posts/a.md'])).toEqual({ title: 'A', author: 'Jane' });
    // The other entry has no such value
    expect(files['content/posts/b.md']).toBe(FILES['content/posts/b.md']);
  });

  test('fills in the default value of a new field', async ({ cms, page }) => {
    await page.getByRole('tree', { name: 'Fields' }).getByText('Title', { exact: true }).click();
    await page.getByRole('button', { name: 'Add Field', exact: true }).click();

    const addDialog = page.getByRole('dialog', { name: 'Add Field' });

    await addDialog.getByRole('textbox', { name: 'Name' }).fill('status');
    await addDialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(addDialog).toBeHidden();

    const defaultValue = page.getByRole('textbox', { name: 'default', exact: true });

    await defaultValue.fill('draft');
    await defaultValue.blur();
    await clickSave(page);

    const dialog = page.getByRole('dialog', { name: 'Update Content' });
    const checkbox = dialog.getByRole('checkbox', { name: 'Posts: status' });

    await expect(checkbox).not.toBeChecked();
    await checkbox.click();

    const reloaded = page.waitForEvent('load');

    await dialog.getByRole('button', { name: 'Save and Update Content' }).click();
    await reloaded;

    const files = await cms.readRepo();

    expect(getFrontMatter(files['content/posts/a.md']).status).toBe('draft');
    expect(getFrontMatter(files['content/posts/b.md']).status).toBe('draft');
  });

  test('renames a field inside a list', async ({ cms, page }) => {
    await page.getByRole('tree', { name: 'Fields' }).getByText('url', { exact: true }).click();
    await renameSelectedField(page, 'href');
    await clickSave(page);

    const dialog = page.getByRole('dialog', { name: 'Update Content' });

    await expect(dialog.getByRole('checkbox', { name: /url → .*href/ })).toBeChecked();
    await expect(dialog.getByText(/1.? content file will be updated/)).toBeVisible();

    const reloaded = page.waitForEvent('load');

    await dialog.getByRole('button', { name: 'Save and Update Content' }).click();
    await reloaded;

    const files = await cms.readRepo();

    expect(getFrontMatter(files['content/posts/a.md']).links).toEqual([
      { href: 'https://example.com' },
    ]);
    expect(files['content/posts/b.md']).toBe(FILES['content/posts/b.md']);
  });
});

test.describe('content of a collection in a collection group', () => {
  const { collections, ...rest } = CONFIG;

  const groupedText = stringify({
    ...rest,
    collection_groups: [{ name: 'site', label: 'Site', collections }],
  });

  test.use({ config: groupedText });

  test('is updated along with the configuration', async ({ cms, page }) => {
    await enableDevMode(page);
    await cms.start({ ...FILES, [CONFIG_PATH]: groupedText });
    await openConfigSection(page);
    await openFields(page);
    await page.getByRole('tree', { name: 'Fields' }).getByText('Author', { exact: true }).click();
    await renameSelectedField(page, 'writer');
    await clickSave(page);

    const dialog = page.getByRole('dialog', { name: 'Update Content' });

    await expect(dialog.getByRole('checkbox', { name: 'Posts: author → writer' })).toBeChecked();

    const reloaded = page.waitForEvent('load');

    await dialog.getByRole('button', { name: 'Save and Update Content' }).click();
    await reloaded;

    const files = await cms.readRepo();
    const [group] = parse(files[CONFIG_PATH]).collection_groups;

    expect(group.collections[0].fields[1].name).toBe('writer');
    expect(group.collections[0].summary).toBe('{{writer}}: {{title}}');
    expect(getFrontMatter(files['content/posts/a.md'])).toMatchObject({ writer: 'Jane' });
    expect(getFrontMatter(files['content/posts/a.md'])).not.toHaveProperty('author');
  });
});
