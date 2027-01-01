import { post, WORKFLOW_CONFIG } from '../../fixtures/configs/workflow.js';
import { expect, GITEA_CONFIG, GITLAB_CONFIG, test } from '../../fixtures/test.js';
import {
  confirmMarkingAsReady,
  editSlug,
  expectFile,
  getEditor,
  openEntry,
  saveEntry,
} from '../../fixtures/ui.js';

/**
 * @import { Page } from '@playwright/test';
 * @import { CMS } from '../../fixtures/test.js';
 * @import { MockGitRepository } from '../../fixtures/git.js';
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
const SAW = `${PRODUCT}/saw.md`;
const BRANCH = 'cms/products/power-drill';

/**
 * Get the text of the post linking to the product with the given slug, in all the forms a link can
 * take. The code span and the image are not links, so they keep the first URL.
 * @param {string} slug Product slug.
 * @param {object} [options] Options.
 * @param {string} [options.title] Title.
 * @param {string} [options.opening] First word of the line with the first links.
 * @returns {string} File content.
 */
const linkingPost = (slug, { title = 'Hello', opening = 'See' } = {}) =>
  post(
    title,
    [
      `${opening} [a](/shop/${slug}/?x=1#y "t") and [b][ref].`,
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

/**
 * Give the product another slug, save it as a draft, and wait for the branch to have it.
 * @param {CMS} cms CMS.
 * @param {Page} page Page.
 * @param {MockGitRepository} host Git host mock.
 * @param {string} slug New slug.
 */
const renameProduct = async (cms, page, host, slug) => {
  await openProduct(page);
  await editSlug(cms, page, slug);
  await getEditor(page).getByRole('button', { name: 'Save', exact: true }).click();
  await page
    .getByRole('alertdialog', { name: 'Send for Review' })
    .getByRole('button', { name: 'Later' })
    .click();
  await expect(getEditor(page)).toBeHidden();
  await expect.poll(() => host.readFile(`${PRODUCT}/${slug}.md`, BRANCH)).toBeDefined();
};

/**
 * Move the renamed product to the Ready stage, then ask to publish it.
 * @param {CMS} cms CMS.
 * @param {Page} page Page.
 * @param {string} [listed] Path of the file listed as published along with the entry, if any.
 */
const publishProduct = async (cms, page, listed) => {
  await openProduct(page);
  await cms.changeStatus(/Status: .*Draft/, 'Ready');

  if (listed) {
    await confirmMarkingAsReady(page, listed);
  }

  await expect(page.getByRole('button', { name: /Status: .*Ready/ })).toBeVisible();
  await page.getByRole('button', { name: 'Publish Entry' }).click();
  await page
    .getByRole('alertdialog', { name: 'Publish Entry' })
    .getByRole('button', { name: 'Publish', exact: true })
    .click();
};

test.describe('with Editorial Workflow', () => {
  test.use({ config: { ...WORKFLOW_CONFIG, collections: COLLECTIONS } });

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
    expect([...github.getHead(BRANCH).paths]).toEqual(
      expect.arrayContaining([`${PRODUCT}/power-drill.md`, POST]),
    );
    expect(github.readFile(POST, BRANCH)).toBe(linkingPost('power-drill'));
    expect(github.readFile(`${PRODUCT}/power-drill.md`, BRANCH)).toBe(
      product('power-drill', ['/shop/drill']),
    );
    expect(github.readFile(POST)).toBe(linkingPost('drill'));

    await renameProduct(cms, page, github, 'hammer-drill');
    await expect.poll(() => github.readFile(POST, BRANCH)).toBe(linkingPost('hammer-drill'));
    expect(github.readFile(`${PRODUCT}/power-drill.md`, BRANCH)).toBeUndefined();

    await publishProduct(cms, page, POST);
    await expect.poll(() => github.pullRequests[0]?.state).toBe('merged');

    expect(github.readFile(POST)).toBe(linkingPost('hammer-drill'));
    expect(github.readFile(`${PRODUCT}/hammer-drill.md`)).toBe(
      product('hammer-drill', ['/shop/drill']),
    );
    expect(github.readFile(`${PRODUCT}/drill.md`)).toBeUndefined();
    expect(github.readFile(`${PRODUCT}/power-drill.md`)).toBeUndefined();
  });

  test('puts the linking entry back when the name is given back', async ({ cms, github, page }) => {
    expect(github.readFile(POST, BRANCH)).toBe(linkingPost('power-drill'));

    await renameProduct(cms, page, github, 'drill');
    await expect.poll(() => github.readFile(POST, BRANCH)).toBe(linkingPost('drill'));
    expect(github.readFile(`${PRODUCT}/drill.md`, BRANCH)).toBe(product('drill'));
    expect(github.readFile(`${PRODUCT}/power-drill.md`, BRANCH)).toBeUndefined();
    expect(github.getPullRequestFiles(github.pullRequests[0])).toEqual([]);
  });
});

