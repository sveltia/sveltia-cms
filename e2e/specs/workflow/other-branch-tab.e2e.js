import { WORKFLOW_CONFIG } from '../../fixtures/configs/workflow.js';
import { expect, test } from '../../fixtures/test.js';
import { editSlug, getEditor, openEntry } from '../../fixtures/ui.js';

// Posts refer to a product, so renaming the product rewrites them in its pull request. Another
// branch can be worked on in a second tab, which shares the file cache with the first one
test.use({
  config: {
    ...WORKFLOW_CONFIG,
    backend: { ...WORKFLOW_CONFIG.backend, other_branches: ['staging'] },
    collections: [
      {
        name: 'products',
        label: 'Products',
        label_singular: 'Product',
        folder: 'content/products',
        create: true,
        fields: [{ name: 'title', label: 'Title' }],
      },
      {
        name: 'posts',
        label: 'Posts',
        label_singular: 'Post',
        folder: 'content/posts',
        create: true,
        fields: [
          { name: 'title', label: 'Title' },
          {
            name: 'product',
            label: 'Product',
            widget: 'relation',
            collection: 'products',
            value_field: '{{slug}}',
            search_fields: ['title'],
            display_fields: ['title'],
          },
        ],
      },
    ],
  },
});

const PRODUCT = 'content/products/drill.md';
const POST = 'content/posts/hello.md';
const PUBLISHED_POST = '---\ntitle: Hello\nproduct: drill\n---\n';
const STAGING_POST = '---\ntitle: Hello from Staging\nproduct: drill\n---\n';

test('puts a file back as published on its own branch after another tab has loaded another one', async ({
  cms,
  github,
  page,
}) => {
  /**
   * Give the product another slug, then save it as a draft.
   * @param {string} slug New slug.
   */
  const renameProduct = async (slug) => {
    await openEntry(page, 'Drill', { collection: 'Products', checkTitle: false });
    await editSlug(cms, page, slug);
    await getEditor(page).getByRole('button', { name: 'Save', exact: true }).click();
    await page
      .getByRole('alertdialog', { name: 'Send for Review' })
      .getByRole('button', { name: 'Later' })
      .click();
    await expect(getEditor(page)).toBeHidden();
  };

  const branch = 'cms/products/power-drill';

  github.commit({ [PRODUCT]: '---\ntitle: Drill\n---\n', [POST]: PUBLISHED_POST });
  github.createBranch('staging', github.head.oid);
  github.commit({ [POST]: STAGING_POST }, { branch: 'staging' });

  await cms.open();
  await renameProduct('power-drill');
  await expect
    .poll(() => github.readFile(POST, branch))
    .toBe('---\ntitle: Hello\nproduct: power-drill\n---\n');

  const otherPage = await page.context().newPage();

  await otherPage.goto(`${cms.adminPath}?branch=staging#/collections/posts`);
  await expect(otherPage.getByRole('row', { name: /Hello from Staging/ })).toBeVisible();

  await renameProduct('drill');
  await expect.poll(() => github.readFile(PRODUCT, branch)).toBeDefined();
  expect(github.readFile(POST, branch)).toBe(PUBLISHED_POST);
});
