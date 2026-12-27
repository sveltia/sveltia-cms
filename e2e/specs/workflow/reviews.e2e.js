import { openEntryPullRequest, post, WORKFLOW_CONFIG } from '../../fixtures/configs/workflow.js';
import { expect, test } from '../../fixtures/test.js';
import { getCard, getEditor, openBoard, openEntry } from '../../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 * @import { MockGitHub, MockPullRequest } from '../../fixtures/github.js';
 */

test.use({ config: WORKFLOW_CONFIG });

const PATH = 'content/posts/first-post.md';

test.beforeEach(async ({ github }) => {
  github.commit({ [PATH]: post('First Post', 'Hello, world!') });
});

/**
 * Open a pull request with an unpublished change to the first post.
 * @param {MockGitHub} github GitHub mock.
 * @param {object} [options] Options.
 * @param {string} [options.status] Workflow status.
 * @param {boolean} [options.own] Whether the signed-in user is the author, rather than the
 * colleague.
 * @param {string} [options.slug] Entry slug.
 * @param {string} [options.title] Entry title on the branch.
 * @returns {MockPullRequest} Pull request.
 */
const openChange = (
  github,
  {
    status = 'pending_review',
    own = false,
    slug = 'first-post',
    title = 'First Post Revised',
  } = {},
) => {
  const pullRequest = openEntryPullRequest(github, {
    slug,
    status,
    files: { [`content/posts/${slug}.md`]: post(title, 'Hello, revised world!') },
  });

  if (!own) {
    pullRequest.author = github.colleague;
  }

  return pullRequest;
};

/**
 * Get the SHA of the head commit of a pull request.
 * @param {MockGitHub} github GitHub mock.
 * @param {MockPullRequest} pullRequest Pull request.
 * @returns {string} SHA.
 */
const getSHA = (github, pullRequest) => github.getPullRequestHead(pullRequest).oid;

/**
 * Get the toolbar button that opens the Review dialog, shown to someone other than the author.
 * @param {Page} page Page.
 * @returns {Locator} Button.
 */
const getReviewButton = (page) =>
  getEditor(page)
    .getByRole('toolbar', { name: 'Primary' })
    .getByRole('button', { name: 'Review', exact: true });

/**
 * Get a button of the sidebar, whose name has the number of unresolved comments, if any.
 * @param {Page} page Page.
 * @param {number} [count] Number of unresolved comments.
 * @returns {Locator} Radio button.
 */
const getReviewTab = (page, count) =>
  page.getByRole('radiogroup', { name: 'Sidebar Panels' }).getByRole('radio', {
    name: count ? new RegExp(`^.?Review.? \\(.?${count}.?\\)$`) : 'Review',
    exact: true,
  });

/**
 * Get the Review panel of the sidebar.
 * @param {Page} page Page.
 * @returns {Locator} Panel.
 */
const getPanel = (page) => page.getByRole('group', { name: 'Review', exact: true });

/**
 * Open the Review panel, unless it’s open already: the editor remembers it, and clicking the tab of
 * an open panel closes it.
 * @param {Page} page Page.
 * @returns {Promise<Locator>} Panel.
 */
const openPanel = async (page) => {
  const tab = page
    .getByRole('radiogroup', { name: 'Sidebar Panels' })
    .getByRole('radio', { name: /^.?Review/ });

  await expect(tab).toBeEnabled();

  if (!(await tab.isChecked())) {
    await tab.click();
  }

  return getPanel(page);
};

/**
 * Open the Review dialog from the toolbar and write a summary.
 * @param {Page} page Page.
 * @param {string} [summary] Summary.
 * @returns {Promise<Locator>} Dialog.
 */
const openDialog = async (page, summary) => {
  await getReviewButton(page).click();

  const dialog = page.getByRole('dialog', { name: 'Review', exact: true });

  // The changes are loaded after the dialog opens
  await expect(dialog.getByRole('region', { name: 'Changes' })).toContainText('revised world');

  if (summary) {
    await dialog.getByRole('textbox', { name: 'Summary' }).fill(summary);
  }

  return dialog;
};

