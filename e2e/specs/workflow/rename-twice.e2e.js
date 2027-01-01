import { NESTED_CONFIG } from '../../fixtures/configs/nested.js';
import { WORKFLOW_CONFIG } from '../../fixtures/configs/workflow.js';
import { expect, test } from '../../fixtures/test.js';
import {
  confirmMarkingAsReady,
  editSlug,
  getCard,
  getEditor,
  openBoard,
  openEntry,
} from '../../fixtures/ui.js';

/**
 * @import { Page } from '@playwright/test';
 * @import { CMS } from '../../fixtures/test.js';
 * @import { MockGitHub } from '../../fixtures/github.js';
 */

/**
 * A shop with Editorial Workflow. Posts refer to a product with a Relation field, and products
 * refer back to a featured post, which can be edited on the fly from a product. The pages are
 * nested, each in a folder of its own.
 */
const CONFIG = {
  ...WORKFLOW_CONFIG,
  media_folder: NESTED_CONFIG.media_folder,
  public_folder: NESTED_CONFIG.public_folder,
  collections: [
    {
      name: 'products',
      label: 'Products',
      label_singular: 'Product',
      folder: 'content/products',
      create: true,
      preview_path: 'shop/{{slug}}',
      fields: [
        { name: 'title', label: 'Title' },
        {
          name: 'featured',
          label: 'Featured',
          widget: 'relation',
          collection: 'posts',
          value_field: '{{slug}}',
          search_fields: ['title'],
          display_fields: ['title'],
          required: false,
        },
      ],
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
          required: false,
        },
        { name: 'rating', label: 'Rating', widget: 'number', value_type: 'float', required: false },
      ],
    },
    {
      ...NESTED_CONFIG.collections[0],
      fields: [
        ...NESTED_CONFIG.collections[0].fields,
        { name: 'rating', label: 'Rating', widget: 'number', value_type: 'float', required: false },
      ],
    },
  ],
};

test.use({ config: CONFIG });

const PRODUCT = 'content/products';
const POST = 'content/posts/hello.md';

/**
 * Get the text of the post referring to the product with the given slug. The comment and the float
 * value are only written back if what’s remembered about the file follows along.
 * @param {string} slug Product slug.
 * @param {string} [title] Post title.
 * @returns {string} File content.
 */
const post = (slug, title = 'Hello') =>
  `---\n# Keep this comment\n\ntitle: ${title}\nproduct: ${slug}\nrating: 4.0\n---\n`;

/**
 * Get the text of a page.
 * @param {string} title Title.
 * @returns {string} File content.
 */
const pageText = (title) => `---\n# Keep this comment\n\ntitle: ${title}\nrating: 4.0\n---\n`;
const PUBLISHED_POST = post('drill');
const PRODUCT_TEXT = '---\ntitle: Drill\nfeatured: hello\n---\n';

test.beforeEach(({ github }) => {
  github.commit({
    [`${PRODUCT}/drill.md`]: PRODUCT_TEXT,
    [POST]: PUBLISHED_POST,
    'content/pages/index.md': pageText('Home'),
    'content/pages/about/index.md': pageText('About Us'),
    'content/pages/about/team/index.md': pageText('Our Team'),
    'content/pages/contact/index.md': pageText('Contact'),
    'content/pages/contact/staff/index.md': pageText('Staff'),
    'content/pages/news/index.md': pageText('News'),
    'content/pages/news/archive/index.md': pageText('Archive'),
  });
});

/**
 * Load the CMS again, so everything is read from the repository and its pull requests, and wait
 * for the pull request to be listed.
 * @param {Page} page Page.
 * @param {string} title Title of the entry in the pull request.
 */
const reload = async (page, title) => {
  await page.goto(page.url().split('#')[0]);
  await page.reload();
  await expect(getCard(await openBoard(page), title)).toBeVisible();
  await page.getByRole('radio', { name: 'Contents' }).click();
};

/**
 * Save the open entry, leaving it as a draft.
 * @param {Page} page Page.
 */
