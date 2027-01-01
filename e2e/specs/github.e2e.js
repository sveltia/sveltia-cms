import { createPNG } from '../fixtures/files.js';
import { expect, GITHUB_CONFIG, test } from '../fixtures/test.js';
import {
  checkWarningAfterOtherTabLoads,
  checkWarningAfterOtherTabSaves,
  getEditor,
  getEntryRows,
  openFirstPost,
  openRevisionsDialog,
  restoreFirstRevision,
} from '../fixtures/ui.js';

/**
 * @import { Locator, Page, Request } from '@playwright/test';
 */

const POST_PATH = 'content/posts/first-post.md';
const FIRST_POST = '---\ntitle: First Post\n---\n\nHello, world!\n';
/**
 * Whether a request asks for the head of the branch: the query for its latest commit.
 * @param {Request} request Request.
 * @returns {boolean} Result.
 */
const isHeadRequest = (request) => !!request.postData()?.includes('history(first: 1)');

test.use({ config: GITHUB_CONFIG });

test.beforeEach(async ({ github }) => {
  github.commit({ 'content/posts/first-post.md': FIRST_POST });
});

test('signs in with the stored session and lists the entries', async ({ cms, page }) => {
  await cms.open();
  await expect(page.getByRole('button', { name: 'Show Account Menu' })).toBeVisible();
  await expect(
    page.getByRole('group', { name: 'Entry List' }).getByRole('row', { name: /First Post/ }),
  ).toBeVisible();
});

test('lists the entries of a repository too big to list at once', async ({ cms, github, page }) => {
  github.commit({
    'README.md': '# Site\n',
    'content/posts/second-post.md': '---\ntitle: Second Post\n---\n',
  });
  // GitHub truncates the recursive listing of the file tree, so the folders are listed one by one
  github.truncateTree = true;

  await cms.open();
  await expect(page.getByRole('row', { name: /Second Post/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
});

test.describe('with the commit date as a sortable field', () => {
  test.use({
    config: {
      ...GITHUB_CONFIG,
      collections: [{ ...GITHUB_CONFIG.collections[0], sortable_fields: ['title', 'commit_date'] }],
    },
  });

  test('sorts the entries by their commits, although a file has no commit', async ({
    cms,
    github,
    page,
  }) => {
    github.commit({ 'content/posts/second-post.md': '---\ntitle: Second Post\n---\n' });
    github.commit({ 'content/posts/third-post.md': '---\ntitle: Third Post\n---\n' });
    // The file was deleted after the CMS fetched the file tree, so no commit is found for it
    github.pathsWithoutHistory.add('content/posts/second-post.md');

    await cms.open();
    await expect(getEntryRows(page)).toHaveCount(3);
    // The commit metadata is fetched after the entries are listed
    await cms.chooseMenuItem(
      page.getByRole('button', { name: 'Sort', exact: true }),
      page.getByRole('menuitemradio', { name: /Updated on.*new to old/ }),
    );
    await expect(getEntryRows(page)).toHaveText([/Third Post/, /First Post/, /Second Post/]);
  });
});

test('offers to sort by the commit date and author with the default sortable fields', async ({
  cms,
  github,
  page,
}) => {
  // The collection has no `date` or `author` field, which the default sort keys include
  github.commit({ 'content/posts/second-post.md': '---\ntitle: Second Post\n---\n' });
  github.commit({ 'content/posts/third-post.md': '---\ntitle: Third Post\n---\n' });

  await cms.open();
  await expect(getEntryRows(page)).toHaveCount(3);
  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Sort', exact: true }),
    page.getByRole('menuitemradio', { name: /Updated on.*new to old/ }),
  );
  await expect(getEntryRows(page)).toHaveText([/Third Post/, /Second Post/, /First Post/]);
  await page.getByRole('button', { name: 'Sort', exact: true }).click();
  await expect(page.getByRole('menuitemradio', { name: /Updated by/ }).first()).toBeVisible();
});

test('tells the user about an incident on GitHub until it’s over', async ({
  cms,
  github,
  page,
}) => {
  github.statusIndicator = 'major';
  await page.clock.install();
  await cms.open();

  const infobar = page.getByRole('alert').filter({ hasText: /is experiencing/ });

  await expect(infobar).toHaveText(
    /GitHub.* is experiencing a major incident\. You may want to wait until the situation has improved\./,
  );

  // The details are on the GitHub status page
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    infobar.getByRole('button', { name: 'Details' }).click(),
  ]);

  expect(new URL(popup.url()).hostname).toBe('www.githubstatus.com');
  await popup.close();

  // The status is checked again every 5 minutes
  github.statusIndicator = 'minor';
  await page.clock.fastForward('05:00');
  await expect(infobar).toHaveText(
    /GitHub.* is experiencing a minor incident\. Your workflow may be affected\./,
  );

  github.statusIndicator = 'none';
  await page.clock.fastForward('05:00');
  await expect(infobar).toBeHidden();
});

