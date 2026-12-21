import { parse } from 'yaml';

import { BASE_CONFIG, expect, test } from '../fixtures/test.js';
import { getEditor, getEntryRows } from '../fixtures/ui.js';

const FIRST_POST = `---
title: First Post
legacy_id: L-1
---
`;

test.use({
  config: {
    ...BASE_CONFIG,
    collections: [
      {
        ...BASE_CONFIG.collections[0],
        fields: undefined,
        bulk_edit: true,
        field_groups: [
          {
            name: 'content',
            label: 'Content',
            fields: [
              { name: 'title', label: 'Title' },
              { name: 'summary', label: 'Summary', required: false },
              { name: 'code', label: 'Code', widget: 'even-length', required: false },
            ],
          },
          { name: 'meta', label: 'Metadata', fields: [{ name: 'author', label: 'Author' }] },
          {
            name: 'internal',
            label: 'Internal',
            hidden: true,
            // Required but empty, which can’t keep the entry from being saved
            fields: [{ name: 'legacy_id', label: 'Legacy ID' }, { name: 'source' }],
          },
        ],
      },
    ],
  },
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const timer = setInterval(() => {
      const { CMS, createClass, h } = /** @type {any} */ (window);

      if (!CMS || !createClass || !h) {
        return;
      }

      clearInterval(timer);

      CMS.registerFieldType(
        'even-length',
        createClass({
          /**
           * Check that the value has an even number of characters.
           * @returns {boolean} Result.
           */
          isValid() {
            return (this.props.value ?? '').length % 2 === 0;
          },
          /**
           * Render the control.
           * @returns {any} Text input.
           */
          render() {
            return h('input', {
              'data-testid': 'code',
              value: this.props.value ?? '',
              // eslint-disable-next-line jsdoc/require-jsdoc
              onChange: (event) => this.props.onChange(event.target.value),
            });
          },
        }),
      );
    }, 1);
  });
});

test('field groups are edited in tabs, and an error in another one is shown', async ({
  cms,
  page,
}) => {
  await cms.start({ 'content/posts/first-post.md': FIRST_POST });
  await getEntryRows(page).filter({ hasText: 'First Post' }).click();

  const editor = getEditor(page);
  const contentTab = editor.getByRole('tab', { name: 'Content' });
  const metaTab = editor.getByRole('tab', { name: 'Metadata' });
  const summary = editor.getByRole('textbox', { name: 'Summary' });
  const author = editor.getByRole('textbox', { name: 'Author' });

  await expect(contentTab).toHaveAttribute('aria-selected', 'true');
  await expect(editor.getByRole('tab', { name: 'Internal' })).toHaveCount(0);
  await expect(author).toHaveCount(0);

  // Click and type like a user: a disabled field would take neither
  await summary.click();
  await page.keyboard.type('In short');
  await expect(summary).toHaveValue('In short');

  // The only error is in the other group
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(metaTab).toHaveAttribute('aria-selected', 'true');
  await expect(metaTab).toHaveAccessibleName(/error/);
  await expect(summary).toHaveCount(0);

  // Selecting the error from the first group leads to the field, ready to type in
  await contentTab.click();
  await expect(summary).toHaveValue('In short');
  await page.getByRole('button', { name: 'Show Errors' }).click();
  await page.getByRole('button', { name: /^\W*Author/ }).click();
  await expect(author).toBeFocused();
  await page.keyboard.type('Jane');
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(async () => {
      const content = (await cms.readRepo())['content/posts/first-post.md'];

      return parse(content.split('---\n')[1]);
    })
    .toMatchObject({
      title: 'First Post',
      summary: 'In short',
      author: 'Jane',
      legacy_id: 'L-1',
    });
});

test('an invalid custom field in another group still keeps the entry from being saved', async ({
  cms,
  page,
}) => {
  const post = '---\ntitle: First Post\nauthor: Jane\n---\n';

  await cms.start({ 'content/posts/first-post.md': post });
  await getEntryRows(page).filter({ hasText: 'First Post' }).click();

  const editor = getEditor(page);
  const contentTab = editor.getByRole('tab', { name: 'Content' });
  const code = editor.getByTestId('code');

  await code.fill('abc');
  await editor.getByRole('tab', { name: 'Metadata' }).click();
  await expect(code).toBeHidden();
  await editor.getByRole('button', { name: 'Save' }).click();

  // Back to the group with the error, and nothing has been saved
  await expect(contentTab).toHaveAttribute('aria-selected', 'true');
  await expect(contentTab).toHaveAccessibleName(/error/);
  expect((await cms.readRepo())['content/posts/first-post.md']).toBe(post);

  await code.fill('abcd');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect
    .poll(async () => (await cms.readRepo())['content/posts/first-post.md'])
    .toContain('code: abcd');
});

test('the values of a hidden group are out of reach', async ({ cms, page }) => {
  await cms.start({ 'content/posts/first-post.md': FIRST_POST });
  await page.getByRole('button', { name: /Bulk/ }).first().click();

  const headers = page.getByRole('columnheader');

  await expect(headers.filter({ hasText: 'Title' })).toBeVisible();
  await expect(headers.filter({ hasText: 'Legacy ID' })).toHaveCount(0);

  await page.evaluate(() => {
    window.location.hash = '#/collections/posts/entries/first-post';
  });

  const editor = getEditor(page);
  const title = editor.getByRole('textbox', { name: 'Title' });

  await expect(title).toHaveValue('First Post');
  await editor
    .getByRole('button', { name: /More|Options|Menu/i })
    .first()
    .click();
  await page.getByRole('menuitem', { name: 'Clear All' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Clear All' }).click();
  await expect(title).toHaveValue('');

  await title.fill('New Title');
  await editor.getByRole('tab', { name: 'Metadata' }).click();
  await editor.getByRole('textbox', { name: 'Author' }).fill('Jane');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect
    .poll(async () => (await cms.readRepo())['content/posts/first-post.md'])
    .toMatch(/title: New Title[\s\S]*legacy_id: L-1/);
});
