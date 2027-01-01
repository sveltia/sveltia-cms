import { openEntryPullRequest, post, WORKFLOW_CONFIG } from '../../fixtures/configs/workflow.js';
import { createPNG } from '../../fixtures/files.js';
import { expect, test } from '../../fixtures/test.js';
import {
  confirmMarkingAsReady,
  getCard,
  getEditor,
  getEntryRows,
  openBoard,
  openEntry,
} from '../../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 * @import { MockGitHub } from '../../fixtures/github.js';
 */

test.use({ config: WORKFLOW_CONFIG });

test.beforeEach(async ({ github }) => {
  github.commit({ 'content/posts/first-post.md': post('First Post', 'Hello, world!') });
});

/**
 * Get a group of the entry list.
 * @param {Page} page Page.
 * @param {'Unpublished Entries' | 'Published Entries'} name Group name.
 * @returns {Locator} Row group.
 */
const getEntryGroup = (page, name) =>
  page.getByRole('grid', { name: 'Entries' }).getByRole('rowgroup', { name, exact: true });

test('saves a new entry to a branch and opens a draft pull request', async ({
  cms,
  github,
  page,
}) => {
  const { oid: mainBefore } = github.head;

  await cms.open();
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);

  await editor.getByRole('textbox', { name: 'Title' }).fill('Second Post');
  await editor.getByRole('textbox', { name: 'Body' }).fill('Coming soon.');
  await editor.getByRole('button', { name: 'Save' }).click();
  await page
    .getByRole('alertdialog', { name: 'Send for Review' })
    .getByRole('button', { name: 'Later' })
    .click();

  await expect(getEntryGroup(page, 'Unpublished Entries').getByRole('row')).toHaveText([
    /Unpublished Entries/,
    /Second Post.*Draft/,
  ]);
  expect(github.readFile('content/posts/second-post.md', 'cms/posts/second-post')).toBe(
    post('Second Post', 'Coming soon.'),
  );
  // Nothing is published yet
  expect(github.head.oid).toBe(mainBefore);
  expect(github.pullRequests).toMatchObject([
    {
      title: 'Create Post “second-post”',
      head: 'cms/posts/second-post',
      base: 'main',
      state: 'open',
      draft: true,
      labels: ['sveltia-cms/draft'],
    },
  ]);
});

test.describe('with `prompt_commit_messages` set to `suffix`', () => {
  test.use({
    config: {
      ...WORKFLOW_CONFIG,
      backend: { ...WORKFLOW_CONFIG.backend, prompt_commit_messages: 'suffix' },
    },
  });

  test('adds the note to the commit and the pull request title', async ({ cms, github, page }) => {
    await cms.open();
    await page.getByRole('button', { name: 'Create New Entry' }).first().click();

    const editor = getEditor(page);
    const dialog = page.getByRole('alertdialog', { name: 'Commit Message' });

    await editor.getByRole('textbox', { name: 'Title' }).fill('Second Post');
    await editor.getByRole('textbox', { name: 'Body' }).fill('Coming soon.');
    await editor.getByRole('button', { name: 'Save' }).click();
    await dialog.getByRole('textbox', { name: 'Note' }).fill('(#12)');
    await dialog.getByRole('button', { name: 'OK' }).click();
    await page
      .getByRole('alertdialog', { name: 'Send for Review' })
      .getByRole('button', { name: 'Later' })
      .click();

    await expect
      .poll(() => github.pullRequests)
      .toMatchObject([{ title: 'Create Post “second-post” (#12)', head: 'cms/posts/second-post' }]);
    expect(github.received.map(({ message }) => message.headline)).toEqual([
      'Create Post “second-post” (#12)',
    ]);
  });
});

test('saves a change to a published entry to a pull request', async ({ cms, github, page }) => {
  await cms.open();

  const editor = await openEntry(page, 'First Post');

  await editor.getByRole('textbox', { name: 'Body' }).fill('Hello again!');
  await editor.getByRole('button', { name: 'Save' }).click();
  await page
    .getByRole('alertdialog', { name: 'Send for Review' })
    .getByRole('button', { name: 'Later' })
    .click();

  await expect
    .poll(() => github.readFile('content/posts/first-post.md', 'cms/posts/first-post'))
    .toBe(post('First Post', 'Hello again!'));
  expect(github.readFile('content/posts/first-post.md')).toBe(post('First Post', 'Hello, world!'));
  // The draft stands in for the published entry, rather than being listed twice
  await expect(getEntryRows(page)).toHaveText([/First Post.*Draft/]);

  // Another save goes to the same branch and pull request
  await openEntry(page, 'First Post');
  await editor.getByRole('textbox', { name: 'Body' }).fill('Hello once more!');
  await editor.getByRole('button', { name: 'Save' }).click();
  await page
    .getByRole('alertdialog', { name: 'Send for Review' })
    .getByRole('button', { name: 'Later' })
    .click();

  await expect
    .poll(() => github.readFile('content/posts/first-post.md', 'cms/posts/first-post'))
    .toBe(post('First Post', 'Hello once more!'));
  expect(github.pullRequests).toHaveLength(1);
});