test('requests changes on a field, and lets the author answer and resolve', async ({
  cms,
  github,
  page,
}) => {
  const pullRequest = openChange(github);
  const sha = getSHA(github, pullRequest);

  await cms.open();
  await openEntry(page, 'First Post Revised');

  const dialog = await openDialog(page, 'Please fix the title.');

  await dialog.getByRole('button', { name: /^Comment on .?Title.?$/ }).click();
  await dialog.getByRole('textbox', { name: /^Comment on .?Title.?$/ }).fill('Too long.');
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await dialog.getByRole('button', { name: 'Request Changes' }).click();

  await expect(page.getByText('Your review has been submitted.')).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: /Status: .*Draft/ })).toBeVisible();

  // One review, as GitHub’s `REQUEST_CHANGES`, pinned to the head reviewed
  expect(github.getReviews(pullRequest)).toMatchObject([
    { login: 'mona', state: 'changes_requested', commitId: sha },
  ]);

  const [{ body }] = github.getReviews(pullRequest);

  expect(body).toContain(
    `<!-- sveltia-cms:review {"v":1,"verdict":"changes_requested","commit":"${sha}"} -->\n` +
      'Please fix the title.',
  );
  expect(body).toMatch(
    /<!-- sveltia-cms:comment \{"id":"[\w-]+","path":"content\/posts\/first-post\.md","locale":"[\w-]+","field":"title","label":"Title"\} -->\n\*\*Title\*\*\n\nToo long\./,
  );
  await expect.poll(() => pullRequest.labels).toEqual(['sveltia-cms/draft']);
  expect(pullRequest.draft).toBe(true);

  await getEditor(page).getByRole('button', { name: 'Cancel Editing' }).click();

  const card = getCard(await openBoard(page), 'First Post Revised');

  await expect(card).toContainText('Changes requested');
  await expect(card).toContainText('Mona Lisa');

  // The same pull request, now seen by its author, with the colleague as the reviewer
  pullRequest.author = github.user;
  /** @type {NonNullable<MockPullRequest['reviews']>} */ (pullRequest.reviews)[0].login = 'alex';
  await page.reload();
  await page.getByRole('button', { name: 'First Post Revised' }).click();

  const editor = getEditor(page);

  await expect(editor.getByText(/Alex Kim.? requested changes\./)).toBeVisible();
  await expect(getReviewButton(page)).toBeHidden();
  await expect(getReviewTab(page, 1)).toBeVisible();
  await editor.getByRole('button', { name: 'View Review' }).click();

  const panel = getPanel(page);

  await expect(panel).toContainText('Changes requested');
  await expect(panel).toContainText('Please fix the title.');
  await expect(panel).toContainText('Too long.');

  await panel.getByRole('button', { name: /^Go to .?Title.?$/ }).click();
  await expect(editor.getByRole('textbox', { name: 'Title' })).toBeFocused();

  await panel.getByRole('button', { name: 'Reply', exact: true }).click();
  await panel.getByRole('textbox', { name: 'Your reply' }).fill('Shortened it.');
  await panel.getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(panel).toContainText('Shortened it.');
  await expect.poll(() => pullRequest.comments?.length).toBe(1);
  expect(pullRequest.comments?.[0].body).toMatch(
    /^<!-- sveltia-cms:reply \{"to":"[\w-]+"\} -->\nShortened it\.$/,
  );

  await panel.getByRole('button', { name: 'Resolve', exact: true }).click();
  await expect(panel.getByRole('button', { name: /^Resolved: .?Title/ })).toBeVisible();
  await expect.poll(() => pullRequest.comments?.length).toBe(2);
  expect(pullRequest.comments?.[1].body).toMatch(
    /^<!-- sveltia-cms:resolve \{"to":"[\w-]+","resolved":true\} -->\nResolved: Title$/,
  );
  await expect(getReviewTab(page)).toBeVisible();
});

