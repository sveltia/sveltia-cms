import { expect, test } from '../../fixtures/test.js';
import { getEditor, saveEntry } from '../../fixtures/ui.js';

const CONFIG = {
  backend: { name: 'test-repo' },
  media_folder: 'static/uploads',
  collections: [
    {
      name: 'authors',
      label: 'Authors',
      folder: 'content/authors',
      fields: [{ name: 'title', label: 'Title' }],
    },
    {
      name: 'posts',
      label: 'Posts',
      folder: 'content/posts',
      fields: [
        { name: 'title', label: 'Title' },
        { name: 'body', label: 'Body', widget: 'markdown' },
      ],
    },
  ],
};

/** A shortcode showing an author, whose slug is stored in the body. */
const REGISTER_COMPONENT = `
  CMS.registerEditorComponent({
    id: 'author',
    label: 'Author Card',
    fields: [
      {
        name: 'author',
        label: 'Author',
        widget: 'relation',
        collection: 'authors',
        required: false,
      },
    ],
    pattern: /^{{< author (\\S*) >}}$/,
    fromBlock: (match) => ({ author: match[1] }),
    toBlock: ({ author }) => '{{< author ' + author + ' >}}',
  });
`;

const FILES = {
  'content/authors/jane.md': '---\ntitle: Jane Doe\n---\n',
  'content/posts/hello.md': '---\ntitle: Hello World\n---\n\n{{< author jane >}}\n',
};

test.use({ config: CONFIG });

test.beforeEach(async ({ cms, page }) => {
  await cms.open();
  await page.evaluate(REGISTER_COMPONENT);
  await cms.seed(FILES);
  await cms.signIn();
});

test('opens an entry referencing an author only from an editor component', async ({ page }) => {
  await page.getByRole('row', { name: /Jane Doe/ }).click();
  await page
    .getByRole('radiogroup', { name: 'Sidebar Panels' })
    .getByRole('radio', { name: 'Backlinks' })
    .click();

  await page
    .getByRole('group', { name: 'Backlinks', exact: true })
    .getByRole('button', { name: 'Hello World' })
    .click();

  await expect(page).toHaveURL(/#\/collections\/posts\/entries\/hello$/);
});

test('renames an author referenced by an editor component', async ({ cms, page }) => {
  await page.getByRole('row', { name: /Jane Doe/ }).click();

  const editor = getEditor(page);

  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Show Editor Options' }),
    page.getByRole('menuitem', { name: 'Edit Slug' }),
  );

  const panel = page.getByRole('group', { name: 'Slug', exact: true });

  await panel.getByRole('button', { name: 'Edit Slug' }).click();
  await panel.getByRole('textbox', { name: 'Slug' }).fill('jane-doe');
  await panel.getByRole('textbox', { name: 'Slug' }).press('Enter');
  await expect(panel.getByText('jane-doe', { exact: true })).toBeVisible();
  await saveEntry(editor);

  await expect
    .poll(async () => (await cms.readRepo())['content/posts/hello.md'])
    .toBe('---\ntitle: Hello World\n---\n\n{{< author jane-doe >}}\n');
});

test('removes the reference of an editor component to a deleted author', async ({ cms, page }) => {
  await page.getByRole('row', { name: /Jane Doe/ }).click();
  await page.getByRole('button', { name: 'Show Editor Options' }).click();
  await page.getByRole('menuitem', { name: 'Delete Entry' }).click();
  await page
    .getByRole('alertdialog', { name: 'Delete Entry' })
    .getByRole('button', { name: 'Delete' })
    .click();

  await expect
    .poll(async () => (await cms.readRepo())['content/posts/hello.md'])
    .toBe('---\ntitle: Hello World\n---\n\n{{< author  >}}\n');
});