const saveDraft = async (page) => {
  await getEditor(page).getByRole('button', { name: 'Save', exact: true }).click();
  await page
    .getByRole('alertdialog', { name: 'Send for Review' })
    .getByRole('button', { name: 'Later' })
    .click();
  await expect(getEditor(page)).toBeHidden();
};

/**
 * Open the product.
 * @param {Page} page Page.
 */
const openProduct = async (page) => {
  await openEntry(page, 'Drill', { collection: 'Products', checkTitle: false });
};

/**
 * Give the product another slug, then save it as a draft.
 * @param {CMS} cms CMS.
 * @param {Page} page Page.
 * @param {string} slug New slug.
 */
const renameProduct = async (cms, page, slug) => {
  await openProduct(page);
  await editSlug(cms, page, slug);
  await saveDraft(page);
};

/**
 * Wait for the branch to have the product at the given slug.
 * @param {MockGitHub} github GitHub mock.
 * @param {string} branch Branch name.
 * @param {string} slug Product slug.
 */
const expectProductAt = async (github, branch, slug) => {
  await expect.poll(() => github.readFile(`${PRODUCT}/${slug}.md`, branch)).toBeDefined();
};

/**
 * Publish the entry open in the editor.
 * @param {CMS} cms CMS.
 * @param {Page} page Page.
 * @param {MockGitHub} github GitHub mock.
 * @param {string} [listed] Path of the file listed as published along with the entry, if any.
 */
const publish = async (cms, page, github, listed) => {
  await cms.chooseMenuItem(
    page.getByRole('button', { name: /Status: .*Draft/ }),
    page.getByRole('menuitem', { name: 'Mark as Ready' }),
  );

  if (listed) {
    await confirmMarkingAsReady(page, listed);
  }

  await expect(page.getByRole('button', { name: /Status: .*Ready/ })).toBeVisible();
  await page.getByRole('button', { name: 'Publish Entry' }).click();
  await page
    .getByRole('alertdialog', { name: 'Publish Entry' })
    .getByRole('button', { name: 'Publish', exact: true })
    .click();
  await expect.poll(() => github.pullRequests[0]?.state).toBe('merged');
};