test('approves with a text, and lets a second reviewer approve a ready entry', async ({
  cms,
  github,
  page,
}) => {
  const pullRequest = openChange(github);
  const sha = getSHA(github, pullRequest);

  github.collaborators.push({ id: 3, login: 'bo', name: 'Bo Li', email: 'bo@example.com' });

  await cms.open();
  await openEntry(page, 'First Post Revised');

  let dialog = await openDialog(page, 'Looks good.');

  await dialog.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByRole('button', { name: /Status: .*Ready/ })).toBeVisible();
  await expect.poll(() => pullRequest.approvals?.length).toBe(1);
  // Exactly one review, the approval, which carries the text
  expect(github.getReviews(pullRequest)).toMatchObject([
    { login: 'mona', state: 'approved', commitId: sha },
  ]);
  expect(pullRequest.approvals?.[0]).toHaveProperty(
    'body',
    `<!-- sveltia-cms:review {"v":1,"verdict":"approved","commit":"${sha}"} -->\nLooks good.`,
  );
  expect(pullRequest.labels).toEqual(['sveltia-cms/pending_publish']);

  // The first approval becomes a colleague’s, so the signed-in user can be the second reviewer
  /** @type {NonNullable<MockPullRequest['approvals']>} */ (pullRequest.approvals)[0].login = 'bo';
  await page.reload();
  await expect(getReviewButton(page)).toBeEnabled();
  dialog = await openDialog(page, 'Me too.');
  await dialog.getByRole('button', { name: 'Approve' }).click();

  await expect(page.getByText('Your review has been submitted.')).toBeVisible();
  await expect.poll(() => pullRequest.approvals?.map(({ login }) => login)).toEqual(['bo', 'mona']);
  expect(pullRequest.approvals?.[1]).toHaveProperty('body', expect.stringContaining('Me too.'));
  expect(pullRequest.labels).toEqual(['sveltia-cms/pending_publish']);
  await expect(page.getByRole('button', { name: /Status: .*Ready/ })).toBeVisible();

  await getEditor(page).getByRole('button', { name: 'Cancel Editing' }).click();

  const card = getCard(await openBoard(page), 'First Post Revised');

  await expect(card).toContainText('Approved');
  await expect(card).toContainText('Bo Li');
  await expect(card).toContainText('Mona Lisa');
});

test('offers only comments on an own entry, and waits for unsaved changes', async ({
  cms,
  github,
  page,
}) => {
  openChange(github);

  const own = openChange(github, { own: true, slug: 'own-post', title: 'Own Post' });

  await cms.open();
  await openEntry(page, 'First Post Revised');
  await expect(getReviewButton(page)).toBeEnabled();
  await getEditor(page).getByRole('textbox', { name: 'Title' }).fill('Edited');
  await expect(getReviewButton(page)).toBeDisabled();

  const panel = await openPanel(page);

  await expect(panel.getByRole('button', { name: 'Review', exact: true })).toBeDisabled();
  await expect(panel).toContainText('Save your changes before reviewing.');

  await page.goto(`${page.url().split('#')[0]}#/collections/posts`);
  // Leaving drops the unsaved change
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: /Discard|Leave/ })
    .click({ timeout: 2000 })
    .catch(() => {});
  await openEntry(page, 'Own Post');
  await expect(getReviewButton(page)).toBeHidden();

  await (await openPanel(page)).getByRole('button', { name: 'Review', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: 'Review', exact: true });

  await expect(dialog.getByRole('button', { name: 'Comment', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Approve' })).toBeHidden();
  await expect(dialog.getByRole('button', { name: 'Request Changes' })).toBeHidden();
  await dialog.getByRole('textbox', { name: 'Summary' }).fill('Note to reviewers.');
  await dialog.getByRole('button', { name: 'Comment', exact: true }).click();

  await expect(dialog).toBeHidden();
  expect(github.getReviews(own)).toMatchObject([{ state: 'commented' }]);
  expect(own.labels).toEqual(['sveltia-cms/pending_review']);
});

test('refuses an approval once the pull request has moved on, keeping the text', async ({
  cms,
  github,
  page,
}) => {
  const pullRequest = openChange(github);

  await cms.open();
  await openEntry(page, 'First Post Revised');

  const dialog = await openDialog(page, 'Ship it.');

  github.commit(
    { [PATH]: post('First Post Revised', 'Changed again.') },
    { branch: pullRequest.head, author: github.colleague },
  );
  await dialog.getByRole('button', { name: 'Approve' }).click();

  await expect(dialog.getByRole('alert').filter({ hasText: /changed/i })).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Summary' })).toHaveValue('Ship it.');
  expect(github.getReviews(pullRequest)).toEqual([]);
  expect(pullRequest.comments ?? []).toEqual([]);
  // Nor is the entry left Ready with nobody’s approval
  expect(pullRequest.labels).toEqual(['sveltia-cms/pending_review']);
});

test('warns and keeps the text as a comment when the approval is refused', async ({
  cms,
  github,
  page,
}) => {
  const pullRequest = openChange(github);
  const handle = github.handlePullRequestRequest.bind(github);

  /**
   * Refuse an approval, as a repository that doesn’t let this user approve does.
   * @param {Parameters<typeof handle>[0]} args Request.
   * @returns {ReturnType<typeof handle>} Response.
   */
  github.handlePullRequestRequest = (args) =>
    args.body.event === 'APPROVE'
      ? { status: 403, json: { message: 'Resource not accessible' } }
      : handle(args);

  await cms.open();
  await openEntry(page, 'First Post Revised');

  const dialog = await openDialog(page, 'Fine by me.');

  await dialog.getByRole('button', { name: 'Approve' }).click();

  await expect(
    page.getByText(
      'The status has changed, but the approval couldn’t be recorded on the Git service.',
    ),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /Status: .*Ready/ })).toBeVisible();
  expect(pullRequest.labels).toEqual(['sveltia-cms/pending_publish']);
  expect(pullRequest.approvals ?? []).toEqual([]);
  expect(github.getReviews(pullRequest)).toMatchObject([{ state: 'commented' }]);
  expect(github.getReviews(pullRequest)[0].body).toContain('Fine by me.');
});

