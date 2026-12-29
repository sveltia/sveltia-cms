import { OPEN_AUTHORING_CONFIG, post, saveForkDraft } from '../../fixtures/configs/workflow.js';
import { expect, GITEA_CONFIG, GITLAB_CONFIG, test } from '../../fixtures/test.js';
import { getCard, getEditor, openBoard, openEntry } from '../../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 * @import { MockGitea } from '../../fixtures/gitea.js';
 * @import { MockGitLab } from '../../fixtures/gitlab.js';
 */

const PATH = 'content/posts/first-post.md';
const BRANCH = 'cms/posts/first-post';
const TITLE = 'Update Post “first-post”';
const FILES = { [PATH]: post('First Post Revised', 'Hello, revised world!') };

/**
 * Commit an unpublished change to the first post to a branch of its own, as the colleague.
 * @param {MockGitLab | MockGitea} mock Mock.
 */
const commitChange = (mock) => {
  mock.commit({ [PATH]: post('First Post', 'Hello, world!') });
  mock.createBranch(BRANCH, mock.head.oid);
  mock.commit(FILES, { branch: BRANCH, author: mock.colleague, message: TITLE });
};

/**
 * Open the Review dialog from the editor toolbar and write a summary.
 * @param {Page} page Page.
 * @param {string} summary Summary.
 * @returns {Promise<Locator>} Dialog.
 */
const openDialog = async (page, summary) => {
  await getEditor(page)
    .getByRole('toolbar', { name: 'Primary' })
    .getByRole('button', { name: 'Review', exact: true })
    .click();

  const dialog = page.getByRole('dialog', { name: 'Review', exact: true });

  // The changes are loaded after the dialog opens
  await expect(dialog.getByRole('region', { name: 'Changes' })).toContainText('revised world');
  await dialog.getByRole('textbox', { name: 'Summary' }).fill(summary);

  return dialog;
};

/**
 * Open the Review panel, unless it’s open already.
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

  return page.getByRole('group', { name: 'Review', exact: true });
};

test.describe('on GitLab', () => {
  test.use({ config: { ...GITLAB_CONFIG, publish_mode: 'editorial_workflow' } });

  test('requests changes with a note, then approves with a text', async ({ cms, gitlab, page }) => {
    commitChange(gitlab);

    const mergeRequest = gitlab.openMergeRequest({
      title: TITLE,
      sourceBranch: BRANCH,
      labels: ['sveltia-cms/pending_review'],
      author: gitlab.colleague,
    });

    const sha = gitlab.getHead(BRANCH).oid;

    await cms.open();
    await openEntry(page, 'First Post Revised');

    let dialog = await openDialog(page, 'Not yet.');

    await expect(dialog).toContainText('anyone with access to the repository can read them');

    await dialog.getByRole('button', { name: 'Request Changes' }).click();
    await expect(page.getByText('Your review has been submitted.')).toBeVisible();
    await expect(page.getByRole('button', { name: /Status: .*Draft/ })).toBeVisible();
    expect(mergeRequest.comments?.map(({ body }) => body)).toEqual([
      `<!-- sveltia-cms:review {"v":1,"verdict":"changes_requested","commit":"${sha}"} -->\n` +
        'Not yet.',
    ]);
    expect(mergeRequest.approvals ?? []).toEqual([]);
    await expect.poll(() => mergeRequest.labels).toEqual(['sveltia-cms/draft']);

    await getEditor(page).getByRole('button', { name: 'Cancel Editing' }).click();

    const card = getCard(await openBoard(page), 'First Post Revised');

    await expect(card).toContainText('Changes requested');
    await expect(card).toContainText('Mona Lisa');
    await card.getByRole('button', { name: 'First Post Revised' }).click();

    dialog = await openDialog(page, 'Good now.');
    await dialog.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByRole('button', { name: /Status: .*Ready/ })).toBeVisible();
    await expect
      .poll(() => mergeRequest.approvals)
      .toEqual([expect.objectContaining({ login: 'mona' })]);
    expect(mergeRequest.comments?.at(-1)?.body).toBe(
      `<!-- sveltia-cms:review {"v":1,"verdict":"approved","commit":"${sha}"} -->\nGood now.`,
    );
  });
});

test.describe('on Gitea', () => {
  test.use({ config: { ...GITEA_CONFIG, publish_mode: 'editorial_workflow' } });

  /**
   * Open a pull request by the colleague with an unpublished change to the first post.
   * @param {MockGitea} gitea Gitea mock.
   * @returns {import('../../fixtures/gitea.js').MockPullRequest} Pull request.
   */
  const openChange = (gitea) => {
    commitChange(gitea);

    return gitea.openPullRequest(
      { title: TITLE, headBranch: BRANCH },
      { labels: ['sveltia-cms/pending_review'], author: gitea.colleague },
    );
  };

  test('requests changes, and moves the entry back to Draft', async ({ cms, gitea, page }) => {
    const pullRequest = openChange(gitea);
    const sha = gitea.getHead(BRANCH).oid;

    await cms.open();
    await openEntry(page, 'First Post Revised');

    const dialog = await openDialog(page, 'Not yet.');

    await dialog.getByRole('button', { name: 'Request Changes' }).click();
    await expect(page.getByText('Your review has been submitted.')).toBeVisible();
    await expect(page.getByRole('button', { name: /Status: .*Draft/ })).toBeVisible();
    expect(gitea.getReviews(pullRequest)).toMatchObject([
      { login: 'mona', state: 'changes_requested', commitId: sha },
    ]);
    await expect.poll(() => pullRequest.labels).toEqual(['sveltia-cms/draft']);
  });

  [
    { version: '1.24.0', writable: false },
    { version: '1.27.0', writable: true },
  ].forEach(({ version, writable }) => {
    test(`${writable ? 'answers' : 'only shows'} a thread on Gitea ${version}`, async ({
      cms,
      gitea,
      page,
    }) => {
      gitea.version = version;

      const pullRequest = openChange(gitea);
      const thread = gitea.addThread(pullRequest, { path: PATH, line: 2, body: 'Capitalize?' });

      await cms.open();
      await openEntry(page, 'First Post Revised');

      const panel = await openPanel(page);
      const reply = panel.getByRole('textbox', { name: 'Your reply' });
      const resolve = panel.getByRole('button', { name: 'Resolve', exact: true });

      await expect(panel).toContainText('Capitalize?');

      if (!writable) {
        await expect(reply).toBeHidden();
        await expect(resolve).toBeHidden();

        return;
      }

      await reply.fill('Done.');
      await panel.getByRole('button', { name: 'Reply', exact: true }).click();
      await expect.poll(() => thread.comments.length).toBe(2);
      expect(thread.comments[1]).toMatchObject({ login: 'mona', body: 'Done.' });
      await resolve.click();
      await expect.poll(() => thread.resolved).toBe(true);
    });
  });
});

