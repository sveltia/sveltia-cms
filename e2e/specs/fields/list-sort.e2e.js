import { expect, test } from '../../fixtures/test.js';
import { getEditor, getField, saveEntry } from '../../fixtures/ui.js';

/**
 * A page with sorted List fields: a list of objects, a list of numbers and a list of strings.
 */
const CONFIG = {
  backend: { name: 'test-repo' },
  media_folder: 'static/uploads',
  collections: [
    {
      name: 'pages',
      label: 'Pages',
      label_singular: 'Page',
      folder: 'content/pages',
      extension: 'yml',
      fields: [
        { name: 'title', label: 'Title' },
        {
          name: 'links',
          label: 'Links',
          label_singular: 'Link',
          widget: 'list',
          sort_by: { field: 'text' },
          fields: [{ name: 'text', label: 'Text' }],
        },
        {
          name: 'years',
          label: 'Years',
          label_singular: 'Year',
          widget: 'list',
          sort_by: { direction: 'descending' },
          field: { name: 'year', label: 'Year', widget: 'number' },
        },
        {
          name: 'tags',
          label: 'Tags',
          label_singular: 'Tag',
          widget: 'list',
          sort_by: {},
        },
      ],
    },
  ],
};

const HOME_PATH = 'content/pages/home.yml';

const HOME = [
  'title: Home',
  'links:',
  '  - text: Docs',
  '  - text: Blog',
  'years:',
  '  - 2025',
  '  - 2026',
  'tags:',
  '  - sun',
  '  - moon',
  '',
].join('\n');

test.use({ config: CONFIG, viewport: { width: 1280, height: 4000 } });

test.beforeEach(async ({ cms, page }) => {
  await cms.open();
  await cms.seed({ [HOME_PATH]: HOME });
  await cms.signIn();
  await page.getByRole('row', { name: /Home/ }).click();
  await expect(getEditor(page).getByRole('group', { name: /Title/ })).toBeVisible();
});

test('sorts the items when the focus leaves a list and on save', async ({ cms, page }) => {
  const editor = getEditor(page);
  const links = getField(page, 'Links');
  const texts = links.getByRole('textbox', { name: 'Text' });
  const title = getField(page, 'Title').getByRole('textbox');

  // Opening the entry neither sorts nor modifies it, and there’s nothing to reorder items with
  await expect(texts.first()).toHaveValue('Docs');
  await expect(editor.getByRole('button', { name: 'Reorder Item' })).toHaveCount(0);
  await expect(editor.getByRole('button', { name: 'Save' })).toBeDisabled();

  await links.getByRole('button', { name: /Add.*Link/ }).click();
  await texts.nth(2).fill('About');
  // Moving between the items doesn’t sort them
  await texts.first().click();
  await expect(texts.first()).toHaveValue('Docs');

  await title.click();
  await expect(texts.first()).toHaveValue('About');
  await expect(texts.nth(1)).toHaveValue('Blog');
  await expect(texts.nth(2)).toHaveValue('Docs');

  // The other lists are sorted on save
  await saveEntry(editor);

  await expect
    .poll(async () => (await cms.readRepo())[HOME_PATH])
    .toBe(
      [
        'title: Home',
        'links:',
        '  - text: About',
        '  - text: Blog',
        '  - text: Docs',
        'years:',
        '  - 2026',
        '  - 2025',
        'tags:',
        '  - moon',
        '  - sun',
        '',
      ].join('\n'),
    );
});