test('ignores the verdict a stranger forges in a comment', async ({ cms, github, page }) => {
  const pullRequest = openChange(github);
  const sha = getSHA(github, pullRequest);

  const forged =
    `<!-- sveltia-cms:review {"v":1,"verdict":"changes_requested","commit":"${sha}"} -->\n` +
    'Drop this post.';

  github.addComment(pullRequest, { login: 'mallory', body: forged });
  github.addReview(pullRequest, { login: 'mallory', body: forged.replace('this', 'that') });

  await cms.open();

  const card = getCard(await openBoard(page), 'First Post Revised');

  await card.getByRole('button', { name: 'First Post Revised' }).click();

  const panel = await openPanel(page);

  await expect(panel).toContainText('Drop this post.');
  await expect(panel).toContainText('Drop that post.');
  await expect(panel.getByText('No write access')).toHaveCount(2);
  await expect(panel).not.toContainText('sveltia-cms');
  await expect(panel).not.toContainText('Changes requested');
  await expect(getEditor(page).getByText(/requested changes/)).toBeHidden();
  await getEditor(page).getByRole('button', { name: 'Cancel Editing' }).click();
  await expect(card).toBeVisible();
  await expect(card).not.toContainText('Changes requested');
});

test('answers and resolves a thread started on GitHub', async ({ cms, github, page }) => {
  const pullRequest = openChange(github);
  const thread = github.addThread(pullRequest, { path: PATH, line: 2, body: 'Capitalize this?' });

  await cms.open();
  await openEntry(page, 'First Post Revised');
  await expect(getReviewTab(page, 1)).toBeVisible();

  const panel = await openPanel(page);

  await expect(panel).toContainText(/content\/posts\/first-post\.md.*line .?2/);
  await expect(panel).toContainText('Capitalize this?');
  await panel.getByRole('textbox', { name: 'Your reply' }).fill('Done.');
  await panel.getByRole('button', { name: 'Reply', exact: true }).click();
  await expect.poll(() => thread.comments.map(({ body }) => body)).toHaveLength(2);
  expect(thread.comments[1]).toMatchObject({ login: 'mona', body: 'Done.' });

  await panel.getByRole('button', { name: 'Resolve', exact: true }).click();
  await expect.poll(() => thread.resolved).toBe(true);
  await expect(panel.getByRole('button', { name: 'Resolved thread' })).toBeVisible();
  await expect(getReviewTab(page)).toBeVisible();
});

