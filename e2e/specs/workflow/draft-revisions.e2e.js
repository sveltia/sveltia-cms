import { post, WORKFLOW_CONFIG } from '../../fixtures/configs/workflow.js';
import { expect, test } from '../../fixtures/test.js';
import { openEntry } from '../../fixtures/ui.js';

test.use({ config: WORKFLOW_CONFIG });

const POST_PATH = 'content/posts/first-post.md';
const BRANCH = 'cms/posts/first-post';

test.beforeEach(async ({ github }) => {
  github.commit({ [POST_PATH]: post('First Post', 'Hello, world!') });
  // A colleague’s draft, saved twice
  github.createBranch(BRANCH, github.head.oid);
  github.commit(
    { [POST_PATH]: post('First Post', 'Hello from Alex!') },
    { branch: BRANCH, author: github.colleague, message: 'Change the greeting' },
  );
  github.openPullRequest({
    title: 'Update Post “first-post”',
    head: BRANCH,
    draft: true,
    labels: ['sveltia-cms/draft'],
    author: github.colleague,
  });
  github.commit(
    { [POST_PATH]: post('Our First Post', 'Hello from Alex!') },
    { branch: BRANCH, author: github.colleague, message: 'Retitle the post' },
  );
});

test('shows what each save of a draft changed', async ({ cms, page }) => {
  await cms.open();
  await openEntry(page, 'Our First Post');
  await page
    .getByRole('radiogroup', { name: 'Sidebar Panels' })
    .getByRole('radio', { name: 'History' })
    .click();

  const commits = page.getByRole('group', { name: 'History', exact: true }).getByRole('listitem');

  await expect(commits).toHaveCount(3);
  await expect(commits.nth(0)).toContainText('Unpublished');
  await expect(commits.nth(1)).toContainText('Unpublished');
  await expect(commits.nth(2)).not.toContainText('Unpublished');
  await commits.first().getByRole('button').click();

  const dialog = page.getByRole('dialog', { name: /Revisions of/ });

  // Only the last save: the title, not the body changed by the save before it
  await expect(dialog).toContainText('Our First Post');
  await expect(dialog).not.toContainText('Hello, world!');
});

test('compares the latest save with the published version', async ({ cms, page }) => {
  await cms.open();
  await openEntry(page, 'Our First Post');
  await page.getByRole('button', { name: 'Compare with Published' }).click();

  const dialog = page.getByRole('dialog', { name: /Revisions of/ });

  await expect(dialog).toContainText('Our First Post');
  await expect(dialog).toContainText('Hello, world!');
});

test('compares a draft that renames the entry', async ({ cms, github, page }) => {
  // The published version is still at the old path
  github.commit(
    {
      [POST_PATH]: null,
      'content/posts/renamed-post.md': post('Our First Post', 'Hello from Alex!'),
    },
    { branch: BRANCH, author: github.colleague, message: 'Rename the post' },
  );

  await cms.open();
  await openEntry(page, 'Our First Post');
  await page.getByRole('button', { name: 'Compare with Published' }).click();

  const dialog = page.getByRole('dialog', { name: /Revisions of/ });

  await expect(dialog).toContainText('Hello, world!');
  await expect(dialog).toContainText('Our First Post');
});