test('refuses a user who can only read the repository', async ({ cms, github, page }) => {
  github.canWrite = false;

  await cms.open();
  await expect(page.getByRole('alert')).toContainText(
    /You don’t have write access to the .*e2e-site.* repository/,
  );
});

test('refuses a user who can’t see the repository', async ({ cms, github, page }) => {
  github.canRead = false;

  await cms.open();
  await expect(page.getByRole('alert')).toContainText(
    /You don’t have access to the .*e2e-site.* repository/,
  );
});

test('makes the content read-only when the user can’t push to the branch', async ({
  cms,
  github,
  page,
}) => {
  github.branchRule = { viewerCanPush: false };

  await cms.open();
  await expect(
    page.getByText(/You don’t have permission to push to the .*main.* branch/),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create New Entry' })).toBeDisabled();
});

test('commits a change to the branch', async ({ cms, github, page }) => {
  const { oid: headBefore } = github.head;

  await cms.open();

  const editor = await openFirstPost(page);

  await editor.getByRole('textbox', { name: 'Body' }).fill('Hello from Mona!');
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(() => github.readFile('content/posts/first-post.md'))
    .toBe('---\ntitle: First Post\n---\n\nHello from Mona!\n');
  expect(github.received).toHaveLength(1);
  expect(github.received[0]).toMatchObject({
    expectedHeadOid: headBefore,
    message: { headline: 'Update Post “first-post”' },
  });
  expect(github.head.author.login).toBe(github.user.login);
});

test('makes a save started during another one on top of that one', async ({
  cms,
  github,
  page,
}) => {
  github.commit({ 'content/posts/second-post.md': '---\ntitle: Second Post\n---\n' });
  await cms.open();

  const { promise: released, resolve: release } = Promise.withResolvers();
  const { promise: held, resolve: hold } = Promise.withResolvers();
  let commitCount = 0;

  // The first commit takes a while, as a large one does
  await page.route('https://api.github.com/graphql', async (route) => {
    if (route.request().postData()?.includes('createCommitOnBranch')) {
      commitCount += 1;

      if (commitCount === 1) {
        hold(undefined);
        await released;
      }
    }

    await route.fallback();
  });

  const editor = await openFirstPost(page);

  await editor.getByRole('textbox', { name: 'Body' }).fill('Hello from Mona!');
  await editor.getByRole('button', { name: 'Save' }).click();
  await held;

  // The user goes on to another entry while the first one is being saved
  await page.getByRole('button', { name: 'Cancel Editing' }).click();
  await page.getByRole('row', { name: /Second Post/ }).click();
  await editor.getByRole('textbox', { name: 'Body' }).fill('Hello again!');
  await editor.getByRole('button', { name: 'Save' }).click();
  release(undefined);

  await expect
    .poll(() => github.readFile('content/posts/second-post.md'))
    .toBe('---\ntitle: Second Post\n---\n\nHello again!\n');
  expect(github.readFile('content/posts/first-post.md')).toBe(
    '---\ntitle: First Post\n---\n\nHello from Mona!\n',
  );
  // The second commit was made on top of the first one, rather than refused as the branch moved
  expect(github.received).toHaveLength(2);
  expect(github.received[1].expectedHeadOid).not.toBe(github.received[0].expectedHeadOid);
  await expect(page.getByRole('alertdialog', { name: 'Error' })).toHaveCount(0);
});

test('lists an entry a colleague has added, on the next scheduled check', async ({
  cms,
  github,
  page,
}) => {
  // The CMS checks the repository for changes every minute
  await page.clock.install();
  await cms.open();
  await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();

  github.commit({ 'content/posts/second-post.md': '---\ntitle: Second Post\n---\n' });
  await page.clock.fastForward('01:01');

  await expect(page.getByRole('row', { name: /Second Post/ })).toBeVisible();
});

test('fetches a colleague’s change again after failing to fetch it', async ({
  cms,
  github,
  page,
}) => {
  await cms.open();
  await expect(page.getByRole('row', { name: 'First Post' })).toBeVisible();

  const { tree } = github.commit({
    'content/posts/first-post.md': '---\ntitle: Revised Post\n---\n\nHello from Alex!\n',
  });

  const sha = /** @type {string} */ (tree.get('content/posts/first-post.md'));
  let failed = false;

  // The request for the changed file fails once, as the network drops
  await page.route('https://api.github.com/**', async (route) => {
    const request = route.request();

    if (!failed && `${request.url()}${request.postData() ?? ''}`.includes(sha)) {
      failed = true;
      await route.abort('failed');
    } else {
      await route.fallback();
    }
  });
  await page.reload();
  await expect(page.getByText('Couldn’t connect to the server.')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('row', { name: 'Revised Post' })).toBeVisible();
  await expect(page.getByRole('row', { name: 'First Post' })).toHaveCount(0);
});

test('keeps the entries a colleague has deleted out of the list after reloading', async ({
  cms,
  github,
  page,
}) => {
  await cms.open();
  await expect(page.getByRole('row', { name: 'First Post' })).toBeVisible();

  github.commit({ 'content/posts/first-post.md': null });
  await page.reload();
  await expect(page.getByText('This collection has no entries yet.')).toBeVisible();

  // Reloaded at the same head, the file list is restored from the cache, which must no longer hold
  // the deleted file
  await page.reload();
  await expect(page.getByText('This collection has no entries yet.')).toBeVisible();
  await expect(page.getByRole('row', { name: 'First Post' })).toHaveCount(0);
});

test('reloads an open entry a colleague has changed', async ({ cms, github, page }) => {
  await page.clock.install();
  await cms.open();

  const editor = await openFirstPost(page);

  github.commit({
    'content/posts/first-post.md': '---\ntitle: First Post\n---\n\nHello from Alex!\n',
  });
  // Coming back to the window checks for changes, once some time has passed since the last check
  await page.clock.fastForward('00:11');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));

  const notice = editor.getByRole('alert');

  await expect(notice).toContainText(/Alex.*changed this entry/);
  await notice.getByRole('button', { name: 'Reload Entry' }).click();
  await expect(editor.getByRole('textbox', { name: 'Body' })).toHaveValue('Hello from Alex!');
});

