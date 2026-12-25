import { expect, test } from '../../fixtures/test.js';
import { getEditor } from '../../fixtures/ui.js';

/**
 * Site whose documents link to posts and pages with one Relation field, some of which share a slug.
 */
const CONFIG = {
  backend: { name: 'test-repo' },
  media_folder: 'static/images',
  public_folder: '/images',
  collections: [
    {
      name: 'docs',
      label: 'Docs',
      label_singular: 'Doc',
      folder: 'content/docs',
      extension: 'yml',
      create: true,
      fields: [
        { name: 'title', label: 'Title' },
        {
          name: 'links',
          label: 'Links',
          widget: 'relation',
          multiple: true,
          required: false,
          dropdown_threshold: 10,
          collections: ['posts', 'pages'],
        },
      ],
    },
    ...[
      ['posts', 'Post'],
      ['pages', 'Page'],
    ].map(([name, singular]) => ({
      name,
      label: `${singular}s`,
      label_singular: singular,
      folder: `content/${name}`,
      extension: 'yml',
      create: true,
      fields: [{ name: 'title', label: 'Title' }],
    })),
  ],
};

const DOC_PATH = 'content/docs/first.yml';

test.use({ config: CONFIG });

test.beforeEach(async ({ cms }) => {
  await cms.start({
    'content/posts/about.yml': 'title: About\n',
    'content/pages/about.yml': 'title: About\n',
  });
});

test('refers to entries of both collections, adding one and removing only its own', async ({
  cms,
  page,
}) => {
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);

  await editor.getByRole('textbox', { name: 'Title' }).fill('First');
  await editor.getByRole('checkbox', { name: 'About (Posts)' }).click();
  await editor.getByRole('checkbox', { name: 'About (Pages)' }).click();

  // Add an entry to the second collection
  await editor.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Page', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: /Creating.*Page/ });

  await dialog.getByRole('textbox', { name: 'Title' }).fill('Contact');
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(editor.getByRole('checkbox', { name: 'Contact (Pages)' })).toBeChecked();

  await editor.getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(async () => (await cms.readRepo())[DOC_PATH])
    .toBe('title: First\nlinks:\n  - posts/about\n  - pages/about\n  - pages/contact\n');
  expect(await cms.readRepo()).toHaveProperty(['content/pages/contact.yml']);
  await expect(editor).toBeHidden();

  // Delete the page, whose slug the post shares
  await page.evaluate(() => {
    window.location.hash = '#/collections/pages';
  });
  await page.getByRole('row', { name: 'About' }).click();
  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Show Editor Options' }),
    page.getByRole('menuitem', { name: 'Delete Entry' }),
  );
  await page
    .getByRole('alertdialog', { name: 'Delete Entry' })
    .getByRole('button', { name: 'Delete' })
    .click();

  await expect
    .poll(async () => (await cms.readRepo())[DOC_PATH])
    .toBe('title: First\nlinks:\n  - posts/about\n  - pages/contact\n');
  expect(await cms.readRepo()).not.toHaveProperty(['content/pages/about.yml']);
  expect(await cms.readRepo()).toHaveProperty(['content/posts/about.yml']);
});
