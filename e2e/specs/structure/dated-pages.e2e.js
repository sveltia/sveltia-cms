import { expect, test } from '../../fixtures/test.js';
import { getEditor, getEntryRows } from '../../fixtures/ui.js';

test.use({
  config: {
    backend: { name: 'test-repo' },
    media_folder: 'static/uploads',
    collections: [
      {
        name: 'posts',
        label: 'Posts',
        label_singular: 'Post',
        folder: 'content/posts',
        create: true,
        path: '{{year}}/{{slug}}/index',
        nested: { depth: 4, summary: '{{title}}' },
        meta: { path: { index_file: 'index' } },
        fields: [
          { name: 'title', label: 'Title' },
          {
            name: 'date',
            label: 'Date',
            widget: 'datetime',
            format: 'YYYY-MM-DD',
            time_format: false,
          },
        ],
      },
    ],
  },
});

/**
 * Create the Markdown front matter of a post.
 * @param {string} title Title.
 * @returns {string} File content.
 */
const post = (title) => `---\ntitle: ${title}\ndate: 2077-07-03\n---\n`;

test.beforeEach(async ({ cms }) => {
  await cms.open();
  await cms.seed({
    'content/posts/2077/first/index.md': post('First'),
    'content/posts/docs/2077/notes/index.md': post('Notes'),
  });
  await cms.signIn();
});

test('creates an entry in the year folder being browsed, and moves another to the top', async ({
  cms,
  page,
}) => {
  const collections = page.getByRole('tree', { name: 'Collection List' });
  const editor = getEditor(page);

  await collections
    .getByRole('treeitem', { name: '2077', level: 2 })
    .getByText('2077', { exact: true })
    .click();
  // An empty list has a button of its own, so wait for the folder’s entries
  await expect(getEntryRows(page)).toHaveText([/First/]);
  await page.getByRole('button', { name: 'Create New Entry' }).click();
  await editor.getByRole('textbox', { name: 'Title' }).fill('Hello');
  await editor.getByRole('textbox', { name: 'Date' }).fill('2077-07-03');
  await editor.getByRole('button', { name: 'Save' }).click();

  // The year folder of the template isn’t added to the browsed one again
  await expect
    .poll(async () => Object.keys(await cms.readRepo()))
    .toContain('content/posts/2077/hello/index.md');

  await collections.getByText('docs', { exact: true }).click();
  await collections
    .getByRole('treeitem', { name: '2077', level: 3 })
    .getByText('2077', { exact: true })
    .click();
  await page.getByRole('row', { name: /Notes/ }).click();
  await page.getByRole('button', { name: 'Parent Folder' }).click();

  const tree = page
    .locator('dialog.modal:not([inert])')
    .getByRole('tree', { name: 'Parent Folder' });

  await tree.getByText('Posts', { exact: true }).click();
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(async () =>
      Object.keys(await cms.readRepo())
        .filter((path) => path.startsWith('content/posts/'))
        .sort(),
    )
    .toEqual([
      'content/posts/2077/first/index.md',
      'content/posts/2077/hello/index.md',
      'content/posts/2077/notes/index.md',
    ]);
});
