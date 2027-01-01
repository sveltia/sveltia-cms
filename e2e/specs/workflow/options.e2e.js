import { openEntryPullRequest, post, WORKFLOW_CONFIG } from '../../fixtures/configs/workflow.js';
import { expect, GITHUB_CONFIG, test } from '../../fixtures/test.js';
import {
  getCard,
  getEditor,
  getEntryRows,
  getOpenedURL,
  openBoard,
  openEntry,
} from '../../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 */

test.beforeEach(async ({ github }) => {
  github.commit({ 'content/posts/first-post.md': post('First Post', 'Hello, world!') });
});

/**
 * Create an entry in the collection shown and save it, leaving it a draft if the collection uses
 * Editorial Workflow.
 * @param {Page} page Page.
 * @param {object} args Arguments.
 * @param {string} args.title Title.
 * @param {string} args.body Body.
 * @param {boolean} [args.workflow] Whether the collection uses Editorial Workflow, which asks
 * whether to send the entry for review once it’s saved.
 * @param {'Later' | 'Send for Review'} [args.answer] Answer to that question.
 */
const createEntry = async (page, { title, body, workflow = true, answer = 'Later' }) => {
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);

  await editor.getByRole('textbox', { name: 'Title' }).fill(title);
  await editor.getByRole('textbox', { name: 'Body' }).fill(body);
  await editor.getByRole('button', { name: 'Save' }).click();

  if (workflow) {
    await page
      .getByRole('alertdialog', { name: 'Send for Review' })
      .getByRole('button', { name: answer })
      .click();
  }
};

test.describe('with `cms_label_prefix`', () => {
  test.use({
    config: {
      ...WORKFLOW_CONFIG,
      backend: { ...WORKFLOW_CONFIG.backend, cms_label_prefix: 'site-cms/' },
    },
  });

  test('labels a pull request with the prefix', async ({ cms, github, page }) => {
    await cms.open();
    await createEntry(page, { title: 'Second Post', body: 'Coming soon.' });

    await expect
      .poll(() => github.pullRequests)
      .toMatchObject([{ head: 'cms/posts/second-post', labels: ['site-cms/draft'] }]);
  });

  test('still reads a pull request labelled with the default prefix', async ({
    cms,
    github,
    page,
  }) => {
    const pullRequest = openEntryPullRequest(github, {
      slug: 'second-post',
      files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
      status: 'pending_review',
    });

    await cms.open();
    await openEntry(page, 'Second Post');
    await cms.chooseMenuItem(
      page.getByRole('button', { name: /Status: .*In Review/ }),
      page.getByRole('menuitem', { name: 'Mark as Ready' }),
    );

    // The old label is replaced rather than kept alongside the new one
    await expect.poll(() => pullRequest.labels).toEqual(['site-cms/pending_publish']);
  });
});

test.describe('with a pull request from Decap CMS', () => {
  test.use({ config: WORKFLOW_CONFIG });

  test('lists the entry and relabels it when its status changes', async ({ cms, github, page }) => {
    const pullRequest = openEntryPullRequest(github, {
      slug: 'second-post',
      files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
      status: 'pending_review',
    });

    pullRequest.labels = ['decap-cms/pending_review'];

    await cms.open();
    await expect(getEntryRows(page)).toHaveText([
      /Unpublished Entries/,
      /Second Post.*In Review/,
      /Published Entries/,
      /First Post/,
    ]);
    await openEntry(page, 'Second Post');
    await cms.chooseMenuItem(
      page.getByRole('button', { name: /Status: .*In Review/ }),
      page.getByRole('menuitem', { name: 'Mark as Ready' }),
    );

    await expect.poll(() => pullRequest.labels).toEqual(['sveltia-cms/pending_publish']);
  });
});

test.describe('with Editorial Workflow on a single collection', () => {
  test.use({
    config: {
      ...GITHUB_CONFIG,
      collections: [
        { ...GITHUB_CONFIG.collections[0], publish_mode: 'editorial_workflow' },
        {
          ...GITHUB_CONFIG.collections[0],
          name: 'notes',
          label: 'Notes',
          label_singular: 'Note',
          folder: 'content/notes',
        },
      ],
    },
  });

  test('commits an entry of another collection directly', async ({ cms, github, page }) => {
    await cms.open();
    await createEntry(page, { title: 'Second Post', body: 'Coming soon.' });

    await expect
      .poll(() => github.pullRequests)
      .toMatchObject([{ head: 'cms/posts/second-post', labels: ['sveltia-cms/draft'] }]);

    await page.getByRole('treeitem', { name: 'Notes' }).click();
    await createEntry(page, { title: 'Reminder', body: 'Water the plants.', workflow: false });

    await expect
      .poll(() => github.readFile('content/notes/reminder.md'))
      .toBe(post('Reminder', 'Water the plants.'));
    expect(github.pullRequests).toHaveLength(1);
    expect(github.readFile('content/posts/second-post.md')).toBeUndefined();
  });
});