test('sends a saved draft for review with the button that replaces Save', async ({
  cms,
  github,
  page,
}) => {
  const pullRequest = openEntryPullRequest(github, {
    slug: 'second-post',
    files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
  });

  await cms.open();

  const editor = await openEntry(page, 'Second Post');
  const save = editor.getByRole('button', { name: 'Save', exact: true });
  const send = editor.getByRole('button', { name: 'Send for Review' });
  const title = editor.getByRole('textbox', { name: 'Title' });

  await expect(send).toBeVisible();
  await expect(save).toHaveCount(0);

  // It’s the Save button again while there’s something to save
  await title.fill('Third Post');
  await expect(save).toBeEnabled();
  await expect(send).toHaveCount(0);
  await title.fill('Second Post');

  await send.click();
  await expect.poll(() => pullRequest.labels).toEqual(['sveltia-cms/pending_review']);
  await expect(send).toHaveCount(0);
  await expect(editor.getByRole('button', { name: /Status: .*In Review/ })).toBeFocused();
});

test('moves an entry through the review stages', async ({ cms, github, page }) => {
  const pullRequest = openEntryPullRequest(github, {
    slug: 'second-post',
    files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
  });

  await cms.open();
  await openEntry(page, 'Second Post');

  await cms.changeStatus(/Status: .*Draft/, 'In Review');
  // The labels are updated first, then the draft state
  await expect
    .poll(() => ({ labels: pullRequest.labels, draft: pullRequest.draft }))
    .toEqual({ labels: ['sveltia-cms/pending_review'], draft: false });

  await cms.changeStatus(/Status: .*In Review/, 'Ready');
  // The labels are updated first, then the draft state
  await expect
    .poll(() => ({ labels: pullRequest.labels, draft: pullRequest.draft }))
    .toEqual({ labels: ['sveltia-cms/pending_publish'], draft: false });
  // The pull request is the user’s own, which the GitHub doesn’t let them approve
  expect(pullRequest.approvals).toBeUndefined();

  await cms.changeStatus(/Status: .*Ready/, 'Draft');
  // The labels are updated first, then the draft state
  await expect
    .poll(() => ({ labels: pullRequest.labels, draft: pullRequest.draft }))
    .toEqual({ labels: ['sveltia-cms/draft'], draft: true });
});

