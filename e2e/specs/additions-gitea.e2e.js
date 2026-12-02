import { ADDITIONS_URL, MockAdditions } from '../fixtures/additions.js';
import { expect, GITEA_CONFIG, test } from '../fixtures/test.js';
import { getEditor, openFirstPost } from '../fixtures/ui.js';

/**
 * @import { Page } from '@playwright/test';
 */

const FIRST_POST = '---\ntitle: First Post\n---\n\nHello, world!\n';

// Users sign in to Sveltia CMS Additions, which hands out a token of the site’s bot account, so no
// Gitea session is stored beforehand
const ADDITIONS_CONFIG = {
  ...GITEA_CONFIG,
  backend: { ...GITEA_CONFIG.backend, auth_type: 'additions', base_url: ADDITIONS_URL },
};

test.use({ signedIn: false, config: ADDITIONS_CONFIG });

/** @type {MockAdditions} */
let additions;

test.beforeEach(async ({ gitea, page }) => {
  gitea.commit({ 'content/posts/first-post.md': FIRST_POST });
  additions = new MockAdditions(gitea, { provider: 'gitea' });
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

test('signs in with a username and password instead of Gitea', async ({ cms, page }) => {
  await additions.addUser({ username: 'editor', password: 'correct horse battery staple' });
  await cms.open();

  // The Gitea sign-in options are replaced
  await expect(page.getByRole('button', { name: /^Sign In with/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sign In Using Access Token' })).toHaveCount(0);

  await signIn(page, 'editor', 'correct horse battery staple');
  await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
  await expect(getEditor(page)).toHaveCount(0);
});

test('commits as the person who made the change, not the bot account', async ({
  cms,
  gitea,
  page,
}) => {
  await additions.addUser({ username: 'editor', password: 'editor password' });
  await cms.open();
  await signIn(page, 'editor', 'editor password');

  const editor = await openFirstPost(page);

  await editor.getByRole('textbox', { name: 'Body' }).fill('Hello from Editor!');
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(() => gitea.readFile('content/posts/first-post.md'))
    .toBe('---\ntitle: First Post\n---\n\nHello from Editor!\n');
  expect(gitea.received.at(-1)).toMatchObject({
    author: { name: 'Editor', email: 'editor@users.noreply.additions.example' },
    committer: { name: 'Editor', email: 'editor@users.noreply.additions.example' },
  });
});

test('refuses a session the service hands out for another Git host', async ({ cms, page }) => {
  additions.provider = 'github';
  await additions.addUser({ username: 'editor', password: 'editor password' });
  await cms.open();
  await signIn(page, 'editor', 'editor password');

  await expect(page.getByText(/connected to a different Git host/)).toBeVisible();
});

test('creates the first admin and connects the service to Gitea', async ({ cms, page }) => {
  await cms.open();
  await page.getByRole('button', { name: 'Use Admin Secret' }).click();

  const wizard = page.getByRole('region', { name: 'Set Up Sveltia CMS Additions' });

  await wizard.getByLabel('Admin secret').fill(additions.adminSecret);
  await wizard.getByRole('button', { name: 'Continue' }).click();
  await wizard.getByRole('textbox', { name: 'Username' }).fill('kohei');
  await wizard.getByLabel('New password', { exact: true }).fill('admin password 2026');
  await wizard.getByRole('button', { name: 'Create Admin' }).click();
  await expect(wizard.getByRole('status')).toContainText('The admin account is ready.');

  // The instance and the repository are filled in from the configuration
  await expect(wizard.getByRole('textbox', { name: 'Instance URL' })).toHaveValue(
    'https://gitea.com',
  );
  await expect(wizard.getByRole('textbox', { name: 'Repository' })).toHaveValue('sveltia/e2e-site');

  const editorBot = wizard.getByRole('group', { name: 'Editor Bot' });
  const viewerBot = wizard.getByRole('group', { name: 'Viewer Bot' });

  await editorBot.getByRole('textbox', { name: 'Username' }).fill('cms-editor');
  await editorBot.getByLabel('Password', { exact: true }).fill('editor pass');
  await viewerBot.getByRole('textbox', { name: 'Username' }).fill('cms-viewer');
  await viewerBot.getByLabel('Password', { exact: true }).fill('viewer pass');
  await wizard.getByRole('button', { name: /^Connect to .Gitea.$/ }).click();

  await expect(wizard.getByText(/Connected to the .+sveltia\/e2e-site.+ repository/)).toBeVisible();
  expect(additions.connection).toMatchObject({
    url: 'https://gitea.com',
    repo: 'sveltia/e2e-site',
    editor: { login: 'cms-editor', password: 'editor pass' },
    viewer: { login: 'cms-viewer', password: 'viewer pass' },
    replace: true,
  });
  // No OAuth application was entered
  expect(additions.connection?.oauth).toBeUndefined();

  await wizard.getByRole('button', { name: 'Back to Sign In' }).click();
  await signIn(page, 'kohei', 'admin password 2026');
  await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
});

test('lets an admin check and replace the connection', async ({ cms, page }) => {
  additions.connection = {
    url: 'https://gitea.com',
    repo: 'sveltia/e2e-site',
    editor: { login: 'cms-editor' },
    viewer: { login: 'cms-viewer' },
    oauth: { client_id: 'client', client_secret: 'secret' },
  };
  await additions.addUser({ username: 'kohei', password: 'admin password', role: 'admin' });
  await cms.open();
  await signIn(page, 'kohei', 'admin password');
  await page.getByRole('radio', { name: 'Administration' }).click();

  const navigation = page.getByRole('navigation', { name: 'Administration' });

  // GitHub’s section is left out
  await expect(navigation.getByRole('option', { name: 'GitHub' })).toHaveCount(0);
  await navigation.getByRole('option', { name: 'Git Host' }).click();

  const panel = page.getByRole('main', { name: 'Git Host' });

  await expect(panel.getByText('The connection works.')).toBeVisible();

  const editorBot = panel.getByRole('group', { name: 'Editor Bot' });
  const viewerBot = panel.getByRole('group', { name: 'Viewer Bot' });

  // The usernames are filled in, the passwords have to be entered again
  await expect(editorBot.getByRole('textbox', { name: 'Username' })).toHaveValue('cms-editor');
  await editorBot.getByLabel('Password', { exact: true }).fill('new editor pass');
  await viewerBot.getByLabel('Password', { exact: true }).fill('viewer pass');
  await panel.getByRole('button', { name: 'Replace Connection' }).click();

  await expect(panel.getByRole('status')).toHaveText('The connection has been replaced.');
  expect(additions.connection?.editor).toEqual({
    login: 'cms-editor',
    password: 'new editor pass',
  });
  // Left out, the OAuth application is kept
  expect(additions.connection?.oauth).toEqual({
    client_id: 'client',
    client_secret: 'secret',
  });
});
