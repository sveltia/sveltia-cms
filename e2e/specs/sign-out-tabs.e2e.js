import { mockOAuthProvider } from '../fixtures/oauth.js';
import { expect, GITLAB_CONFIG, test } from '../fixtures/test.js';
import { getEditor } from '../fixtures/ui.js';

/**
 * @import { Page } from '@playwright/test';
 */

const POST_PATH = 'content/posts/first-post.md';

test.use({
  signedIn: false,
  config: {
    ...GITLAB_CONFIG,
    backend: { ...GITLAB_CONFIG.backend, auth_type: 'pkce', app_id: 'e2e-client' },
  },
});

/**
 * Get the row of the post in the entry list.
 * @param {Page} page Page.
 * @returns {import('@playwright/test').Locator} Row.
 */
const getRow = (page) => page.getByRole('row', { name: /First Post/ });
/**
 * Get the button that signs in.
 * @param {Page} page Page.
 * @returns {import('@playwright/test').Locator} Button.
 */
const getSignInButton = (page) => page.getByRole('button', { name: /^Sign In with .*GitLab/ });

/**
 * Read an item of the local storage.
 * @param {Page} page Page.
 * @param {string} [key] Key.
 * @returns {Promise<string | null>} Value.
 */
const readStorage = (page, key = 'sveltia-cms.user') =>
  page.evaluate((k) => localStorage.getItem(k), key);

/**
 * Sign out with the account menu.
 * @param {Page} page Page.
 */
const signOut = async (page) => {
  await page.bringToFront();
  await page.getByRole('button', { name: 'Show Account Menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign Out' }).click();
  await expect(getSignInButton(page)).toBeVisible();
};

/**
 * Sign in to two tabs, with an API key in the preferences.
 * @param {object} args Test fixtures.
 * @param {import('../fixtures/test.js').CMS} args.cms CMS on the first tab.
 * @param {import('../fixtures/gitlab.js').MockGitLab} args.gitlab Mocked GitLab.
 * @param {Page} args.page First tab.
 * @param {string} args.adminPath Path of the admin page.
 * @returns {Promise<Page>} Second tab.
 */
const openTwoTabs = async ({ cms, gitlab, page, adminPath }) => {
  gitlab.commit({ [POST_PATH]: '---\ntitle: First Post\n---\n\nHello!\n' });
  await mockOAuthProvider(page, {
    authorizeURL: 'https://gitlab.com/oauth/authorize',
    tokenURL: 'https://gitlab.com/oauth/token',
    mock: gitlab,
  });
  await cms.open();
  await page.evaluate(() => {
    localStorage.setItem('sveltia-cms.prefs', JSON.stringify({ apiKeys: { google: 'KEY' } }));
  });
  await page.reload();
  await getSignInButton(page).click();
  await expect(getRow(page)).toBeVisible();

  const otherPage = await page.context().newPage();

  await otherPage.goto(adminPath);
  await expect(getRow(otherPage)).toBeVisible();

  return otherPage;
};

/**
 * Sign in again in a tab that has been signed out, and check that changing a preference there
 * brings no API key back.
 * @param {Page} page Page.
 */
const expectNoAPIKey = async (page) => {
  await page.bringToFront();
  await getSignInButton(page).click();
  await expect(getRow(page)).toBeVisible();
  await page.getByRole('button', { name: 'Show Account Menu' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await page.getByRole('radio', { name: 'Dark' }).click();
  await expect
    .poll(async () => JSON.parse((await readStorage(page, 'sveltia-cms.prefs')) ?? '{}'))
    .toMatchObject({ theme: 'dark', apiKeys: {} });
};

test('signs the other tabs out, leaving no session or API key', async ({
  cms,
  gitlab,
  page,
  adminPath,
}) => {
  const otherPage = await openTwoTabs({ cms, gitlab, page, adminPath });

  await signOut(page);
  await expect(getSignInButton(otherPage)).toBeVisible();
  expect(await readStorage(page)).toBe('{"signedOut":true}');

  await expectNoAPIKey(otherPage);
});

test('signs the other tabs out when all the data is erased', async ({
  cms,
  gitlab,
  page,
  adminPath,
}) => {
  const otherPage = await openTwoTabs({ cms, gitlab, page, adminPath });

  await page.bringToFront();
  await page.getByRole('button', { name: 'Show Account Menu' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();

  const dialog = page.getByRole('dialog', { name: 'Settings' });

  await dialog.getByRole('tab', { name: 'Data Management' }).click();
  await dialog.getByRole('button', { name: 'Erase All Data' }).click();
  await page
    .getByRole('alertdialog', { name: 'Erase All Data' })
    .getByRole('button', { name: 'Erase' })
    .click();

  await expect(getSignInButton(page)).toBeVisible();
  await expect(getSignInButton(otherPage)).toBeVisible();
  expect(await readStorage(page)).toBe('{"signedOut":true}');
  await expectNoAPIKey(otherPage);
});

test('closes an entry being edited in the other tab, keeping the draft', async ({
  cms,
  gitlab,
  page,
  adminPath,
}) => {
  const otherPage = await openTwoTabs({ cms, gitlab, page, adminPath });
  const editor = getEditor(otherPage);
  const title = editor.getByRole('textbox', { name: 'Title' });

  await otherPage.bringToFront();
  await getRow(otherPage).click();
  await title.click();
  await title.fill('Unsaved Title');

  // The draft is backed up by the time the session ends, if not before
  await signOut(page);
  await expect(getSignInButton(otherPage)).toBeVisible();
  await expect(editor).toBeHidden();

  await otherPage.bringToFront();
  await getSignInButton(otherPage).click();
  await expect(getRow(otherPage)).toBeVisible();
  await expect(editor).toBeHidden();

  await getRow(otherPage).click();

  const dialog = otherPage.getByRole('alertdialog', { name: 'Restore Draft' });

  await dialog.getByRole('button', { name: 'Restore' }).click();
  await expect(title).toHaveValue('Unsaved Title');
});

test('keeps the other tabs signed in when the cached user is cleared for another reason', async ({
  cms,
  gitlab,
  page,
  adminPath,
}) => {
  const otherPage = await openTwoTabs({ cms, gitlab, page, adminPath });

  await page.evaluate(() => localStorage.setItem('sveltia-cms.user', '{}'));
  await otherPage.bringToFront();
  await getRow(otherPage).click();
  await expect(getEditor(otherPage)).toBeVisible();
});
