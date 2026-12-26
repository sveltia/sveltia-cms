import { openEntryPullRequest, post, WORKFLOW_CONFIG } from '../../fixtures/configs/workflow.js';
import { expect, test } from '../../fixtures/test.js';
import { getCard, getEditor, getEntryRows, openBoard, openCollection } from '../../fixtures/ui.js';

test.use({ config: WORKFLOW_CONFIG });

test.beforeEach(async ({ github }) => {
  github.commit({ 'content/posts/first-post.md': post('First Post', 'Hello, world!') });
});

test('moves an entry to another stage by dragging its card', async ({ cms, github, page }) => {
  const pullRequest = openEntryPullRequest(github, {
    slug: 'second-post',
    files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
  });

  await cms.open();

  const board = await openBoard(page);
  const inReview = board.getByRole('list', { name: 'In Review' });

  await getCard(board, 'Second Post').dragTo(inReview);

  await expect(getCard(inReview, 'Second Post')).toBeVisible();
  await expect
    .poll(() => ({ labels: pullRequest.labels, draft: pullRequest.draft }))
    .toEqual({ labels: ['sveltia-cms/pending_review'], draft: false });

  await getCard(board, 'Second Post').dragTo(board.getByRole('list', { name: 'Ready' }));

  await expect.poll(() => pullRequest.labels).toEqual(['sveltia-cms/pending_publish']);
});

test('counts the entries in review on the Editorial Workflow button', async ({
  cms,
  github,
  page,
}) => {
  openEntryPullRequest(github, {
    slug: 'second-post',
    files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
  });
  openEntryPullRequest(github, {
    slug: 'third-post',
    files: { 'content/posts/third-post.md': post('Third Post', 'Coming later.') },
    status: 'pending_review',
  });

  await cms.open();

  const button = page.getByRole('radio', { name: 'Editorial Workflow' });

  await expect(button).toHaveAccessibleName('Editorial Workflow (1 in review)');

  const board = await openBoard(page);

  await getCard(board, 'Second Post').dragTo(board.getByRole('list', { name: 'In Review' }));
  await expect(button).toHaveAccessibleName('Editorial Workflow (2 in review)');
  await expect(button).toHaveText(/2\s*$/);

  await getCard(board, 'Second Post').dragTo(board.getByRole('list', { name: 'Ready' }));
  await expect(button).toHaveAccessibleName('Editorial Workflow (1 in review)');

  await getCard(board, 'Third Post').dragTo(board.getByRole('list', { name: 'Drafts' }));
  await expect(button).toHaveAccessibleName('Editorial Workflow');
  await expect(button).not.toHaveText(/\d/);
});

test('publishes an entry from its card', async ({ cms, github, page }) => {
  const pullRequest = openEntryPullRequest(github, {
    slug: 'second-post',
    files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
    status: 'pending_publish',
  });

  await cms.open();

  const board = await openBoard(page);

  // Only the last stage can be published
  await expect(
    getCard(board, 'Second Post').getByRole('button', { name: 'Publish Entry' }),
  ).toBeVisible();
  await getCard(board, 'Second Post').getByRole('button', { name: 'Publish Entry' }).click();
  await page
    .getByRole('alertdialog', { name: 'Publish Entry' })
    .getByRole('button', { name: 'Publish', exact: true })
    .click();

  await expect.poll(() => pullRequest.state).toBe('merged');
  expect(github.readFile('content/posts/second-post.md')).toBe(post('Second Post', 'Coming soon.'));
  await expect.poll(() => github.refs.has('cms/posts/second-post')).toBe(false);
});

test('offers to publish only the entries that are ready', async ({ cms, github, page }) => {
  openEntryPullRequest(github, {
    slug: 'second-post',
    files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
    status: 'pending_review',
  });

  await cms.open();

  const board = await openBoard(page);

  await expect(getCard(board, 'Second Post')).toBeVisible();
  await expect(
    getCard(board, 'Second Post').getByRole('button', { name: 'Publish Entry' }),
  ).toHaveCount(0);
});