[false, true].forEach((reloading) => {
  test.describe(reloading ? 'after a reload' : 'without a reload', () => {
    const branch = 'cms/products/power-drill';

    test.describe('a renamed entry', () => {
      test.beforeEach(async ({ cms, github, page }) => {
        await cms.open();
        await renameProduct(cms, page, 'power-drill');
        await expectProductAt(github, branch, 'power-drill');
        expect(github.readFile(POST, branch)).toBe(post('power-drill'));
      });

      test('follows a second rename in the referring entry', async ({ cms, github, page }) => {
        if (reloading) {
          await reload(page, 'Drill');
        }

        await renameProduct(cms, page, 'hammer-drill');
        await expectProductAt(github, branch, 'hammer-drill');
        expect(github.readFile(POST, branch)).toBe(post('hammer-drill'));
        expect(github.readFile(`${PRODUCT}/power-drill.md`, branch)).toBeUndefined();

        // A third rename works from the second one
        await renameProduct(cms, page, 'mega-drill');
        await expectProductAt(github, branch, 'mega-drill');
        expect(github.readFile(POST, branch)).toBe(post('mega-drill'));

        await openProduct(page);
        await publish(cms, page, github, POST);
        expect(github.readFile(POST)).toBe(post('mega-drill'));
        expect(github.readFile(`${PRODUCT}/drill.md`)).toBeUndefined();
        // Only the published path is listed, not the ones the entry only had in the pull request
        expect(github.readFile(`${PRODUCT}/mega-drill.md`)).toBe(
          '---\naliases:\n  - /shop/drill\ntitle: Drill\nfeatured: hello\n---\n',
        );
      });

      test('puts the referring entry back when the name is given back', async ({
        cms,
        github,
        page,
      }) => {
        if (reloading) {
          await reload(page, 'Drill');
        }

        await renameProduct(cms, page, 'drill');
        await expectProductAt(github, branch, 'drill');
        expect(github.readFile(POST, branch)).toBe(PUBLISHED_POST);
        expect(github.readFile(`${PRODUCT}/power-drill.md`, branch)).toBeUndefined();

        await openProduct(page);
        await publish(cms, page, github);
        expect(github.readFile(POST)).toBe(PUBLISHED_POST);
        expect(github.readFile(`${PRODUCT}/drill.md`)).toBe(PRODUCT_TEXT);
      });

      test('keeps the edits of a referring entry edited from the product', async ({
        cms,
        github,
        page,
      }) => {
        await openProduct(page);
        await getEditor(page)
          .getByRole('button', { name: /Edit.*Hello/ })
          .click();

        const dialog = page.getByRole('dialog', { name: /Editing.*Post/ });

        await dialog.getByRole('textbox', { name: 'Title' }).fill('Hi');
        await dialog.getByRole('button', { name: 'Update' }).click();
        await expect(dialog).toBeHidden();
        await saveDraft(page);
        await expect.poll(() => github.readFile(POST, branch)).toBe(post('power-drill', 'Hi'));

        if (reloading) {
          await reload(page, 'Drill');
        }

        await renameProduct(cms, page, 'hammer-drill');
        await expectProductAt(github, branch, 'hammer-drill');
        expect(github.readFile(POST, branch)).toBe(post('hammer-drill', 'Hi'));

        await renameProduct(cms, page, 'drill');
        await expectProductAt(github, branch, 'drill');
        expect(github.readFile(POST, branch)).toBe(post('drill', 'Hi'));

        await openProduct(page);
        await publish(cms, page, github, POST);
        expect(github.readFile(POST)).toBe(post('drill', 'Hi'));
      });
    });

    test('moves the entries below a nested entry moved again', async ({ cms, github, page }) => {
      /**
       * Open the “About Us” page from the board, which lists it wherever it is.
       */
      const openPage = async () => {
        const board = await openBoard(page);

        await getCard(board, 'About Us').getByRole('button', { name: 'About Us' }).click();
        await expect(getEditor(page)).toBeVisible();
      };

      /**
       * Move the “About Us” page to the given folder, then save it as a draft.
       * @param {string} folder Name of the parent folder.
       */
      const move = async (folder) => {
        // The page has no pull request to be listed by before its first move
        if (github.pullRequests.length) {
          await openPage();
        } else {
          await openEntry(page, 'About Us', { collection: 'Pages', checkTitle: false });
        }

        await page.getByRole('button', { name: 'Parent Folder' }).click();
        await page
          .locator('dialog.modal:not([inert])')
          .getByRole('tree', { name: 'Parent Folder' })
          .getByText(folder, { exact: true })
          .click();
        await saveDraft(page);
      };

      const pagesBranch = 'cms/pages/contact%2Fabout%2Findex';

      /**
       * Wait for the team page to be in the given folder on the branch, and nowhere else.
       * @param {string} folder Folder of the “About Us” page.
       */
      const expectTeamIn = async (folder) => {
        const paths = ['', 'contact/', 'news/'].map(
          (parent) => `content/pages/${parent}about/team/index.md`,
        );

        const expected = `content/pages/${folder}about/team/index.md`;

        await expect
          .poll(() => paths.filter((path) => github.readFile(path, pagesBranch) !== undefined))
          .toEqual([expected]);
        expect(github.readFile(expected, pagesBranch)).toBe(pageText('Our Team'));
      };

      await cms.open();
      await move('Contact');
      await expectTeamIn('contact/');

      if (reloading) {
        await reload(page, 'About Us');
      }

      await move('News');
      await expectTeamIn('news/');
      await move('Pages');
      await expectTeamIn('');
      await move('Contact');
      await expectTeamIn('contact/');

      await openPage();
      await publish(cms, page, github);
      expect(github.readFile('content/pages/about/team/index.md')).toBeUndefined();
      expect(github.readFile('content/pages/contact/about/team/index.md')).toBe(
        pageText('Our Team'),
      );
    });
  });
});
