import { post } from '../fixtures/configs/workflow.js';
import { expect, GITHUB_CONFIG, test } from '../fixtures/test.js';
import { getEditor, getEntryRows } from '../fixtures/ui.js';

/**
 * Configuration that lets users work on the `staging` branch and the ones named like a release.
 */
const BRANCHES_CONFIG = {
  ...GITHUB_CONFIG,
  backend: { ...GITHUB_CONFIG.backend, other_branches: ['staging', 'release/*'] },
};

/**
 * Commit a post to the `main` branch, and another one to a new `staging` branch.
 * @param {import('../fixtures/github.js').MockGitHub} github GitHub mock.
 */
const seedBranches = (github) => {
  github.commit({ 'content/posts/first-post.md': post('First Post', 'On main.') });
  github.createBranch('staging', github.head.oid);
  github.commit(
    { 'content/posts/staging-post.md': post('Staging Post', 'Only on staging.') },
    { branch: 'staging', author: github.user, message: 'Add a post on staging' },
  );
};

test.describe('branch selection', () => {
  test.use({ config: BRANCHES_CONFIG });

  test.beforeEach(async ({ github }) => {
    seedBranches(github);
  });

  test('works on the configured branch by default', async ({ cms, page }) => {
    await cms.open();
    await expect(getEntryRows(page)).toHaveText([/First Post/]);
  });

  test('works on the branch the URL asks for', async ({ cms, page }) => {
    await page.goto(`${cms.adminPath}?branch=staging`);
    await expect(getEntryRows(page)).toHaveText([/First Post/, /Staging Post/]);
  });

  test('commits to the branch the URL asks for', async ({ cms, github, page }) => {
    await page.goto(`${cms.adminPath}?branch=staging`);
    await page.getByRole('row', { name: /Staging Post/ }).click();

    const editor = getEditor(page);

    await editor.getByRole('textbox', { name: 'Body' }).fill('Edited on staging.');
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(() => github.readFile('content/posts/staging-post.md', 'staging'))
      .toBe(post('Staging Post', 'Edited on staging.'));
    expect(github.readFile('content/posts/staging-post.md')).toBeUndefined();
    expect(github.readFile('content/posts/first-post.md')).toBe(post('First Post', 'On main.'));
  });

  test('ignores a branch the configuration doesn’t allow', async ({ cms, page }) => {
    await page.goto(`${cms.adminPath}?branch=secret`);
    await expect(getEntryRows(page)).toHaveText([/First Post/]);
  });
});

test.describe('without the `branch` option', () => {
  const { branch: _branch, ...backend } = BRANCHES_CONFIG.backend;

  test.use({ config: { ...BRANCHES_CONFIG, backend: { ...backend, other_branches: true } } });

  test('drops the default branch from the URL', async ({ cms, github, page }) => {
    seedBranches(github);
    await page.goto(`${cms.adminPath}?branch=staging`);
    await expect(getEntryRows(page)).toHaveText([/First Post/, /Staging Post/]);

    await page.goto(`${cms.adminPath}?branch=main`);
    await expect(getEntryRows(page)).toHaveText([/First Post/]);
    expect(new URL(page.url()).search).toBe('');
  });
});

test.describe('without the `other_branches` option', () => {
  test.use({ config: GITHUB_CONFIG });

  test('ignores the branch in the URL', async ({ cms, github, page }) => {
    seedBranches(github);
    await page.goto(`${cms.adminPath}?branch=staging`);
    await expect(getEntryRows(page)).toHaveText([/First Post/]);
  });
});
