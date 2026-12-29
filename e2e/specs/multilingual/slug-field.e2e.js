import { expect, test } from '../../fixtures/test.js';
import { openEntry } from '../../fixtures/ui.js';

import { getEditPane, save, showLocale } from './helpers.js';

/**
 * Posts in English and French, with the `slug_field` option: the files of every locale are named
 * after the English slug, and the French slug is kept in the `slug` property.
 */
const CONFIG = {
  backend: { name: 'test-repo' },
  media_folder: 'static/uploads',
  i18n: { structure: 'multiple_folders', locales: ['en', 'fr'], default_locale: 'en' },
  collections: [
    {
      name: 'posts',
      label: 'Posts',
      folder: 'content/posts',
      create: true,
      i18n: true,
      slug: { template: '{{title}}', i18n: true },
      slug_field: true,
      preview_path: '{{locale}}/posts/{{slug}}/',
      fields: [
        { name: 'title', label: 'Title', i18n: true },
        { name: 'body', label: 'Body', widget: 'text', i18n: true },
      ],
    },
  ],
};

test.use({ config: CONFIG });

test('names the files of a new entry after the English slug, and edits the French one', async ({
  cms,
  page,
}) => {
  await cms.open();
  await cms.signIn();
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const english = getEditPane(page, 'English');

  await english.getByRole('textbox', { name: 'Title' }).fill('My Trip');
  await english.getByRole('textbox', { name: 'Body' }).fill('Away.');

  const french = await showLocale(page, 1, 'French');

  await french.getByRole('textbox', { name: 'Title' }).fill('Mon voyage');
  await french.getByRole('textbox', { name: 'Body' }).fill('Loin.');
  await save(page);

  expect(await cms.readRepo()).toEqual({
    'content/posts/en/my-trip.md': '---\ntitle: My Trip\n---\n\nAway.\n',
    'content/posts/fr/my-trip.md': '---\nslug: mon-voyage\ntitle: Mon voyage\n---\n\nLoin.\n',
  });

  await openEntry(page, 'My Trip', { checkTitle: false });
  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Show Editor Options' }),
    page.getByRole('menuitem', { name: 'Edit Slug' }),
  );

  const panel = page.getByRole('group', { name: 'Slug', exact: true });

  // The French slug is the second one
  await panel.getByRole('button', { name: 'Edit Slug' }).nth(1).click();

  const frenchSlug = panel.getByRole('textbox', { name: 'French' });

  await frenchSlug.fill('le-voyage');
  await frenchSlug.press('Enter');
  await expect(panel.getByText('le-voyage', { exact: true })).toBeVisible();
  await save(page);

  // The file keeps its name, and the earlier URL becomes an alias
  await expect
    .poll(async () => (await cms.readRepo())['content/posts/fr/my-trip.md'])
    .toBe(
      '---\nslug: le-voyage\naliases:\n  - /fr/posts/mon-voyage/\ntitle: Mon voyage\n---\n\nLoin.\n',
    );
});

test('moves files named after localized slugs on the next save, without an alias', async ({
  cms,
  page,
}) => {
  await cms.open();
  await cms.seed({
    'content/posts/en/my-trip.md': '---\ntranslationKey: my-trip\ntitle: My Trip\n---\n\nAway.\n',
    'content/posts/fr/mon-voyage.md':
      '---\ntranslationKey: my-trip\ntitle: Mon voyage\n---\n\nLoin.\n',
  });
  await cms.signIn();
  await openEntry(page, 'My Trip', { checkTitle: false });

  await getEditPane(page, 'English').getByRole('textbox', { name: 'Body' }).fill('Gone.');
  await save(page);

  expect(await cms.readRepo()).toEqual({
    'content/posts/en/my-trip.md': '---\ntitle: My Trip\n---\n\nGone.\n',
    'content/posts/fr/my-trip.md': '---\nslug: mon-voyage\ntitle: Mon voyage\n---\n\nLoin.\n',
  });
});