test('warns before saving over a colleague’s change', async ({ cms, github, page }) => {
  await cms.open();

  const editor = await openFirstPost(page);

  github.commit({
    'content/posts/first-post.md': '---\ntitle: First Post\n---\n\nHello from Alex!\n',
  });
  await editor.getByRole('textbox', { name: 'Body' }).fill('Hello from Mona!');
  await editor.getByRole('button', { name: 'Save' }).click();

  const dialog = page.getByRole('alertdialog', { name: 'Entry Changed by Someone Else' });

  await expect(dialog).toContainText(/Alex.*changed this entry/);
  expect(github.received).toHaveLength(0);
  await dialog.getByRole('button', { name: 'Save Anyway' }).click();

  await expect
    .poll(() => github.readFile('content/posts/first-post.md'))
    .toBe('---\ntitle: First Post\n---\n\nHello from Mona!\n');
});

test('warns before saving over a colleague’s change another tab has loaded', async ({
  cms,
  github,
  page,
}) => {
  await checkWarningAfterOtherTabLoads({ cms, page, host: github, path: POST_PATH, isHeadRequest });
});

test('warns before saving over a change saved in another tab', async ({ cms, github, page }) => {
  await checkWarningAfterOtherTabSaves({ cms, page, host: github, path: POST_PATH, isHeadRequest });
});

