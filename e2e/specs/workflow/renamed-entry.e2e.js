import { openEntryPullRequest, post, WORKFLOW_CONFIG } from '../../fixtures/configs/workflow.js';
import { expect, test } from '../../fixtures/test.js';
import { getEditor, openEntry } from '../../fixtures/ui.js';

/**
 * @import { Page } from '@playwright/test';
 */

test.use({ config: WORKFLOW_CONFIG });

const OLD_PATH = 'content/posts/first-post.md';
const NEW_PATH = 'content/posts/renamed-post.md';
const NEW_BRANCH = 'cms/posts/renamed-post';
const OLD_HASH = '#/collections/posts/entries/first-post';

test.beforeEach(async ({ github }) => {
  github.commit({ [OLD_PATH]: post('First Post', 'Hello, world!') });
});

/**
 * Go back to the URL the entry had before it was renamed, and reload the page there.
 * @param {Page} page Page.
 */
const reloadAtOldURL = async (page) => {
  await page.evaluate((hash) => {
    window.location.hash = hash;
  }, OLD_HASH);
  await page.reload();
};

test('opens the draft of a renamed entry at the old URL', async ({ cms, github, page }) => {
  await cms.open();

  const editor = await openEntry(page, 'First Post');

  await editor.getByRole('textbox', { name: 'Title' }).fill('Renamed Post');
  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Show Editor Options' }),
    page.getByRole('menuitem', { name: 'Edit Slug' }),
  );

  const panel = page.getByRole('group', { name: 'Slug', exact: true });

  await panel.getByRole('button', { name: 'Edit Slug' }).click();
  await panel.getByRole('textbox', { name: 'Slug' }).fill('renamed-post');
  await panel.getByRole('textbox', { name: 'Slug' }).press('Enter');
  await editor.getByRole('button', { name: 'Save' }).click();
  await page
    .getByRole('alertdialog', { name: 'Send for Review' })
    .getByRole('button', { name: 'Later' })
    .click();

  await expect
    .poll(() => github.readFile(NEW_PATH, NEW_BRANCH))
    .toBe(post('Renamed Post', 'Hello, world!'));

  await reloadAtOldURL(page);

  const title = getEditor(page).getByRole('textbox', { name: 'Title' });

  await expect(title).toHaveValue('Renamed Post');
  await title.fill('Renamed Post Again');
  await getEditor(page).getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(() => github.readFile(NEW_PATH, NEW_BRANCH))
    .toBe(post('Renamed Post Again', 'Hello, world!'));
  expect(github.pullRequests.map(({ head }) => head)).toEqual([NEW_BRANCH]);
  expect(github.readFile(OLD_PATH, NEW_BRANCH)).toBeUndefined();
});

test('opens another draft that has taken the old slug at the old URL', async ({
  cms,
  github,
  page,
}) => {
  openEntryPullRequest(github, {
    slug: 'renamed-post',
    files: { [OLD_PATH]: null, [NEW_PATH]: post('First Post', 'Hello, world!') },
  });
  openEntryPullRequest(github, {
    slug: 'first-post',
    files: { [OLD_PATH]: post('Another Post', 'Something else entirely.') },
  });

  await cms.open();
  await reloadAtOldURL(page);

  await expect(getEditor(page).getByRole('textbox', { name: 'Title' })).toHaveValue('Another Post');
});