test.describe('as an Open Authoring contributor', () => {
  test.use({ config: OPEN_AUTHORING_CONFIG });

  test('reads, answers and resolves, but gives no verdict', async ({ cms, github, page }) => {
    github.commit({ [PATH]: post('First Post', 'Hello, world!') });
    github.canWrite = false;
    github.createFork();

    const head = saveForkDraft(github, { slug: 'first-post', files: FILES });
    const pullRequest = github.openPullRequest({ title: TITLE, head, author: github.user });
    const sha = github.getPullRequestHead(pullRequest).oid;

    github.addReview(pullRequest, {
      login: 'alex',
      state: 'changes_requested',
      commitId: sha,
      body:
        `<!-- sveltia-cms:review {"v":1,"verdict":"changes_requested","commit":"${sha}"} -->\n` +
        'Some nits.\n\n' +
        `<!-- sveltia-cms:comment {"id":"a1b2c3d4","path":"${PATH}","field":"title",` +
        '"label":"Title"} -->\n**Title**\n\nToo long.',
    });

    await cms.open();
    await openEntry(page, 'First Post Revised');

    await expect(
      getEditor(page)
        .getByRole('toolbar', { name: 'Primary' })
        .getByRole('button', { name: 'Review', exact: true }),
    ).toBeHidden();

    const panel = await openPanel(page);

    await expect(panel).toContainText('Too long.');
    await expect(panel.getByRole('button', { name: 'Request Review' })).toBeHidden();
    await panel.getByRole('button', { name: 'Reply', exact: true }).click();
    await panel.getByRole('textbox', { name: 'Your reply' }).fill('Fixed.');
    await panel.getByRole('button', { name: 'Reply', exact: true }).click();
    await expect.poll(() => pullRequest.comments?.length).toBe(1);
    await panel.getByRole('button', { name: 'Resolve', exact: true }).click();
    await expect.poll(() => pullRequest.comments?.length).toBe(2);
    expect(pullRequest.comments?.map(({ body }) => body)).toEqual([
      '<!-- sveltia-cms:reply {"to":"a1b2c3d4"} -->\nFixed.',
      '<!-- sveltia-cms:resolve {"to":"a1b2c3d4","resolved":true} -->\nResolved: Title',
    ]);

    await panel.getByRole('button', { name: 'Review', exact: true }).click();

    const dialog = page.getByRole('dialog', { name: 'Review', exact: true });

    await expect(dialog.getByRole('button', { name: 'Comment', exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Approve' })).toBeHidden();
    await expect(dialog.getByRole('button', { name: 'Request Changes' })).toBeHidden();
  });
});