test('saves again after the branch moved during the commit', async ({ cms, github, page }) => {
  await cms.open();

  const editor = await openFirstPost(page);

  // Someone else commits between the check before saving and the commit itself
  // eslint-disable-next-line jsdoc/require-jsdoc
  github.beforeCommit = () => {
    github.commit({ 'content/posts/second-post.md': '---\ntitle: Second Post\n---\n' });
  };

  await editor.getByRole('textbox', { name: 'Body' }).fill('Hello from Mona!');
  await editor.getByRole('button', { name: 'Save' }).click();

  const dialog = page.getByRole('alertdialog', { name: 'Error' });

  await expect(dialog).toContainText('The repository has been updated by someone else');
  await dialog.getByRole('button', { name: 'OK' }).click();
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(() => github.readFile('content/posts/first-post.md'))
    .toBe('---\ntitle: First Post\n---\n\nHello from Mona!\n');
  // The other change is kept
  expect(github.readFile('content/posts/second-post.md')).toBe('---\ntitle: Second Post\n---\n');
  expect(github.received).toHaveLength(2);
});

test('compares the revisions of an entry and restores one as unsaved changes', async ({
  cms,
  github,
  page,
}) => {
  github.commit(
    { 'content/posts/first-post.md': '---\ntitle: First Post\n---\n\nHello, Sveltia!\n' },
    { message: 'Reword the greeting' },
  );
  await cms.open();

  const editor = await restoreFirstRevision(page, 'Reword the greeting');

  // Saved as a new commit
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => github.readFile('content/posts/first-post.md')).toBe(FIRST_POST);
});

test('compares the unsaved changes with the saved revisions', async ({ cms, github, page }) => {
  github.commit(
    { 'content/posts/first-post.md': '---\ntitle: First Post\n---\n\nHello, Sveltia!\n' },
    { message: 'Reword the greeting' },
  );
  await cms.open();

  const editor = getEditor(page);

  await page.getByRole('row', { name: /First Post/ }).click();
  await editor.getByRole('textbox', { name: 'Body' }).fill('Hello, everyone!');

  const dialog = await openRevisionsDialog(page);
  const body = dialog.getByRole('region', { name: 'Body' });

  // The newest saved revision is followed by the unsaved changes
  await expect(dialog).toContainText('Current revision');
  await dialog.getByRole('button', { name: 'Next' }).click();
  await expect(dialog).toContainText('Unsaved changes');
  await expect(dialog.getByRole('button', { name: 'Next' })).toBeDisabled();
  await expect(body.locator('del')).toHaveText('Sveltia');
  await expect(body.locator('ins')).toHaveText('everyone');
  // Nothing else has changed, including the values the editor fills in
  await expect(dialog.getByRole('region')).toHaveCount(1);
  // The unsaved changes are already in the editor
  await expect(dialog.getByRole('button', { name: 'Restore This Revision' })).toBeDisabled();

  // Compared with the first revision too
  await dialog.getByRole('switch', { name: 'Compare any two revisions' }).click();
  await dialog.getByRole('slider', { name: 'From' }).press('Home');
  await expect(body.locator('del')).toHaveText('world');
  await expect(body.locator('ins')).toHaveText('everyone');
});

test.describe('with an Image field', () => {
  const [collection] = GITHUB_CONFIG.collections;

  test.use({
    config: {
      ...GITHUB_CONFIG,
      collections: [
        {
          ...collection,
          fields: [...collection.fields, { name: 'image', label: 'Image', widget: 'image' }],
        },
      ],
    },
  });

  test('shows the images an entry referred to in each revision', async ({ cms, github, page }) => {
    github.commit({
      'static/images/red.png': createPNG({ color: [255, 0, 0] }),
      'static/images/blue.png': createPNG({ color: [0, 0, 255] }),
      'content/posts/first-post.md': '---\ntitle: First Post\nimage: /images/red.png\n---\n',
    });
    github.commit(
      { 'content/posts/first-post.md': '---\ntitle: First Post\nimage: /images/blue.png\n---\n' },
      { message: 'Change the image' },
    );
    await cms.open();
    await page.getByRole('row', { name: /First Post/ }).click();

    const image = (await openRevisionsDialog(page)).getByRole('region', { name: 'Image' });

    // A thumbnail of each side, along with the paths
    await expect(image.locator('img')).toHaveCount(2);
    await expect(image.locator('del')).toHaveText('red');
    await expect(image.locator('ins')).toHaveText('blue');
  });
});

