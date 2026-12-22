import { BASE_CONFIG, expect, test } from '../../fixtures/test.js';
import {
  getEditor,
  getEntryRows,
  getField,
  pickRadioOption,
  saveEntry,
} from '../../fixtures/ui.js';

const FIRST_POST = `---
title: First Post
display: grid
columns: 3
rows:
  - kind: link
    url: /docs
  - kind: heading
    url: /old
---
`;

test.use({
  config: {
    ...BASE_CONFIG,
    collections: [
      {
        ...BASE_CONFIG.collections[0],
        fields: [
          { name: 'title', label: 'Title' },
          { name: 'display', label: 'Display', widget: 'select', options: ['grid', 'stack'] },
          {
            name: 'columns',
            label: 'Columns',
            widget: 'number',
            condition: { field: 'display', eq: 'grid' },
          },
          {
            name: 'gap',
            label: 'Gap',
            condition: { field: 'display', eq: 'stack' },
          },
          // Required and empty, which can’t keep the entry from being saved while it’s hidden
          { name: 'note', label: 'Note', condition: { field: 'display', eq: 'none' } },
          {
            name: 'rows',
            label: 'Rows',
            widget: 'list',
            collapsed: false,
            fields: [
              { name: 'kind', label: 'Kind', widget: 'select', options: ['link', 'heading'] },
              { name: 'url', label: 'URL', condition: { field: 'kind', eq: 'link' } },
            ],
          },
        ],
      },
    ],
  },
});

test('a field with a condition is shown, saved and validated only while it’s met', async ({
  cms,
  page,
}) => {
  await cms.start({ 'content/posts/first-post.md': FIRST_POST });
  await getEntryRows(page).filter({ hasText: 'First Post' }).click();

  const editor = getEditor(page);
  const columns = getField(editor, 'Columns');
  const urls = getField(editor, 'URL');

  await expect(columns.getByRole('spinbutton')).toHaveValue('3');
  await expect(getField(editor, 'Gap')).toHaveCount(0);
  // Only the list item of the matching kind has the field
  await expect(urls).toHaveCount(1);

  await pickRadioOption(page, 'Display', 'stack');
  await expect(columns).toHaveCount(0);
  await expect(getField(editor, 'Gap')).toHaveCount(1);

  // The value is kept while the field is hidden
  await pickRadioOption(page, 'Display', 'grid');
  await expect(columns.getByRole('spinbutton')).toHaveValue('3');

  // A required field that is hidden doesn’t keep the entry from being saved
  await pickRadioOption(page, 'Display', 'stack');
  await getField(editor, 'Gap').getByRole('textbox').fill('1rem');
  await saveEntry(editor);

  await expect
    .poll(async () => (await cms.readRepo())['content/posts/first-post.md'])
    .toContain('display: stack');

  const content = (await cms.readRepo())['content/posts/first-post.md'];

  expect(content).not.toContain('columns');
  expect(content).toContain('gap: 1rem');
  expect(content).toContain('url: /docs');
  expect(content).not.toContain('/old');
});