test.describe('with a singleton', () => {
  test.use({
    config: {
      ...WORKFLOW_CONFIG,
      singletons: [
        {
          name: 'team',
          label: 'Team',
          file: 'content/team.yml',
          fields: [{ name: 'title', label: 'Title', widget: 'string' }],
        },
      ],
    },
  });

  test.beforeEach(async ({ github }) => {
    github.commit({ 'content/team.yml': 'title: Team\n' });
  });

  ['Send for Review', 'Later'].forEach((button) => {
    test(`keeps the singleton open after saving it and choosing ${button}`, async ({
      cms,
      github,
      page,
    }) => {
      await cms.open();
      await page.getByRole('treeitem', { name: 'Team' }).click();

      const editor = getEditor(page);

      await editor.getByRole('textbox', { name: 'Title' }).fill('Our Team');
      await editor.getByRole('button', { name: 'Save' }).click();
      await page
        .getByRole('alertdialog', { name: 'Send for Review' })
        .getByRole('button', { name: button })
        .click();

      const label = button === 'Later' ? 'sveltia-cms/draft' : 'sveltia-cms/pending_review';

      await expect.poll(() => github.pullRequests).toMatchObject([{ labels: [label] }]);
      // Closing the editor would land on the posts, which have nothing to do with the singleton.
      // The button reads Saving… until the save is done, then gives way to the next step for a
      // draft, or has nothing more to save
      await expect(
        button === 'Later'
          ? editor.getByRole('button', { name: 'Send for Review' })
          : editor.getByRole('button', { name: 'Save', exact: true, disabled: true }),
      ).toBeVisible();
      await expect(
        editor.getByRole('button', { name: button === 'Later' ? /Draft/ : /In Review/ }),
      ).toBeVisible();
      await expect(editor.getByRole('textbox', { name: 'Title' })).toHaveValue('Our Team');
      expect(new URL(page.url()).hash).toBe('#/collections/_singletons/entries/team');
    });
  });

  test('goes back to where the singleton was opened from once it’s published', async ({
    cms,
    github,
    page,
  }) => {
    await cms.open();
    await expect(page).toHaveURL(/#\/collections\/posts$/);
    await page.getByRole('treeitem', { name: 'Team' }).click();

    const editor = getEditor(page);

    await editor.getByRole('textbox', { name: 'Title' }).fill('Our Team');
    await editor.getByRole('button', { name: 'Save' }).click();
    await page
      .getByRole('alertdialog', { name: 'Send for Review' })
      .getByRole('button', { name: 'Send for Review' })
      .click();
    await expect(editor.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
    await cms.changeStatus(/Status: .*In Review/, 'Ready');
    await editor.getByRole('button', { name: 'Publish Entry' }).click();
    await page
      .getByRole('alertdialog', { name: 'Publish Entry' })
      .getByRole('button', { name: 'Publish', exact: true })
      .click();

    await expect.poll(() => github.pullRequests[0]?.state).toBe('merged');
    // Not the list of singletons, which the sidebar doesn’t offer while there are collections
    await expect(editor).toBeHidden();
    await expect(page).toHaveURL(/#\/collections\/posts$/);
    expect(github.readFile('content/team.yml')).toBe('title: Our Team\n');
  });
});

test('approves a colleague’s pull request while it’s marked as ready', async ({
  cms,
  github,
  page,
}) => {
  const pullRequest = openEntryPullRequest(github, {
    slug: 'second-post',
    files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
    status: 'pending_review',
  });

  pullRequest.author = github.colleague;

  await cms.open();
  await openEntry(page, 'Second Post');
  await cms.changeStatus(/Status: .*In Review/, 'Ready');

  // The approval is pinned to the commit the entry was reviewed at
  await expect
    .poll(() => pullRequest.approvals)
    .toEqual([
      expect.objectContaining({
        login: github.user.login,
        commitId: github.getPullRequestHead(pullRequest).oid,
      }),
    ]);

  // Moving the entry back withdraws the approval
  await cms.changeStatus(/Status: .*Ready/, 'In Review');
  await expect.poll(() => pullRequest.approvals).toEqual([]);

  // A review can’t be deleted on GitHub, so it’s dismissed
  expect(pullRequest.dismissals).toEqual(['The entry is no longer ready to publish.']);

  // Moving the entry between the other stages approves nothing
  await cms.changeStatus(/Status: .*In Review/, 'Draft');
  await expect.poll(() => pullRequest.labels).toEqual(['sveltia-cms/draft']);
  expect(pullRequest.approvals).toEqual([]);

  // Marking it as ready again approves it again
  await cms.changeStatus(/Status: .*Draft/, 'Ready');
  await expect.poll(() => pullRequest.approvals).toHaveLength(1);
});

test('keeps the other labels of a pull request', async ({ cms, github, page }) => {
  const pullRequest = openEntryPullRequest(github, {
    slug: 'second-post',
    files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
  });

  pullRequest.labels.push('documentation');

  await cms.open();
  await openEntry(page, 'Second Post');
  await cms.chooseMenuItem(
    page.getByRole('button', { name: /Status: .*Draft/ }),
    page.getByRole('menuitem', { name: 'Mark as Ready' }),
  );

  await expect
    .poll(() => pullRequest.labels)
    .toEqual(['documentation', 'sveltia-cms/pending_publish']);
});

test('publishes an entry by merging its pull request', async ({ cms, github, page }) => {
  const pullRequest = openEntryPullRequest(github, {
    slug: 'second-post',
    files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
    status: 'pending_publish',
  });

  await cms.open();

  const editor = await openEntry(page, 'Second Post');

  await editor.getByRole('button', { name: 'Publish Entry' }).click();
  await page
    .getByRole('alertdialog', { name: 'Publish Entry' })
    .getByRole('button', { name: 'Publish', exact: true })
    .click();

  await expect.poll(() => pullRequest.state).toBe('merged');
  expect(github.readFile('content/posts/second-post.md')).toBe(post('Second Post', 'Coming soon.'));
  expect(github.head.parents).toHaveLength(2);
  // The branch is deleted after the merge
  await expect.poll(() => github.refs.has('cms/posts/second-post')).toBe(false);
  await expect(getEntryRows(page)).toHaveText([/First Post/, /Second Post/]);
});

// @see https://github.com/sveltia/sveltia-cms/issues/1094
test('publishes an entry once the required check on its pull request passes', async ({
  cms,
  github,
  page,
}) => {
  const pullRequest = openEntryPullRequest(github, {
    slug: 'second-post',
    files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
    status: 'pending_publish',
  });

  github.checksRunning = true;
  await page.clock.install();
  await cms.open();

  const editor = await openEntry(page, 'Second Post');

  await editor.getByRole('button', { name: 'Publish Entry' }).click();
  await page
    .getByRole('alertdialog', { name: 'Publish Entry' })
    .getByRole('button', { name: 'Publish', exact: true })
    .click();

  // GitHub can’t merge it yet, so the CMS sets it to auto-merge once the check passes
  await expect.poll(() => pullRequest.autoMerge).toMatchObject({ method: 'merge' });
  expect(pullRequest.state).toBe('open');

  // The CMS checks every 10 seconds whether it has been merged
  github.finishChecks();
  await page.clock.fastForward('00:11');

  await expect(getEntryRows(page)).toHaveText([/First Post/, /Second Post/]);
  expect(pullRequest.state).toBe('merged');
  expect(github.readFile('content/posts/second-post.md')).toBe(post('Second Post', 'Coming soon.'));
  // The branch is deleted after the merge
  await expect.poll(() => github.refs.has('cms/posts/second-post')).toBe(false);
});

test('refuses to publish a commit pushed while the required check is running', async ({
  cms,
  github,
  page,
}) => {
  const pullRequest = openEntryPullRequest(github, {
    slug: 'second-post',
    files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
    status: 'pending_publish',
  });

  github.checksRunning = true;
  await page.clock.install();
  await cms.open();

  const editor = await openEntry(page, 'Second Post');

  await editor.getByRole('button', { name: 'Publish Entry' }).click();
  await page
    .getByRole('alertdialog', { name: 'Publish Entry' })
    .getByRole('button', { name: 'Publish', exact: true })
    .click();
  await expect.poll(() => pullRequest.autoMerge).toMatchObject({ method: 'merge' });

  // GitHub keeps the auto-merge on for someone who can write to the repository
  github.commit(
    { 'content/posts/second-post.md': post('Second Post', 'Something else entirely.') },
    { branch: 'cms/posts/second-post', author: github.colleague },
  );
  await page.clock.fastForward('00:11');

  await expect(page.getByRole('alert')).toContainText(
    'The entry has been changed since you opened it.',
  );

  // The auto-merge is off, so the check passing doesn’t publish the entry later either
  expect(pullRequest.autoMerge).toBeUndefined();
  github.finishChecks();
  expect(pullRequest.state).toBe('open');
  expect(github.readFile('content/posts/second-post.md')).toBeUndefined();
});

test('refuses to publish an entry whose branch holds other work', async ({ cms, github, page }) => {
  const pullRequest = openEntryPullRequest(github, {
    slug: 'second-post',
    files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
    status: 'pending_publish',
  });

  // Someone else committed to the same branch and opened a pull request from it to a branch the
  // CMS doesn’t manage. Merging the entry’s request would take their work along
  github.commit(
    { 'content/posts/draft-notes.md': post('Draft Notes', 'Someone else’s work.') },
    { branch: 'cms/posts/second-post', author: github.colleague },
  );
  github.createBranch('develop', github.head.oid);
  github.openPullRequest({
    title: 'Tidy up the posts',
    head: 'cms/posts/second-post',
    base: 'develop',
  });

  await cms.open();

  const editor = await openEntry(page, 'Second Post');

  await editor.getByRole('button', { name: 'Publish Entry' }).click();
  await page
    .getByRole('alertdialog', { name: 'Publish Entry' })
    .getByRole('button', { name: 'Publish', exact: true })
    .click();

  // Their post isn’t part of the entry, and the CMS doesn’t show it, so the publish is refused
  await expect(page.getByRole('alert')).toContainText(
    'This entry can’t be published here, because it comes with other changes the CMS can’t show you.',
  );
  expect(pullRequest.state).toBe('open');
  expect(github.readFile('content/posts/draft-notes.md')).toBeUndefined();
});

test('refuses to publish an entry whose pull request changes other files', async ({
  cms,
  github,
  page,
}) => {
  // Someone who can push to the repository, but not merge into the configured branch, slips a
  // change to the site’s code into a pull request that looks like an ordinary entry on the board
  const pullRequest = openEntryPullRequest(github, {
    slug: 'second-post',
    files: {
      'content/posts/second-post.md': post('Second Post', 'Coming soon.'),
      '.github/workflows/deploy.yml': 'on: push\n',
    },
    status: 'pending_publish',
  });

  await cms.open();

  const editor = await openEntry(page, 'Second Post');

  await editor.getByRole('button', { name: 'Publish Entry' }).click();
  await page
    .getByRole('alertdialog', { name: 'Publish Entry' })
    .getByRole('button', { name: 'Publish', exact: true })
    .click();

  await expect(page.getByRole('alert')).toContainText(
    'This entry can’t be published here, because it comes with other changes the CMS can’t show you.',
  );
  expect(pullRequest.state).toBe('open');
  expect(github.readFile('.github/workflows/deploy.yml')).toBeUndefined();
  expect(github.readFile('content/posts/second-post.md')).toBeUndefined();
});

test.describe('with a media folder at the root of the public folder', () => {
  test.use({ config: { ...WORKFLOW_CONFIG, media_folder: 'static', public_folder: '/' } });

  test('refuses to publish an entry whose pull request replaces the admin page', async ({
    cms,
    github,
    page,
  }) => {
    github.commit({ 'static/admin/index.html': '<script src="sveltia-cms.js"></script>' });

    // The admin page counts as an asset here, which an entry’s pull request could otherwise
    // replace with one that hands the next user’s sign-in to whoever wrote it
    const pullRequest = openEntryPullRequest(github, {
      slug: 'second-post',
      files: {
        'content/posts/second-post.md': post('Second Post', 'Coming soon.'),
        'static/admin/index.html': '<script src="https://example.com/cms.js"></script>',
      },
      status: 'pending_publish',
    });

    await cms.open();

    const editor = await openEntry(page, 'Second Post');

    await editor.getByRole('button', { name: 'Publish Entry' }).click();
    await page
      .getByRole('alertdialog', { name: 'Publish Entry' })
      .getByRole('button', { name: 'Publish', exact: true })
      .click();

    await expect(page.getByRole('alert')).toContainText(
      'This entry can’t be published here, because it comes with other changes the CMS can’t show you.',
    );
    expect(pullRequest.state).toBe('open');
    expect(github.readFile('static/admin/index.html')).toBe(
      '<script src="sveltia-cms.js"></script>',
    );
  });
});

test('refuses to publish an entry whose branch has moved on since it was opened', async ({
  cms,
  github,
  page,
}) => {
  const pullRequest = openEntryPullRequest(github, {
    slug: 'second-post',
    files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
    status: 'pending_publish',
  });

  await cms.open();

  const editor = await openEntry(page, 'Second Post');

  // Pushed after the entry has been reviewed, so publishing would merge what nobody has seen
  github.commit(
    { 'content/posts/second-post.md': post('Second Post', 'Something else entirely.') },
    { branch: 'cms/posts/second-post', author: github.colleague },
  );

  await editor.getByRole('button', { name: 'Publish Entry' }).click();
  await page
    .getByRole('alertdialog', { name: 'Publish Entry' })
    .getByRole('button', { name: 'Publish', exact: true })
    .click();

  await expect(page.getByRole('alert')).toContainText(
    'The entry has been changed since you opened it.',
  );
  expect(pullRequest.state).toBe('open');
  expect(github.readFile('content/posts/second-post.md')).toBeUndefined();
});

test.describe('with `squash_merges`', () => {
  test.use({
    config: { ...WORKFLOW_CONFIG, backend: { ...WORKFLOW_CONFIG.backend, squash_merges: true } },
  });

  test('squashes the pull request into a single commit', async ({ cms, github, page }) => {
    const pullRequest = openEntryPullRequest(github, {
      slug: 'second-post',
      files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
      status: 'pending_publish',
    });

    const { oid: mainBefore } = github.head;

    await cms.open();

    const editor = await openEntry(page, 'Second Post');

    await editor.getByRole('button', { name: 'Publish Entry' }).click();
    await page
      .getByRole('alertdialog', { name: 'Publish Entry' })
      .getByRole('button', { name: 'Publish', exact: true })
      .click();

    await expect.poll(() => pullRequest.state).toBe('merged');
    expect(github.head).toMatchObject({
      parents: [mainBefore],
      message: 'Update Post “second-post”',
    });
    expect(github.readFile('content/posts/second-post.md')).toBe(
      post('Second Post', 'Coming soon.'),
    );
  });
});

test('deletes an unpublished entry by closing its pull request', async ({ cms, github, page }) => {
  const { oid: mainBefore } = github.head;

  const pullRequest = openEntryPullRequest(github, {
    slug: 'second-post',
    files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
  });

  await cms.open();
  await openEntry(page, 'Second Post');
  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Show Editor Options' }),
    page.getByRole('menuitem', { name: 'Delete Entry' }),
  );
  await page
    .getByRole('alertdialog', { name: 'Delete Entry' })
    .getByRole('button', { name: 'Delete' })
    .click();

  await expect.poll(() => pullRequest.state).toBe('closed');
  await expect.poll(() => github.refs.has('cms/posts/second-post')).toBe(false);
  expect(github.head.oid).toBe(mainBefore);
  await expect(getEntryRows(page)).toHaveText([/First Post/]);
});

test('marks a published entry for deletion with a pull request', async ({ cms, github, page }) => {
  await cms.open();
  await openEntry(page, 'First Post');
  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Show Editor Options' }),
    page.getByRole('menuitem', { name: 'Delete Entry' }),
  );
  await page
    .getByRole('alertdialog', { name: 'Delete Entry' })
    .getByRole('button', { name: 'Delete' })
    .click();

  await expect
    .poll(() => github.pullRequests)
    .toMatchObject([
      { head: 'cms/posts/first-post', state: 'open', labels: ['sveltia-cms/pending_deletion'] },
    ]);
  expect(github.readFile('content/posts/first-post.md', 'cms/posts/first-post')).toBeUndefined();
  // Still published until the deletion is
  expect(github.readFile('content/posts/first-post.md')).toBe(post('First Post', 'Hello, world!'));
});

test.describe('on the Editorial Workflow page', () => {
  test.beforeEach(({ github }) => {
    openEntryPullRequest(github, {
      slug: 'first-post',
      files: { 'content/posts/first-post.md': null },
      status: 'pending_deletion',
    });
  });

  test('carries out a pending deletion', async ({ cms, github, page }) => {
    await cms.open();
    await getCard(await openBoard(page), 'First Post')
      .getByRole('button', { name: 'Delete Entry' })
      .click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();

    await expect.poll(() => github.pullRequests[0].state).toBe('merged');
    expect(github.readFile('content/posts/first-post.md')).toBeUndefined();
    // The column is gone along with its only card
    await expect(page.getByRole('group', { name: 'Pending Deletion' })).toHaveCount(0);
  });

  test('cancels a pending deletion', async ({ cms, github, page }) => {
    await cms.open();
    await getCard(await openBoard(page), 'First Post')
      .getByRole('button', { name: 'Cancel Deletion' })
      .click();
    await page
      .getByRole('alertdialog', { name: 'Cancel Deletion' })
      .getByRole('button', { name: 'Cancel Deletion' })
      .click();

    await expect.poll(() => github.pullRequests[0].state).toBe('closed');
    await expect.poll(() => github.refs.has('cms/posts/first-post')).toBe(false);
    expect(github.readFile('content/posts/first-post.md')).toBe(
      post('First Post', 'Hello, world!'),
    );
    // The column is gone along with its only card
    await expect(page.getByRole('group', { name: 'Pending Deletion' })).toHaveCount(0);
  });
});

test('discards the changes to a published entry', async ({ cms, github, page }) => {
  const pullRequest = openEntryPullRequest(github, {
    slug: 'first-post',
    files: { 'content/posts/first-post.md': post('First Post', 'Hello again!') },
  });

  await cms.open();
  await openEntry(page, 'First Post');
  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Show Editor Options' }),
    page.getByRole('menuitem', { name: 'Discard Changes' }),
  );
  await page
    .getByRole('alertdialog', { name: 'Discard Changes' })
    .getByRole('button', { name: 'Discard' })
    .click();

  await expect.poll(() => pullRequest.state).toBe('closed');
  await expect.poll(() => github.refs.has('cms/posts/first-post')).toBe(false);
  expect(github.readFile('content/posts/first-post.md')).toBe(post('First Post', 'Hello, world!'));
  // The published version is shown again, without a status
  await expect(getEntryRows(page)).toHaveText([/First Post/]);
  await expect(getEntryRows(page).locator('.status-badge')).toHaveCount(0);
});