test.describe('with `publish: false` on the collection', () => {
  test.use({
    config: {
      ...WORKFLOW_CONFIG,
      collections: [{ ...WORKFLOW_CONFIG.collections[0], publish: false }],
    },
  });

  test('moves an entry to Ready without offering to publish it', async ({ cms, github, page }) => {
    const pullRequest = openEntryPullRequest(github, {
      slug: 'second-post',
      files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
      status: 'pending_review',
    });

    await cms.open();

    const editor = await openEntry(page, 'Second Post');

    await cms.chooseMenuItem(
      page.getByRole('button', { name: /Status: .*In Review/ }),
      page.getByRole('menuitem', { name: 'Mark as Ready' }),
    );

    await expect.poll(() => pullRequest.labels).toEqual(['sveltia-cms/pending_publish']);
    await expect(page.getByRole('button', { name: /Status: .*Ready/ })).toBeVisible();
    await expect(editor.getByRole('button', { name: 'Publish Entry' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Cancel Editing' }).click();
    await page.getByRole('radio', { name: 'Editorial Workflow' }).click();

    const card = page
      .getByRole('list', { name: 'Ready' })
      .getByRole('listitem')
      .filter({ has: page.getByRole('button', { name: 'Second Post' }) });

    await expect(card).toBeVisible();
    await expect(card.getByRole('button', { name: 'Publish Entry' })).toHaveCount(0);
  });
});

test.describe('with a `limit` on the collection', () => {
  test.use({
    config: {
      ...WORKFLOW_CONFIG,
      collections: [{ ...WORKFLOW_CONFIG.collections[0], limit: 2 }],
    },
  });

  test('counts a draft that was never published toward the limit', async ({
    cms,
    github,
    page,
  }) => {
    openEntryPullRequest(github, {
      slug: 'second-post',
      files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
    });

    await cms.open();

    const collection = page.getByRole('main', { name: /Posts.*Collection/ });

    await expect(collection.getByRole('row', { name: /^Second Post/ })).toBeVisible();
    await expect(collection.getByRole('button', { name: 'Create New Entry' })).toBeDisabled();
    await expect(collection.getByRole('status')).toHaveText(
      /You cannot add new entries to this collection because it has reached its limit of 2 entries\./,
    );

    const menu = page.getByRole('menu', { name: 'Create Entry or Assets' });

    await cms.openPopup(page.getByRole('button', { name: 'Create Entry or Assets' }), menu);
    await expect(menu.getByRole('menuitem', { name: 'Post' })).toBeDisabled();
  });
});

test.describe('with `allow_incomplete_drafts: false`', () => {
  test.use({
    config: {
      ...WORKFLOW_CONFIG,
      publish_mode: { type: 'editorial_workflow', allow_incomplete_drafts: false },
    },
  });

  test('refuses to save a draft until its required fields are filled in', async ({
    cms,
    github,
    page,
  }) => {
    await cms.open();
    await page.getByRole('button', { name: 'Create New Entry' }).first().click();

    const editor = getEditor(page);

    await editor.getByRole('textbox', { name: 'Title' }).fill('Second Post');
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect(
      page.getByRole('alert').filter({ hasText: 'One field has an error.' }),
    ).toBeVisible();
    expect(github.pullRequests).toEqual([]);

    await editor.getByRole('textbox', { name: 'Body' }).fill('Coming soon.');
    await editor.getByRole('button', { name: 'Save' }).click();
    await page
      .getByRole('alertdialog', { name: 'Send for Review' })
      .getByRole('button', { name: 'Later' })
      .click();

    await expect
      .poll(() => github.pullRequests)
      .toMatchObject([{ head: 'cms/posts/second-post', labels: ['sveltia-cms/draft'] }]);
    // The refused save sent nothing, even later in the background: the complete entry is the only
    // commit the CMS asked for
    expect(github.received).toHaveLength(1);
    expect(github.readFile('content/posts/second-post.md', 'cms/posts/second-post')).toBe(
      post('Second Post', 'Coming soon.'),
    );
  });
});

/**
 * Accessible names of the controls that open a pull request on GitHub. The service name is wrapped
 * in bidi isolates.
 */
const VIEW_LINK = /^View on .*GitHub/;
const REVIEW_LINK = /^Review on .*GitHub/;
const ANY_LINK = /^(View|Review) on .*GitHub/;

test.describe('with `external_review`', () => {
  test.use({
    config: {
      ...WORKFLOW_CONFIG,
      publish_mode: { type: 'editorial_workflow', external_review: true },
    },
  });

  // The pull request opens on GitHub in a new tab, which isn’t loaded for real
  test.beforeEach(async ({ page }) => {
    await page.context().route('https://github.com/**', (route) => route.fulfill({ body: '' }));
  });

  test('has an entry merged on GitHub rather than publishing it', async ({ cms, github, page }) => {
    await cms.open();
    await createEntry(page, {
      title: 'Second Post',
      body: 'Coming soon.',
      answer: 'Send for Review',
    });

    await expect
      .poll(() => github.pullRequests)
      .toMatchObject([{ draft: false, labels: ['sveltia-cms/pending_review'] }]);

    const [pullRequest] = github.pullRequests;
    const url = `https://github.com/${github.owner}/${github.repo}/pull/${pullRequest.number}`;
    let board = await openBoard(page);
    let card = getCard(board.getByRole('list', { name: 'In Review' }), 'Second Post');

    // The pull request is the user’s own, so there’s nothing for them to review
    await expect(card.getByRole('button', { name: VIEW_LINK })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Publish Entry' })).toHaveCount(0);

    await card.getByRole('button', { name: 'Second Post' }).click();

    const editor = getEditor(page);
    const editorLink = editor.getByRole('button', { name: VIEW_LINK });

    await expect(editorLink).toBeVisible();
    await expect(editor.getByRole('button', { name: 'Publish Entry' })).toHaveCount(0);

    await cms.changeStatus(/Status: .*In Review/, 'Ready');
    await expect.poll(() => pullRequest.labels).toEqual(['sveltia-cms/pending_publish']);
    await expect(editor.getByRole('button', { name: /Status: .*Ready/ })).toBeVisible();
    await expect(editorLink).toBeVisible();
    await expect(editor.getByRole('button', { name: 'Publish Entry' })).toHaveCount(0);
    expect(await getOpenedURL(page, editorLink)).toBe(url);

    await page.getByRole('button', { name: 'Cancel Editing' }).click();
    board = await openBoard(page);
    card = getCard(board.getByRole('list', { name: 'Ready' }), 'Second Post');

    const cardLink = card.getByRole('button', { name: VIEW_LINK });

    await expect(cardLink).toBeVisible();
    await expect(card.getByRole('button', { name: 'Publish Entry' })).toHaveCount(0);
    expect(await getOpenedURL(page, cardLink)).toBe(url);
    expect(pullRequest.state).toBe('open');

    github.mergePullRequest(pullRequest);
    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'The board is up to date.' }),
    ).toBeVisible();
    await expect(board.getByRole('listitem')).toHaveCount(0);

    await page.getByRole('radio', { name: 'Contents' }).click();
    await expect(getEntryRows(page)).toHaveText([/First Post/, /Second Post/]);
    await expect(getEntryRows(page).locator('.status-badge')).toHaveCount(0);
  });

  test('links to the pull request of a draft from the editor options menu only', async ({
    cms,
    github,
    page,
  }) => {
    const pullRequest = openEntryPullRequest(github, {
      slug: 'second-post',
      files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
    });

    await cms.open();

    const board = await openBoard(page);
    const card = getCard(board.getByRole('list', { name: 'Drafts' }), 'Second Post');

    await expect(card).toBeVisible();
    await expect(card.getByRole('button', { name: ANY_LINK })).toHaveCount(0);

    await card.getByRole('button', { name: 'Second Post' }).click();

    const editor = getEditor(page);

    await expect(editor.getByRole('button', { name: /Status: .*Draft/ })).toBeVisible();
    await expect(editor.getByRole('button', { name: ANY_LINK })).toHaveCount(0);

    const menuItem = page.getByRole('menuitem', { name: VIEW_LINK });

    await cms.openPopup(page.getByRole('button', { name: 'Show Editor Options' }), menuItem);
    expect(await getOpenedURL(page, menuItem)).toBe(
      `https://github.com/${github.owner}/${github.repo}/pull/${pullRequest.number}`,
    );
  });

  test('has a pending deletion merged on GitHub, but still cancels it here', async ({
    cms,
    github,
    page,
  }) => {
    const pullRequest = openEntryPullRequest(github, {
      slug: 'first-post',
      files: { 'content/posts/first-post.md': null },
      status: 'pending_deletion',
    });

    pullRequest.author = github.colleague;

    await cms.open();

    const board = await openBoard(page);
    const card = getCard(board, 'First Post');

    await expect(card.getByRole('button', { name: REVIEW_LINK })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Delete Entry' })).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Cancel Deletion' })).toBeVisible();

    await card.getByRole('button', { name: 'First Post' }).click();

    const editor = getEditor(page);
    const editorLink = editor.getByRole('button', { name: REVIEW_LINK });

    await expect(editorLink).toBeVisible();
    await expect(editor.getByRole('button', { name: 'Delete Entry' })).toHaveCount(0);
    expect(await getOpenedURL(page, editorLink)).toBe(
      `https://github.com/${github.owner}/${github.repo}/pull/${pullRequest.number}`,
    );

    await cms.chooseMenuItem(
      page.getByRole('button', { name: 'Show Editor Options' }),
      page.getByRole('menuitem', { name: 'Cancel Deletion' }),
    );
    await page
      .getByRole('alertdialog', { name: 'Cancel Deletion' })
      .getByRole('button', { name: 'Cancel Deletion' })
      .click();

    await expect.poll(() => pullRequest.state).toBe('closed');
    expect(github.readFile('content/posts/first-post.md')).toBe(
      post('First Post', 'Hello, world!'),
    );
  });
});
