import { BASE_CONFIG, expect, test } from '../fixtures/test.js';
import { getEditor, getEntryRows } from '../fixtures/ui.js';

test.use({
  config: {
    ...BASE_CONFIG,
    output: { unset_optional_fields: true },
    collections: [
      {
        ...BASE_CONFIG.collections[0],
        format: 'json',
        fields: [
          { name: 'title', label: 'Title' },
          { name: 'subtitle', label: 'Subtitle', required: false },
          { name: 'featured', label: 'Featured', widget: 'boolean', required: false },
          { name: 'tags', label: 'Tags', widget: 'list', required: false },
          {
            name: 'seo',
            label: 'SEO',
            widget: 'object',
            required: false,
            fields: [{ name: 'description', label: 'Description', required: false }],
          },
        ],
      },
    ],
  },
});

test('optional fields can be left unset, and unset again', async ({ cms, page }) => {
  await cms.start({ 'content/posts/first-post.json': '{ "title": "First Post" }' });
  await getEntryRows(page).filter({ hasText: 'First Post' }).click();

  const editor = getEditor(page);
  const subtitle = editor.getByRole('group', { name: /Subtitle.* Field/ });
  const featured = editor.getByRole('group', { name: /Featured.* Field/ });
  const save = page.getByRole('button', { name: 'Save', exact: true });

  await expect(subtitle.getByText('Not set')).toBeVisible();
  // Opening the entry changes nothing
  await expect(save).toBeDisabled();

  await subtitle.getByRole('button', { name: 'Set Value' }).click();
  await featured.getByRole('button', { name: 'Set Value' }).click();
  await featured.getByRole('button', { name: 'Show Field Options' }).click();
  await page.getByRole('menuitem', { name: 'Unset' }).click();
  await expect(featured.getByText('Not set')).toBeVisible();

  await save.click();

  await expect
    .poll(async () => JSON.parse(String(await cms.readRepoFile('content/posts/first-post.json'))))
    .toEqual({ title: 'First Post', subtitle: '' });
});

test('keeps an object with nothing set when the entry is reopened', async ({ cms, page }) => {
  await cms.start({
    'content/posts/first-post.json': '{ "title": "First Post", "seo": {} }',
  });
  await getEntryRows(page).filter({ hasText: 'First Post' }).click();

  const editor = getEditor(page);
  const save = page.getByRole('button', { name: 'Save', exact: true });

  await expect(editor.getByRole('group', { name: /Description.* Field/ })).toBeVisible();
  // Opening the entry changes nothing
  await expect(save).toBeDisabled();

  await editor.getByRole('textbox', { name: 'Title' }).fill('Updated');
  await save.click();

  await expect
    .poll(async () => JSON.parse(String(await cms.readRepoFile('content/posts/first-post.json'))))
    .toEqual({ title: 'Updated', seo: {} });
});