test('saves a draft with a required field left empty, but keeps it from review', async ({
  cms,
  github,
  page,
}) => {
  await cms.open();
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);

  await editor.getByRole('textbox', { name: 'Title' }).fill('Second Post');
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(() => github.pullRequests)
    .toMatchObject([{ head: 'cms/posts/second-post', labels: ['sveltia-cms/draft'] }]);
  // The entry isn’t offered for review, as it isn’t complete
  await expect(page.getByRole('alertdialog', { name: 'Send for Review' })).toHaveCount(0);

  await openEntry(page, 'Second Post');
  await cms.chooseMenuItem(
    page.getByRole('button', { name: /Status: .*Draft/ }),
    page.getByRole('menuitem', { name: 'Send for Review' }),
  );

  await expect(page.getByRole('alert').filter({ hasText: 'The entry has errors.' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Status: .*Draft/ })).toBeVisible();
  expect(github.pullRequests[0]).toMatchObject({ labels: ['sveltia-cms/draft'], draft: true });
});

test('refuses to publish an entry with a required field left empty', async ({
  cms,
  github,
  page,
}) => {
  const pullRequest = openEntryPullRequest(github, {
    slug: 'second-post',
    files: { 'content/posts/second-post.md': '---\ntitle: Second Post\n---\n' },
    status: 'pending_publish',
  });

  const { oid: mainBefore } = github.head;

  await cms.open();

  const editor = await openEntry(page, 'Second Post');

  await editor.getByRole('button', { name: 'Publish Entry' }).click();
  await page
    .getByRole('alertdialog', { name: 'Publish Entry' })
    .getByRole('button', { name: 'Publish', exact: true })
    .click();

  await expect(
    page.getByRole('alert').filter({ hasText: 'Please correct them before publishing it.' }),
  ).toBeVisible();
  expect(pullRequest.state).toBe('open');
  expect(github.head.oid).toBe(mainBefore);
});

