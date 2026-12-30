import { post, WORKFLOW_CONFIG } from '../../fixtures/configs/workflow.js';
import { expect, test } from '../../fixtures/test.js';
import { editSlug, expectFile, getEditor, openEntry, saveEntry } from '../../fixtures/ui.js';

/**
 * @import { Page } from '@playwright/test';
 * @import { CMS } from '../../fixtures/test.js';
 * @import { MockGitHub } from '../../fixtures/github.js';
 */

/**
 * A shop whose products have a page each, and posts linking to them.
 */
const COLLECTIONS = [
  { name: 'products', label: 'Products', preview_path: 'shop/{{slug}}' },
  { name: 'posts', label: 'Posts' },
].map((collection) => ({
  ...collection,
  folder: `content/${collection.name}`,
  create: true,
  fields: [
    { name: 'title', label: 'Title' },
    { name: 'body', label: 'Body', widget: 'markdown' },
  ],
}));

const PRODUCT = 'content/products';
const POST = 'content/posts/hello.md';

/**
 * Get the text of the post linking to the product with the given slug, in all the forms a link can
 * take. The code span and the image are not links, so they keep the first URL.
 * @param {string} slug Product slug.
 * @returns {string} File content.
 */
const linkingPost = (slug) =>
  post(
    'Hello',
    [
      `See [a](/shop/${slug}/?x=1#y "t") and [b][ref].`,
      `<a href="/shop/${slug}">c</a>`,
      '`[code](/shop/drill)`',
      '![image](/shop/drill)',
      `[ref]: /shop/${slug}`,
    ].join('\n\n'),
  );

/**
 * Get the text of the product, which links to its own page.
 * @param {string} slug Product slug.
 * @param {string[]} [aliases] Former paths of the page.
 * @returns {string} File content.
 */
const product = (slug, aliases = []) => {
  const list = aliases.length
    ? `aliases:\n${aliases.map((alias) => `  - ${alias}\n`).join('')}`
    : '';

  return `---\n${list}title: Drill\n---\n\nSee [this drill](/shop/${slug}).\n`;
};

const FILES = { [`${PRODUCT}/drill.md`]: product('drill'), [POST]: linkingPost('drill') };

/**
 * Open the product.
 * @param {Page} page Page.
 */
const openProduct = async (page) => {
  await openEntry(page, 'Drill', { collection: 'Products' });
};

test.describe('without Editorial Workflow', () => {
  test.use({
    config: {
      backend: { name: 'test-repo' },
      media_folder: 'static/images',
      collections: COLLECTIONS,
    },
  });

  test('updates the links to a renamed entry, its own included', async ({ cms, page }) => {
    await cms.start(FILES);
    await openProduct(page);
    await editSlug(cms, page, 'power-drill');
    await saveEntry(getEditor(page));

    await expectFile(
      cms,
      `${PRODUCT}/power-drill.md`,
      product('power-drill', ['/shop/drill']),
      `${PRODUCT}/drill.md`,
    );
    await expectFile(cms, POST, linkingPost('power-drill'));
  });
});

test.describe('with Editorial Workflow', () => {
  const branch = 'cms/products/power-drill';

  test.use({ config: { ...WORKFLOW_CONFIG, collections: COLLECTIONS } });

  /**
   * Give the product another slug, save it as a draft, and wait for the branch to have it.
   * @param {CMS} cms CMS.
   * @param {Page} page Page.
   * @param {MockGitHub} github GitHub mock.
   * @param {string} slug New slug.
   */
  const renameProduct = async (cms, page, github, slug) => {
    await openProduct(page);
    await editSlug(cms, page, slug);
    await getEditor(page).getByRole('button', { name: 'Save', exact: true }).click();
    await page
      .getByRole('alertdialog', { name: 'Send for Review' })
      .getByRole('button', { name: 'Later' })
      .click();
    await expect(getEditor(page)).toBeHidden();
    await expect.poll(() => github.readFile(`${PRODUCT}/${slug}.md`, branch)).toBeDefined();
  };

  test.beforeEach(async ({ cms, github, page }) => {
    github.commit(FILES);
    await cms.open();
    await renameProduct(cms, page, github, 'power-drill');
  });

  test('commits the linking entry to the pull request, and publishes it', async ({
    cms,
    github,
    page,
  }) => {
    // The links are updated in the same commit as the rename, and only there until it’s published
    expect([...github.getHead(branch).paths]).toEqual(
      expect.arrayContaining([`${PRODUCT}/power-drill.md`, POST]),
    );
    expect(github.readFile(POST, branch)).toBe(linkingPost('power-drill'));
    expect(github.readFile(`${PRODUCT}/power-drill.md`, branch)).toBe(
      product('power-drill', ['/shop/drill']),
    );
    expect(github.readFile(POST)).toBe(linkingPost('drill'));

    await renameProduct(cms, page, github, 'hammer-drill');
    await expect.poll(() => github.readFile(POST, branch)).toBe(linkingPost('hammer-drill'));
    expect(github.readFile(`${PRODUCT}/power-drill.md`, branch)).toBeUndefined();

    await openProduct(page);
    await cms.changeStatus(/Status: .*Draft/, 'Ready');
    await expect(page.getByRole('button', { name: /Status: .*Ready/ })).toBeVisible();
    await page.getByRole('button', { name: 'Publish Entry' }).click();
    await page
      .getByRole('alertdialog', { name: 'Publish Entry' })
      .getByRole('button', { name: 'Publish', exact: true })
      .click();
    await expect.poll(() => github.pullRequests[0]?.state).toBe('merged');

    expect(github.readFile(POST)).toBe(linkingPost('hammer-drill'));
    expect(github.readFile(`${PRODUCT}/hammer-drill.md`)).toBe(
      product('hammer-drill', ['/shop/drill']),
    );
    expect(github.readFile(`${PRODUCT}/drill.md`)).toBeUndefined();
    expect(github.readFile(`${PRODUCT}/power-drill.md`)).toBeUndefined();
  });

  test('puts the linking entry back when the name is given back', async ({ cms, github, page }) => {
    expect(github.readFile(POST, branch)).toBe(linkingPost('power-drill'));

    await renameProduct(cms, page, github, 'drill');
    await expect.poll(() => github.readFile(POST, branch)).toBe(linkingPost('drill'));
    expect(github.readFile(`${PRODUCT}/drill.md`, branch)).toBe(product('drill'));
    expect(github.readFile(`${PRODUCT}/power-drill.md`, branch)).toBeUndefined();
    expect(github.getPullRequestFiles(github.pullRequests[0])).toEqual([]);
  });
});