/**
 * A product linking to the renamed one. Being in the same collection, the publish check doesn’t
 * take it for an entry edited along with it, so its file has to be the CMS’s rewrite.
 * @param {string} slug Slug of the product linked to.
 * @param {{ title?: string, opening?: string }} [options] See {@link linkingPost}.
 * @returns {string} File content.
 */
const saw = (slug, options) => linkingPost(slug, { title: 'Saw', ...options });

/**
 * Rename the product linked to by the other one, leaving both changes in a pull request.
 * @param {CMS} cms CMS.
 * @param {Page} page Page.
 * @param {MockGitRepository} host Git host mock.
 */
const renameLinkedProduct = async (cms, page, host) => {
  host.commit({ [`${PRODUCT}/drill.md`]: product('drill'), [SAW]: saw('drill') });
  await cms.open();
  await renameProduct(cms, page, host, 'power-drill');
  expect(host.readFile(SAW, BRANCH)).toBe(saw('power-drill'));
};

/**
 * Commit a change to the linking product as a colleague, and reload the CMS to have it.
 * @param {Page} page Page.
 * @param {MockGitRepository} host Git host mock.
 * @param {string} content New content of the file.
 */
const changeAsColleague = async (page, host, content) => {
  host.commit({ [SAW]: content });
  await page.reload();
};

/**
 * Publish the rename after a colleague has changed another part of the linking file, and check that
 * the link is updated again on the branch before the merge, so both changes are published.
 * @param {CMS} cms CMS.
 * @param {Page} page Page.
 * @param {MockGitRepository} host Git host mock.
 */
const publishAlongColleagueChange = async (cms, page, host) => {
  await renameLinkedProduct(cms, page, host);

  const { oid: saved } = host.getHead(BRANCH);

  await changeAsColleague(page, host, saw('drill', { title: 'Hand saw' }));
  await publishProduct(cms, page);

  await expect.poll(() => host.readFile(SAW)).toBe(saw('power-drill', { title: 'Hand saw' }));
  expect(host.readFile(`${PRODUCT}/power-drill.md`)).toBe(product('power-drill', ['/shop/drill']));
  expect(host.readFile(`${PRODUCT}/drill.md`)).toBeUndefined();

  // The branch got a second commit, which has been merged
  const refreshes = host.commits.filter(({ parents }) => parents[0] === saved);

  expect(refreshes.map(({ paths }) => [...paths])).toEqual([[SAW]]);
  expect(host.getAncestors(host.head.oid)).toContain(refreshes[0]);
};

test.describe('with a linking entry changed on the configured branch', () => {
  test.describe('on GitHub', () => {
    test.use({ config: { ...WORKFLOW_CONFIG, collections: COLLECTIONS } });

    test('works out the link again, and publishes it', async ({ cms, github, page }) => {
      await publishAlongColleagueChange(cms, page, github);
      expect(github.pullRequests[0].state).toBe('merged');
    });

    test('leaves a change to the line with the link to the Git host', async ({
      cms,
      github,
      page,
    }) => {
      await renameLinkedProduct(cms, page, github);
      await changeAsColleague(page, github, saw('drill', { opening: 'Read' }));
      await publishProduct(cms, page);

      await expect(page.getByRole('alert')).toContainText('Couldn’t publish the entry.');
      // The link has been updated on the branch, which now conflicts with the colleague’s change
      expect(github.readFile(SAW, BRANCH)).toBe(saw('power-drill', { opening: 'Read' }));
      expect(github.readFile(SAW)).toBe(saw('drill', { opening: 'Read' }));
      expect(github.readFile(`${PRODUCT}/drill.md`)).toBe(product('drill'));
      expect(github.pullRequests[0].state).toBe('open');
    });

    test('refuses a linking entry edited by hand on the branch', async ({ cms, github, page }) => {
      await renameLinkedProduct(cms, page, github);

      const edited = `${saw('power-drill')}\nEdited by hand.\n`;
      const { oid: head } = github.commit({ [SAW]: edited }, { branch: BRANCH });

      await changeAsColleague(page, github, saw('drill', { title: 'Hand saw' }));
      await publishProduct(cms, page);

      await expect(page.getByRole('alert')).toContainText('can’t be published here');
      expect(github.getHead(BRANCH).oid).toBe(head);
      expect(github.readFile(SAW)).toBe(saw('drill', { title: 'Hand saw' }));
      expect(github.pullRequests[0].state).toBe('open');
    });
  });

  test.describe('on GitLab', () => {
    test.use({
      config: { ...GITLAB_CONFIG, publish_mode: 'editorial_workflow', collections: COLLECTIONS },
    });

    test('works out the link again, and publishes it', async ({ cms, gitlab, page }) => {
      await publishAlongColleagueChange(cms, page, gitlab);
      expect(gitlab.mergeRequests[0].state).toBe('merged');
    });
  });

  test.describe('on Gitea', () => {
    test.use({
      config: { ...GITEA_CONFIG, publish_mode: 'editorial_workflow', collections: COLLECTIONS },
    });

    test('works out the link again, and publishes it', async ({ cms, gitea, page }) => {
      await publishAlongColleagueChange(cms, page, gitea);
      expect(gitea.pullRequests[0].merged).toBe(true);
    });
  });
});