test('asks a colleague for a review, and shows the request made to oneself', async ({
  cms,
  github,
  page,
}) => {
  const own = openChange(github, { own: true, slug: 'own-post', title: 'Own Post' });
  const theirs = openChange(github);

  github.requestReview(theirs, 'mona');

  await cms.open();

  const board = await openBoard(page);

  await expect(getCard(board, 'First Post Revised')).toContainText('Review requested');
  await expect(getCard(board, 'Own Post')).not.toContainText('Review requested');
  await getCard(board, 'Own Post').getByRole('button', { name: 'Own Post' }).click();

  const panel = await openPanel(page);

  await expect(panel).toContainText('No one has been asked to review.');
  await panel.getByRole('button', { name: 'Request Review' }).click();
  await page.getByRole('menuitem', { name: 'alex', exact: true }).click();
  await expect.poll(() => own.requestedReviewers).toEqual(['alex']);
  await expect(panel.getByRole('listitem').filter({ hasText: 'Alex Kim' })).toBeVisible();

  await panel.getByRole('button', { name: /^Remove .?Alex Kim/ }).click();
  await expect.poll(() => own.requestedReviewers).toEqual([]);
  await expect(panel).toContainText('No one has been asked to review.');
});

test('warns about requested changes when publishing, without preventing it', async ({
  cms,
  github,
  page,
}) => {
  const pullRequest = openChange(github, { status: 'pending_publish', own: true });
  const sha = getSHA(github, pullRequest);

  github.addReview(pullRequest, {
    login: 'alex',
    state: 'changes_requested',
    commitId: sha,
    body:
      `<!-- sveltia-cms:review {"v":1,"verdict":"changes_requested","commit":"${sha}"} -->` +
      '\nNo.',
  });

  await cms.open();
  await openEntry(page, 'First Post Revised');
  await getEditor(page).getByRole('button', { name: 'Publish Entry' }).click();

  const dialog = page.getByRole('alertdialog', { name: 'Publish Entry' });

  await expect(dialog).toContainText(/Alex Kim.? requested changes\./);
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect.poll(() => pullRequest.state).toBe('merged');
  expect(github.readFile(PATH)).toBe(post('First Post Revised', 'Hello, revised world!'));
});

test('warns when publishing what has changed since it was approved', async ({
  cms,
  github,
  page,
}) => {
  const pullRequest = openChange(github, { status: 'pending_publish', own: true });

  github.addReview(pullRequest, {
    login: 'alex',
    state: 'approved',
    commitId: getSHA(github, pullRequest),
    body: '',
  });
  github.commit(
    { [PATH]: post('First Post Revised', 'Hello, later world!') },
    { branch: pullRequest.head, author: github.colleague },
  );

  await cms.open();
  await openEntry(page, 'First Post Revised');
  await getEditor(page).getByRole('button', { name: 'Publish Entry' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Publish Entry' })).toContainText(
    /Alex Kim.? approved an earlier version\./,
  );
});

test('notifies of the changes and reviews requested, and opens them', async ({
  cms,
  github,
  page,
}) => {
  const own = openChange(github, { own: true, slug: 'own-post', title: 'Own Post' });
  const theirs = openChange(github);

  github.requestReview(theirs, 'mona');
  github.addReview(own, {
    state: 'changes_requested',
    body: 'Shorter, please',
    commitId: getSHA(github, own),
  });

  await cms.open();

  const button = page.getByRole('button', { name: /^Show Notifications \(.?2.?\)$/ });

  await button.click();

  const items = page.getByRole('menu', { name: 'Notifications' }).getByRole('menuitem');

  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText('Changes requested by');
  await expect(items.nth(0)).toContainText('Own Post');
  await expect(items.nth(1)).toContainText('Your review is requested');
  await items.filter({ hasText: 'First Post Revised' }).click();

  await expect(getPanel(page)).toContainText('where anyone can read them');
  await expect(getEditor(page).getByRole('textbox', { name: 'Title' })).toHaveValue(
    'First Post Revised',
  );
});
