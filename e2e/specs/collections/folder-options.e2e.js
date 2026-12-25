import { expect, test } from '../../fixtures/test.js';
import { getEntryRows } from '../../fixtures/ui.js';

/**
 * A site with nested entries whose `news` folder shows and sorts by date, unlike the rest.
 */
const CONFIG = {
  backend: { name: 'test-repo' },
  media_folder: 'static/images',
  collections: [
    {
      name: 'site',
      label: 'Site',
      folder: 'content/site',
      nested: {
        folders: [
          {
            path: 'news',
            summary: '{{date}} - {{title}}',
            sortable_fields: [{ field: 'date', default_sort: 'desc' }, 'title'],
          },
        ],
      },
      meta: { path: { index_file: 'index' } },
      sortable_fields: ['title'],
      fields: [
        { name: 'title', label: 'Title' },
        { name: 'date', label: 'Date' },
      ],
    },
  ],
};

/**
 * Create a page.
 * @param {string} title Title.
 * @param {string} date Date.
 * @returns {string} File content.
 */
const createPage = (title, date) => `---\ntitle: ${title}\ndate: ${date}\n---\n`;

const FILES = {
  'content/site/about/index.md': createPage('About', '2026-01-01'),
  'content/site/news/index.md': createPage('News', '2026-01-02'),
  'content/site/news/alpha/index.md': createPage('Alpha', '2026-02-01'),
  'content/site/news/beta/index.md': createPage('Beta', '2026-03-01'),
};

test.use({ config: CONFIG });

test('a folder shows and sorts its entries its own way', async ({ cms, page }) => {
  await cms.start(FILES);

  const tree = page.getByRole('tree', { name: 'Collection List' });
  const rows = getEntryRows(page);
  const sortButton = page.getByRole('button', { name: 'Sort', exact: true });
  // Clicking the tree item itself would hit a folder below it, as the item holds its subtree
  const root = tree.getByRole('treeitem', { name: /^Site\b/ }).getByText('Site');
  const dateOption = page.getByRole('menuitemradio', { name: /Date/ }).first();

  // The root has the collection’s options
  await root.click();
  await expect(page).toHaveURL(/\/collections\/site$/);
  await expect(rows).toHaveText([/^\s*About/, /^\s*News/]);
  await sortButton.click();
  await expect(page.getByRole('menuitemradio', { name: /Title/ }).first()).toBeVisible();
  await expect(dateOption).toBeHidden();
  await page.keyboard.press('Escape');

  // The folder shows the date, newest first
  await tree.getByText('News').click();
  await expect(rows).toHaveText([/2026-03-01 - Beta/, /2026-02-01 - Alpha/]);
  await cms.chooseMenuItem(sortButton, page.getByRole('menuitemradio', { name: /Title.*A to Z/ }));
  await expect(rows).toHaveText([/2026-02-01 - Alpha/, /2026-03-01 - Beta/]);
  await cms.chooseMenuItem(sortButton, page.getByRole('menuitemradio', { name: /Title.*Z to A/ }));
  await expect(rows).toHaveText([/Beta/, /Alpha/]);

  // The sort picked in the folder stays there
  await root.click();
  await expect(rows).toHaveText([/^\s*About/, /^\s*News/]);
  await sortButton.click();
  await expect(page.getByRole('menuitemradio', { name: /Title.*A to Z/ })).toBeChecked();
  await page.keyboard.press('Escape');

  await tree.getByText('News').click();
  await sortButton.click();
  await expect(page.getByRole('menuitemradio', { name: /Title.*Z to A/ })).toBeChecked();
});