test('resets a branch left over from an earlier pull request', async ({ cms, github, page }) => {
  // A pull request closed on GitHub, which left its branch behind
  const leftover = openEntryPullRequest(github, {
    slug: 'second-post',
    files: {
      'content/posts/second-post.md': post('Second Post', 'An old idea.'),
      'content/posts/stale.md': post('Stale', 'Thrown away.'),
    },
  });

  Object.assign(leftover, { state: 'closed', lastHead: github.refs.get('cms/posts/second-post') });

  await cms.open();
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);

  await editor.getByRole('textbox', { name: 'Title' }).fill('Second Post');
  await editor.getByRole('textbox', { name: 'Body' }).fill('A new idea.');
  await editor.getByRole('button', { name: 'Save' }).click();
  await page
    .getByRole('alertdialog', { name: 'Send for Review' })
    .getByRole('button', { name: 'Later' })
    .click();

  await expect
    .poll(() => github.pullRequests.map(({ state }) => state))
    .toEqual(['closed', 'open']);
  expect(github.readFile('content/posts/second-post.md', 'cms/posts/second-post')).toBe(
    post('Second Post', 'A new idea.'),
  );
  // What was thrown away doesn’t come back with the new pull request
  expect(github.readFile('content/posts/stale.md', 'cms/posts/second-post')).toBeUndefined();
});

