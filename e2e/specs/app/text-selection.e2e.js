import { createPNG } from '../../fixtures/files.js';
import { BASE_CONFIG, expect, test } from '../../fixtures/test.js';
import { getEditor, getField, openEntry } from '../../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 */

test.use({
  config: {
    ...BASE_CONFIG,
    collections: [
      {
        ...BASE_CONFIG.collections[0],
        fields: [
          { name: 'title', label: 'Title', hint: 'Keep it short' },
          { name: 'body', label: 'Body', widget: 'text' },
          { name: 'cover', label: 'Cover', widget: 'image', required: false },
        ],
      },
    ],
  },
});

/**
 * Select the text of an element with a triple click, as a user would to copy a line.
 * @param {Page} page Page.
 * @param {Locator} locator Element.
 * @returns {Promise<string>} Selected text.
 */
const select = async (page, locator) => {
  await page.evaluate(() => globalThis.getSelection()?.removeAllRanges());
  await locator.click({ clickCount: 3 });

  return page.evaluate(() => globalThis.getSelection()?.toString().trim() ?? '');
};

test.beforeEach(async ({ cms }) => {
  await cms.open();
  await cms.seed({
    'content/posts/first-post.md':
      '---\ntitle: First Post\nbody: Hello\ncover: /images/photo.png\n---\n',
    'static/images/photo.png': createPNG(),
  });
  await cms.signIn();
});

test('lets the label and the hint of a field be selected to copy', async ({ page }) => {
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);
  const field = editor.getByRole('group', { name: /Title/ });

  await expect(field).toBeVisible();
  // The field label and hint, which a user may copy when asking about a field
  expect(await select(page, field.locator('h4'))).toBe('Title');
  expect(await select(page, field.getByText('Keep it short'))).toBe('Keep it short');
});

test('lets a validation error be selected to copy', async ({ page }) => {
  // The title is required, so saving it empty fails
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);

  await editor.getByRole('button', { name: 'Save' }).click();

  const error = editor.getByRole('group', { name: /Title/ }).getByRole('alert');

  await expect(error).toBeVisible();
  expect(await select(page, error)).toContain('This field is required.');
});

test('lets the file path, the field labels of the preview and the slug be selected to copy', async ({
  cms,
  page,
}) => {
  const editor = await openEntry(page, 'First Post');
  const preview = editor.getByRole('document', { name: 'Content Preview' });
  const path = getField(page, 'Cover').getByRole('textbox');

  // The path of the file an Image field refers to, once it’s shown
  await expect(path).toHaveText('/images/photo.png');
  expect(await select(page, path)).toBe('/images/photo.png');
  // A field label in the preview, next to the value, which could already be selected
  expect(await select(page, preview.locator('h4').filter({ hasText: 'Title' }))).toBe('Title');

  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Show Editor Options' }),
    page.getByRole('menuitem', { name: 'Edit Slug' }),
  );

  const slug = page.getByRole('group', { name: 'Slug', exact: true }).getByRole('textbox', {
    name: 'Slug',
  });

  await expect(slug).toHaveText('first-post');
  expect(await select(page, slug)).toBe('first-post');
});