test.describe('with a single-file collection', () => {
  const PATH = 'data/members.json';

  test.use({
    config: {
      ...GITHUB_CONFIG,
      collections: [
        {
          name: 'members',
          label: 'Members',
          label_singular: 'Member',
          file: PATH,
          identifier_field: 'name',
          create: true,
          fields: [
            { name: 'name', label: 'Name' },
            { name: 'role', label: 'Role' },
          ],
        },
      ],
    },
  });

  test('restores the entry being edited and leaves the others alone', async ({
    cms,
    github,
    page,
  }) => {
    /**
     * Format the file.
     * @param {object[]} members Members.
     * @returns {string} File content.
     */
    const format = (members) => `${JSON.stringify(members, null, 2)}\n`;

    github.commit({
      [PATH]: format([
        { name: 'Alice', role: 'Writer' },
        { name: 'Bob', role: 'Intern' },
      ]),
    });
    // Alice has left, so Bob has moved to her position, and Carol has joined
    github.commit({
      [PATH]: format([
        { name: 'Bob', role: 'Editor' },
        { name: 'Carol', role: 'Designer' },
      ]),
    });
    await cms.open();
    await page.getByRole('row', { name: /Bob/ }).click();

    const dialog = await openRevisionsDialog(page, { commitCount: 2 });
    const role = dialog.getByRole('region', { name: 'Role' });

    await expect(role.locator('del')).toHaveText('Intern');
    await expect(role.locator('ins')).toHaveText('Editor');
    await dialog.getByRole('button', { name: 'Previous' }).click();
    await dialog.getByRole('button', { name: 'Restore This Revision' }).click();
    await expect(dialog).toBeHidden();

    const editor = getEditor(page);

    await expect(editor.getByRole('textbox', { name: 'Name' })).toHaveValue('Bob');
    await expect(editor.getByRole('textbox', { name: 'Role' })).toHaveValue('Intern');
    await editor.getByRole('button', { name: 'Save' }).click();
    await expect
      .poll(() => JSON.parse(github.readFile(PATH) ?? ''))
      .toEqual([
        { name: 'Bob', role: 'Intern' },
        { name: 'Carol', role: 'Designer' },
      ]);
  });
});

test.describe('with field groups', () => {
  const [{ fields, ...collection }] = GITHUB_CONFIG.collections;

  test.use({
    config: {
      ...GITHUB_CONFIG,
      collections: [
        {
          ...collection,
          field_groups: [
            { name: 'content', label: 'Content', fields },
            { name: 'meta', label: 'Meta', fields: [{ name: 'author', label: 'Author' }] },
            {
              name: 'internal',
              label: 'Internal',
              hidden: true,
              fields: [{ name: 'status', label: 'Status' }],
            },
          ],
        },
      ],
    },
  });

  test('compares and restores the fields of every group in one list, hidden ones included', async ({
    cms,
    github,
    page,
  }) => {
    const path = 'content/posts/first-post.md';
    const old = '---\ntitle: First Post\nauthor: Alice\nstatus: new\n---\n\nHello, world!\n';

    github.commit({ [path]: old });
    github.commit({
      [path]: old
        .replace('world', 'Sveltia')
        .replace('author: Alice', 'author: Bob')
        .replace('status: new', 'status: reviewed'),
    });
    await cms.open();
    await page.getByRole('row', { name: /First Post/ }).click();

    const dialog = await openRevisionsDialog(page);
    const regions = dialog.getByRole('region');

    // In the order of the groups, without the groups themselves
    await expect(regions.getByRole('heading')).toHaveText(['Body', 'Author', 'Status']);
    await expect(dialog.getByRole('region', { name: 'Status' }).locator('ins')).toHaveText(
      'reviewed',
    );
    await expect(dialog.getByRole('tab')).toHaveCount(0);

    await dialog.getByRole('button', { name: 'Previous' }).click();
    await dialog.getByRole('button', { name: 'Restore This Revision' }).click();
    await expect(dialog).toBeHidden();
    await getEditor(page).getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => github.readFile(path)).toBe(old);
  });
});