test('drops a labelled pull request moved to another base branch from the board', async ({
  cms,
  github,
  page,
}) => {
  // A pull request the CMS opened and labelled, whose base branch a maintainer then changed on
  // GitHub. It goes somewhere the CMS doesn’t manage, so publishing the entry from the board would
  // merge it into that branch instead
  const moved = openEntryPullRequest(github, {
    slug: 'second-post',
    files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
  });

  github.createBranch('develop', github.head.oid);
  moved.base = 'develop';

  await cms.open();

  // The entry isn’t listed as unpublished, and the board has nothing on it
  await expect(getEntryRows(page)).toHaveText([/First Post/]);
  await page.getByRole('radio', { name: 'Editorial Workflow' }).click();

  const board = page.getByRole('group', { name: 'Editorial Workflow' });

  // Wait for the board itself, or an empty column would read as one that hasn’t rendered yet
  await expect(board.getByRole('list', { name: 'Drafts' })).toBeVisible();
  await expect(board.getByRole('listitem')).toHaveCount(0);
  // Its label is left as it stands, rather than moved as the entry changes status
  expect(moved).toMatchObject({ base: 'develop', state: 'open', labels: ['sveltia-cms/draft'] });
});

test('refuses to save onto a workflow branch with a pull request to another branch', async ({
  cms,
  github,
  page,
}) => {
  // A workflow branch someone else is working on
  github.createBranch('cms/posts/second-post', github.head.oid);
  github.commit(
    { 'content/posts/draft-notes.md': post('Draft Notes', 'Someone else’s work.') },
    { branch: 'cms/posts/second-post', author: github.colleague },
  );
  github.createBranch('develop', github.head.oid);

  // A pull request they opened from that branch to a branch the CMS doesn’t manage. It isn’t the
  // entry’s, so the CMS must neither act on it, wipe what it’s built on, nor commit onto it: their
  // work would then go out with the entry
  const decoy = github.openPullRequest({
    title: 'Tidy up the posts',
    head: 'cms/posts/second-post',
    base: 'develop',
  });

  const branchHead = github.refs.get('cms/posts/second-post');

  await cms.open();
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);

  await editor.getByRole('textbox', { name: 'Title' }).fill('Second Post');
  await editor.getByRole('textbox', { name: 'Body' }).fill('A new idea.');
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByRole('alertdialog', { name: 'Error' })).toContainText(
    'Another request (\u2068#1\u2069) is already open for this entry outside the CMS.',
  );
  expect(github.pullRequests).toHaveLength(1);
  expect(decoy).toMatchObject({
    title: 'Tidy up the posts',
    base: 'develop',
    state: 'open',
    labels: [],
  });
  expect(github.refs.get('cms/posts/second-post')).toBe(branchHead);
});