test('discards the changes to a published entry from its card', async ({ cms, github, page }) => {
  const pullRequest = openEntryPullRequest(github, {
    slug: 'first-post',
    files: { 'content/posts/first-post.md': post('First Post', 'Hello again!') },
  });

  await cms.open();

  const board = await openBoard(page);

  await getCard(board, 'First Post').getByRole('button', { name: 'Discard Changes' }).click();
  await page
    .getByRole('alertdialog', { name: 'Discard Changes' })
    .getByRole('button', { name: 'Discard' })
    .click();

  await expect.poll(() => pullRequest.state).toBe('closed');
  await expect.poll(() => github.refs.has('cms/posts/first-post')).toBe(false);
  expect(github.readFile('content/posts/first-post.md')).toBe(post('First Post', 'Hello, world!'));
  await expect(getCard(board, 'First Post')).toHaveCount(0);
});

test('deletes an unpublished entry from its card', async ({ cms, github, page }) => {
  const pullRequest = openEntryPullRequest(github, {
    slug: 'second-post',
    files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
  });

  await cms.open();

  const board = await openBoard(page);

  await getCard(board, 'Second Post').getByRole('button', { name: 'Delete Entry' }).click();
  await page
    .getByRole('alertdialog', { name: 'Delete Entry' })
    .getByRole('button', { name: 'Delete' })
    .click();

  await expect.poll(() => pullRequest.state).toBe('closed');
  await expect.poll(() => github.refs.has('cms/posts/second-post')).toBe(false);
  expect(github.readFile('content/posts/second-post.md')).toBeUndefined();
  await expect(getCard(board, 'Second Post')).toHaveCount(0);
});

test('opens an entry from its card', async ({ cms, github, page }) => {
  openEntryPullRequest(github, {
    slug: 'second-post',
    files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
  });

  await cms.open();

  const board = await openBoard(page);

  await board.getByRole('button', { name: 'Second Post' }).click();

  const editor = getEditor(page);

  await expect(editor.getByRole('textbox', { name: 'Title' })).toHaveValue('Second Post');
  await expect(editor.getByRole('textbox', { name: 'Body' })).toHaveValue('Coming soon.');
  await expect(page.getByRole('button', { name: /Status: .*Draft/ })).toBeVisible();
});

// @see https://github.com/sveltia/sveltia-cms/issues/1149
test.describe('with collections sharing a folder', () => {
  /**
   * Create a collection of the entries in the `content/posts` folder whose `kind` is its name.
   * @param {string} name Collection name.
   * @param {string} label Collection label.
   * @returns {object} Collection.
   */
  const createCollection = (name, label) => ({
    name,
    label,
    folder: 'content/posts',
    create: true,
    filter: { field: 'kind', value: name },
    fields: [
      { name: 'title', label: 'Title' },
      { name: 'kind', label: 'Kind', widget: 'hidden', default: name },
      { name: 'body', label: 'Body', widget: 'markdown' },
    ],
  });

  test.use({
    config: {
      ...WORKFLOW_CONFIG,
      collections: [createCollection('posts', 'Posts'), createCollection('players', 'Players')],
    },
  });

  test('lists the draft of a collection other than the first one', async ({
    cms,
    github,
    page,
  }) => {
    const branch = 'cms/players/jane';

    github.createBranch(branch, github.head.oid);
    github.commit(
      { 'content/posts/jane.md': '---\ntitle: Jane\nkind: players\n---\n\nA player.\n' },
      { branch, author: github.user, message: 'Create Player “jane”' },
    );
    github.openPullRequest({
      title: 'Create Player “jane”',
      head: branch,
      draft: true,
      labels: ['sveltia-cms/draft'],
      author: github.user,
    });

    await cms.open();

    const board = await openBoard(page);

    await expect(getCard(board.getByRole('list', { name: 'Drafts' }), 'Jane')).toBeVisible();

    await page.getByRole('radio', { name: 'Contents' }).click();
    await openCollection(page, 'Players');
    await expect(getEntryRows(page).filter({ hasText: 'Jane' })).toBeVisible();

    await openCollection(page, 'Posts');
    await expect(getEntryRows(page).filter({ hasText: 'Jane' })).toHaveCount(0);
  });
});
