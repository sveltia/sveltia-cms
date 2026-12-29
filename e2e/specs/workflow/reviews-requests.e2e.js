import { post, WORKFLOW_CONFIG } from '../../fixtures/configs/workflow.js';
import { expect, test } from '../../fixtures/test.js';
import { getEditor, openBoard, openEntry } from '../../fixtures/ui.js';

/**
 * @import { MockGitHub, MockPullRequest } from '../../fixtures/github.js';
 */

/**
 * Reviews of change sets and of the files changed in the Asset Library, and feedback on an entry
 * that has moved on at the Git service.
 */

const CONFIG = {
  ...WORKFLOW_CONFIG,
  media_folder: 'static',
  public_folder: '/',
  collections: [
    {
      name: 'posts',
      label: 'Posts',
      folder: 'content/posts',
      create: true,
      fields: [
        { name: 'title', label: 'Title' },
        { name: 'body', label: 'Body', widget: 'markdown' },
      ],
    },
  ],
};

const PATH = 'content/posts/first-post.md';

/**
 * Open a pull request of the colleague, the way the CMS does.
 * @param {MockGitHub} github GitHub mock.
 * @param {object} args Arguments.
 * @param {string} args.branch Branch.
 * @param {string} args.title Title.
 * @param {Record<string, string>} args.files Files committed to the branch.
 * @returns {MockPullRequest} Pull request.
 */
const openColleagueRequest = (github, { branch, title, files }) => {
  github.createBranch(branch, github.head.oid);
  github.commit(files, { branch, author: github.colleague, message: title });

  return github.openPullRequest({
    title,
    head: branch,
    labels: ['sveltia-cms/pending_review'],
    author: github.colleague,
  });
};

test.beforeEach(async ({ github }) => {
  github.commit({ [PATH]: post('First Post', 'Hello, world!'), 'static/existing.txt': 'old' });
});

test.describe('change sets', () => {
  test.use({
    config: { ...CONFIG, publish_mode: { type: 'editorial_workflow', change_sets: true } },
  });

  test('asks for changes, then approves with a text in a single review', async ({
    cms,
    github,
    page,
  }) => {
    const pullRequest = openColleagueRequest(github, {
      branch: 'cms/=changes/spring-123456',
      title: 'Spring',
      files: { [PATH]: post('First Post Revised', 'Hello, revised world!') },
    });

    const sha = github.getPullRequestHead(pullRequest).oid;

    await cms.open();
    await openBoard(page);
    await page.getByRole('button', { name: /^Open / }).click();

    const summary = page.getByRole('textbox', { name: 'Summary' });

    await page.getByRole('button', { name: /^Comment on .?First Post Revised.?$/ }).click();
    await page
      .getByRole('textbox', { name: /^Comment on .?First Post Revised.?$/ })
      .fill('Check the title.');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await summary.fill('One thing to fix.');
    await page.getByRole('button', { name: 'Request Changes' }).click();

    await expect(page.getByText('Your review has been submitted.')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Status:.*Draft/ })).toBeVisible();
    expect(github.getReviews(pullRequest)).toMatchObject([
      { login: 'mona', state: 'changes_requested', commitId: sha },
    ]);
    expect(github.getReviews(pullRequest)[0].body).toContain(`"path":"${PATH}"`);

    await summary.fill('Fine now.');
    await page.getByRole('button', { name: 'Approve' }).click();

    await expect(page.getByRole('button', { name: /^Status:.*Ready/ })).toBeVisible();
    await expect.poll(() => pullRequest.approvals?.length).toBe(1);
    expect(pullRequest.approvals?.[0]).toHaveProperty('body', expect.stringContaining('Fine now.'));
    // The approval carries the text, with no comment review beside it
    expect(github.getReviews(pullRequest).map(({ state }) => state)).toEqual([
      'changes_requested',
      'approved',
    ]);
  });
});

test.describe('files of the Asset Library', () => {
  test.use({ config: CONFIG });

  test('takes a comment on a file from the Review dialog', async ({ cms, github, page }) => {
    const pullRequest = openColleagueRequest(github, {
      branch: 'cms/=assets/0123abcd',
      title: 'Upload note.txt',
      files: { 'static/note.txt': 'hello' },
    });

    await cms.open();

    const board = await openBoard(page);

    await board.getByRole('button', { name: 'Review', exact: true }).click();

    const dialog = page.getByRole('dialog', { name: 'Review', exact: true });

    await dialog.getByRole('button', { name: /^Comment on .?note\.txt.?$/ }).click();
    await dialog.getByRole('textbox', { name: /^Comment on .?note\.txt.?$/ }).fill('Rename it.');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await dialog.getByRole('button', { name: 'Comment', exact: true }).click();

    await expect(page.getByText('Your review has been submitted.')).toBeVisible();
    await expect(dialog).toBeHidden();
    expect(github.getReviews(pullRequest)).toMatchObject([{ state: 'commented' }]);

    const [{ body }] = github.getReviews(pullRequest);

    expect(body).toMatch(
      /<!-- sveltia-cms:comment \{"id":"[\w-]+","path":"static\/note\.txt","label":"note\.txt"\} -->/,
    );
    expect(body).toContain('Rename it.');
    expect(pullRequest.labels).toEqual(['sveltia-cms/pending_review']);
  });

  test('approves the files moved to Ready on the board', async ({ cms, github, page }) => {
    const pullRequest = openColleagueRequest(github, {
      branch: 'cms/=assets/0123abcd',
      title: 'Upload note.txt',
      files: { 'static/note.txt': 'hello' },
    });

    await cms.open();

    const board = await openBoard(page);

    await board.getByRole('button', { name: /Move to .?Ready/ }).click();

    await expect
      .poll(() => github.getReviews(pullRequest).map(({ state }) => state))
      .toEqual(['approved']);
    expect(pullRequest.labels).toEqual(['sveltia-cms/pending_publish']);
  });
});

test.describe('an entry', () => {
  test.use({ config: CONFIG });

  test('refuses a change request once the pull request has moved on', async ({
    cms,
    github,
    page,
  }) => {
    const pullRequest = openColleagueRequest(github, {
      branch: 'cms/posts/first-post',
      title: 'Update Post “first-post”',
      files: { [PATH]: post('First Post Revised', 'Hello, revised world!') },
    });

    await cms.open();
    await openEntry(page, 'First Post Revised');
    await getEditor(page)
      .getByRole('toolbar', { name: 'Primary' })
      .getByRole('button', { name: 'Review', exact: true })
      .click();

    const dialog = page.getByRole('dialog', { name: 'Review', exact: true });

    await expect(dialog.getByRole('region', { name: 'Changes' })).toContainText('revised world');
    await dialog.getByRole('textbox', { name: 'Summary' }).fill('Please redo this.');

    github.commit(
      { [PATH]: post('First Post Revised', 'Changed again.') },
      { branch: pullRequest.head, author: github.colleague },
    );
    await dialog.getByRole('button', { name: 'Request Changes' }).click();

    await expect(dialog.getByRole('alert').filter({ hasText: /changed/i })).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: 'Summary' })).toHaveValue('Please redo this.');
    expect(github.getReviews(pullRequest)).toEqual([]);
    expect(pullRequest.comments ?? []).toEqual([]);
    expect(pullRequest.labels).toEqual(['sveltia-cms/pending_review']);
  });
});