test('refuses to save onto a pull request that has lost its status label', async ({
  cms,
  github,
  page,
}) => {
  const pullRequest = openEntryPullRequest(github, {
    slug: 'first-post',
    files: { 'content/posts/first-post.md': post('First Post', 'Hello again!') },
  });

  pullRequest.labels = ['documentation'];

  const branchHead = github.refs.get('cms/posts/first-post');

  await cms.open();

  // Without its label, the pull request isn’t one the CMS lists, so what else it holds hasn’t been
  // shown. Committing the entry onto it would put that on the board as the entry’s own
  const editor = await openEntry(page, 'First Post');

  await expect(editor.getByRole('textbox', { name: 'Body' })).toHaveValue('Hello, world!');
  await editor.getByRole('textbox', { name: 'Body' }).fill('Hello once more!');
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByRole('alertdialog', { name: 'Error' })).toContainText(
    `Another request (\u2068#${pullRequest.number}\u2069) is already open for this entry`,
  );
  expect(pullRequest.labels).toEqual(['documentation']);
  expect(github.pullRequests).toHaveLength(1);
  expect(github.refs.get('cms/posts/first-post')).toBe(branchHead);
});

test('deletes several unpublished entries at once', async ({ cms, github, page }) => {
  const pullRequests = ['second-post', 'third-post'].map((slug) =>
    openEntryPullRequest(github, {
      slug,
      files: { [`content/posts/${slug}.md`]: post(slug, 'Coming soon.') },
    }),
  );

  await cms.open();
  await page.getByRole('checkbox', { name: /Select .*second-post/ }).check();
  await page.getByRole('checkbox', { name: /Select .*third-post/ }).check();
  await page.getByRole('button', { name: 'Delete Selected Entries' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();

  await expect.poll(() => pullRequests.map(({ state }) => state)).toEqual(['closed', 'closed']);
  // The branches are deleted once the pull requests are closed
  await expect.poll(() => github.getWorkflowBranches()).toEqual([]);
  await expect(getEntryRows(page)).toHaveText([/First Post/]);
});

test.describe('with an image field', () => {
  test.use({
    config: {
      ...WORKFLOW_CONFIG,
      collections: [
        {
          ...WORKFLOW_CONFIG.collections[0],
          fields: [
            ...WORKFLOW_CONFIG.collections[0].fields,
            { name: 'cover', label: 'Cover', widget: 'image', required: false },
          ],
        },
      ],
    },
  });

  test('saves an uploaded image to the branch, and publishes it with the entry', async ({
    cms,
    github,
    page,
  }) => {
    const image = createPNG({ color: [255, 128, 0] });

    await cms.open();
    await page.getByRole('button', { name: 'Create New Entry' }).first().click();

    const editor = getEditor(page);

    await editor.getByRole('textbox', { name: 'Title' }).fill('Second Post');
    await editor.getByRole('textbox', { name: 'Body' }).fill('Coming soon.');
    await editor
      .getByRole('group', { name: '“\u2068Cover\u2069” Field' })
      .locator('input[type="file"]')
      .first()
      .setInputFiles({ name: 'sunrise.png', mimeType: 'image/png', buffer: image });
    await expect(editor.getByRole('button', { name: 'Remove Image' })).toBeVisible();
    await editor.getByRole('button', { name: 'Save' }).click();
    await page
      .getByRole('alertdialog', { name: 'Send for Review' })
      .getByRole('button', { name: 'Later' })
      .click();

    await expect
      .poll(() => github.readFile('content/posts/second-post.md', 'cms/posts/second-post'))
      .toMatch(/cover: \/images\/sunrise\.png/);

    const branchHead = github.getHead('cms/posts/second-post');

    expect(github.blobs.get(branchHead.tree.get('static/images/sunrise.png') ?? '')).toEqual(image);
    // Nothing is on the site until the entry is published
    expect(github.head.tree.has('static/images/sunrise.png')).toBe(false);

    const [pullRequest] = github.pullRequests;

    await openEntry(page, 'Second Post');
    await cms.chooseMenuItem(
      page.getByRole('button', { name: /Status: .*Draft/ }),
      page.getByRole('menuitem', { name: 'Mark as Ready' }),
    );
    await confirmMarkingAsReady(page, 'static/images/sunrise.png');
    await expect.poll(() => pullRequest.labels).toEqual(['sveltia-cms/pending_publish']);
    await editor.getByRole('button', { name: 'Publish Entry' }).click();
    await page
      .getByRole('alertdialog', { name: 'Publish Entry' })
      .getByRole('button', { name: 'Publish', exact: true })
      .click();

    await expect.poll(() => pullRequest.state).toBe('merged');
    expect(github.blobs.get(github.head.tree.get('static/images/sunrise.png') ?? '')).toEqual(
      image,
    );

    // The image is listed in the Asset Library once it’s published
    await page.getByRole('radio', { name: 'Assets' }).click();
    await expect(
      page.getByRole('grid', { name: 'Assets' }).getByRole('row', { name: 'sunrise.png' }),
    ).toBeVisible();
  });

  test('takes a replaced image off the branch, so the entry can be published', async ({
    cms,
    github,
    page,
  }) => {
    const firstImage = createPNG({ color: [255, 128, 0] });
    const secondImage = createPNG({ color: [0, 128, 255] });
    const editor = getEditor(page);

    const coverInput = editor
      .getByRole('group', { name: '“\u2068Cover\u2069” Field' })
      .locator('input[type="file"]')
      .first();

    await cms.open();
    await page.getByRole('button', { name: 'Create New Entry' }).first().click();
    await editor.getByRole('textbox', { name: 'Title' }).fill('Second Post');
    await editor.getByRole('textbox', { name: 'Body' }).fill('Coming soon.');
    await coverInput.setInputFiles({
      name: 'sunrise.png',
      mimeType: 'image/png',
      buffer: firstImage,
    });
    await expect(editor.getByRole('button', { name: 'Remove Image' })).toBeVisible();
    await editor.getByRole('button', { name: 'Save' }).click();
    await page
      .getByRole('alertdialog', { name: 'Send for Review' })
      .getByRole('button', { name: 'Later' })
      .click();

    await expect
      .poll(() => github.readFile('content/posts/second-post.md', 'cms/posts/second-post'))
      .toMatch(/cover: \/images\/sunrise\.png/);

    // Replace the image in the same draft
    await openEntry(page, 'Second Post');
    await editor.getByRole('button', { name: 'Remove Image' }).click();
    await coverInput.setInputFiles({
      name: 'sunset.png',
      mimeType: 'image/png',
      buffer: secondImage,
    });
    await expect(editor.getByRole('button', { name: 'Remove Image' })).toBeVisible();
    await editor.getByRole('button', { name: 'Save' }).click();
    await page
      .getByRole('alertdialog', { name: 'Send for Review' })
      .getByRole('button', { name: 'Later' })
      .click();

    await expect
      .poll(() => github.readFile('content/posts/second-post.md', 'cms/posts/second-post'))
      .toMatch(/cover: \/images\/sunset\.png/);

    const branchTree = github.getHead('cms/posts/second-post').tree;

    expect(github.blobs.get(branchTree.get('static/images/sunset.png') ?? '')).toEqual(secondImage);
    // The first upload, which nothing uses anymore, is gone from the branch
    expect(branchTree.has('static/images/sunrise.png')).toBe(false);

    const [pullRequest] = github.pullRequests;

    await openEntry(page, 'Second Post');
    await cms.chooseMenuItem(
      page.getByRole('button', { name: /Status: .*Draft/ }),
      page.getByRole('menuitem', { name: 'Mark as Ready' }),
    );
    await confirmMarkingAsReady(page, 'static/images/sunset.png');
    await expect.poll(() => pullRequest.labels).toEqual(['sveltia-cms/pending_publish']);
    await editor.getByRole('button', { name: 'Publish Entry' }).click();
    await page
      .getByRole('alertdialog', { name: 'Publish Entry' })
      .getByRole('button', { name: 'Publish', exact: true })
      .click();

    await expect.poll(() => pullRequest.state).toBe('merged');
    expect(github.head.tree.has('static/images/sunset.png')).toBe(true);
    expect(github.head.tree.has('static/images/sunrise.png')).toBe(false);
  });
});

test.describe('without a configured branch', () => {
  test.use({
    config: {
      ...WORKFLOW_CONFIG,
      backend: { name: WORKFLOW_CONFIG.backend.name, repo: WORKFLOW_CONFIG.backend.repo },
    },
  });

  test('lists an unpublished entry against the default branch', async ({ cms, github, page }) => {
    openEntryPullRequest(github, {
      slug: 'second-post',
      files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
    });

    await cms.open();

    // The pull requests can only be told apart from someone else’s once the default branch is known
    await expect(getEntryRows(page)).toHaveText([
      /Unpublished Entries/,
      /Second Post.*Draft/,
      /Published Entries/,
      /First Post/,
    ]);
    await openEntry(page, 'Second Post');
  });
});
