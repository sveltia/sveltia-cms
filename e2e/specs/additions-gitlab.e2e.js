import { ADDITIONS_URL, MockAdditions } from '../fixtures/additions.js';
import { expect, GITLAB_CONFIG, test } from '../fixtures/test.js';
import { getEditor, openFirstPost } from '../fixtures/ui.js';

/**
 * @import { Page } from '@playwright/test';
 */

const FIRST_POST = '---\ntitle: First Post\n---\n\nHello, world!\n';

// Users sign in to Sveltia CMS Additions, which hands out a token of the project, so no GitLab
// session is stored beforehand
const ADDITIONS_CONFIG = {
  ...GITLAB_CONFIG,
  backend: { ...GITLAB_CONFIG.backend, auth_type: 'additions', base_url: ADDITIONS_URL },
};

test.use({ signedIn: false, config: ADDITIONS_CONFIG });

/** @type {MockAdditions} */
let additions;

test.beforeEach(async ({ gitlab, page }) => {
  gitlab.commit({ 'content/posts/first-post.md': FIRST_POST });
  additions = new MockAdditions(gitlab, { provider: 'gitlab' });
  await additions.install(page);
});

/**
 * Sign in with the username and password form.
 * @param {Page} page Page.
 * @param {string} username Username.
 * @param {string} password Password.
 */
const signIn = async (page, username, password) => {
  await page.getByRole('textbox', { name: 'Username' }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
};

test('signs in with a username and password instead of GitLab', async ({ cms, page }) => {
  await additions.addUser({ username: 'editor', password: 'correct horse battery staple' });
  await cms.open();

  // The GitLab sign-in options are replaced
  await expect(page.getByRole('button', { name: /^Sign In with/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sign In Using Access Token' })).toHaveCount(0);

  await signIn(page, 'editor', 'correct horse battery staple');
  await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
  await expect(getEditor(page)).toHaveCount(0);
});

test('commits as the person who made the change, not the project token', async ({
  cms,
  gitlab,
  page,
}) => {
  await additions.addUser({ username: 'editor', password: 'editor password' });
  await cms.open();
  await signIn(page, 'editor', 'editor password');

  const editor = await openFirstPost(page);

  await editor.getByRole('textbox', { name: 'Body' }).fill('Hello from Editor!');
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(() => gitlab.readFile('content/posts/first-post.md'))
    .toBe('---\ntitle: First Post\n---\n\nHello from Editor!\n');
  expect(gitlab.received.at(-1)).toMatchObject({
    author_name: 'Editor',
    author_email: 'editor@users.noreply.additions.example',
  });
});

test('creates the first admin and connects the service to GitLab', async ({ cms, page }) => {
  await cms.open();
  await page.getByRole('button', { name: 'Use Admin Secret' }).click();

  const wizard = page.getByRole('region', { name: 'Set Up Sveltia CMS Additions' });

  await wizard.getByLabel('Admin secret').fill(additions.adminSecret);
  await wizard.getByRole('button', { name: 'Continue' }).click();
  await wizard.getByRole('textbox', { name: 'Username' }).fill('kohei');
  await wizard.getByLabel('New password', { exact: true }).fill('admin password 2026');
  await wizard.getByRole('button', { name: 'Create Admin' }).click();
  await expect(wizard.getByRole('status')).toContainText('The admin account is ready.');

  // The instance and the project are filled in from the configuration
  await expect(wizard.getByRole('textbox', { name: 'Instance URL' })).toHaveValue(
    'https://gitlab.com',
  );
  await expect(wizard.getByRole('textbox', { name: 'Project' })).toHaveValue('sveltia/e2e-site');
  await wizard.getByLabel('Editor Token', { exact: true }).fill('glpat-editor');
  await wizard.getByLabel('Viewer Token', { exact: true }).fill('glpat-viewer');
  await wizard.getByRole('button', { name: /^Connect to .GitLab.$/ }).click();

  await expect(wizard.getByText(/Connected to the .+sveltia\/e2e-site.+ project/)).toBeVisible();
  expect(additions.connection).toMatchObject({
    url: 'https://gitlab.com',
    project: 'sveltia/e2e-site',
    editor_token: 'glpat-editor',
    viewer_token: 'glpat-viewer',
    replace: true,
  });

  await wizard.getByRole('button', { name: 'Back to Sign In' }).click();
  await signIn(page, 'kohei', 'admin password 2026');
  await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
});

test('shows the tokens and warns when the editor token can’t push', async ({ cms, page }) => {
  additions.connection = { url: 'https://gitlab.com', project: 'sveltia/e2e-site' };
  await additions.addUser({ username: 'kohei', password: 'admin password', role: 'admin' });
  await cms.open();
  await signIn(page, 'kohei', 'admin password');
  await page.getByRole('radio', { name: 'Administration' }).click();
  await page
    .getByRole('navigation', { name: 'Administration' })
    .getByRole('option', { name: 'Git Host' })
    .click();

  const panel = page.getByRole('main', { name: 'Git Host' });

  await expect(panel.getByText('The connection works.')).toBeVisible();
  await expect(panel.getByText(/project_1_bot_editor.+, expires/)).toBeVisible();
  await expect(panel.getByText(/can’t push to the .+main.+ branch/)).toBeVisible();

  // Replacing the tokens
  await panel.getByLabel('Editor Token', { exact: true }).fill('glpat-new-editor');
  await panel.getByLabel('Viewer Token', { exact: true }).fill('glpat-new-viewer');
  additions.gitlabBranchWritable = true;
  await panel.getByRole('button', { name: 'Replace Connection' }).click();
  await expect(panel.getByRole('status')).toHaveText('The connection has been replaced.');
  expect(additions.connection).toMatchObject({ editor_token: 'glpat-new-editor' });
  await expect(panel.getByText(/can’t push/)).toHaveCount(0);
});
