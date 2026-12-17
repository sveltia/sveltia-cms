import { expect, GITHUB_CONFIG, test } from '../fixtures/test.js';
import { getEditor } from '../fixtures/ui.js';

/**
 * @import { Page } from '@playwright/test';
 */

const POST_PATH = 'content/posts/first-post.md';

test.use({ config: GITHUB_CONFIG });

test.beforeEach(async ({ github }) => {
  github.commit({ [POST_PATH]: '---\ntitle: First Post\n---\n\nHello, world!\n' });
});

/**
 * Make the requests to any service fail, as they’re mocked even while the browser is offline. The
 * page itself is still served, as it would be from the browser’s cache.
 * @param {Page} page Page.
 * @returns {Promise<{ setOffline: (offline: boolean) => Promise<void>,
 * setReachable: (reachable: boolean) => void }>} Functions to lose or restore the connection, and
 * to make only the services unreachable.
 */
const controlConnection = async (page) => {
  let failing = false;

  await page.route(
    ({ hostname }) => hostname !== '127.0.0.1',
    (route) => (failing ? route.abort('internetdisconnected') : route.fallback()),
  );

  return {
    /**
     * Lose or restore the connection.
     * @param {boolean} offline Whether to go offline.
     */
    setOffline: async (offline) => {
      failing = offline;
      await page.context().setOffline(offline);
    },
    /**
     * Make the services unreachable, or reachable again, while the browser stays online.
     * @param {boolean} reachable Whether the services can be reached.
     */
    setReachable: (reachable) => {
      failing = !reachable;
    },
  };
};

test('keeps an edit while offline, and saves it once back online', async ({
  cms,
  github,
  page,
}) => {
  await cms.open();

  const { setOffline } = await controlConnection(page);
  const editor = getEditor(page);
  const notice = page.getByText('You’re offline. You can keep editing');

  await page.getByRole('row', { name: /First Post/ }).click();
  await expect(editor.getByRole('textbox', { name: 'Body' })).toHaveValue('Hello, world!');
  await expect(notice).toHaveCount(0);

  await setOffline(true);
  await expect(editor.getByText('You’re offline. You can keep editing')).toBeVisible();
  await editor.getByRole('textbox', { name: 'Body' }).fill('Written on a train');
  await editor.getByRole('button', { name: 'Save' }).click();

  const dialog = page.getByRole('alertdialog', { name: 'Error' });

  await expect(dialog).toContainText('You’re offline. Your changes are still in the editor');
  await dialog.getByRole('button', { name: 'OK' }).click();

  await setOffline(false);
  await expect(notice).toHaveCount(0);
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => github.readFile(POST_PATH)).toContain('Written on a train');
});

test('picks up a colleague’s commit once back online', async ({ cms, github, page }) => {
  await cms.open();

  const { setOffline } = await controlConnection(page);

  await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
  await setOffline(true);
  github.commit({ 'content/posts/second-post.md': '---\ntitle: Second Post\n---\n' });
  await setOffline(false);
  // Well before the next scheduled check, which is a minute away
  await expect(page.getByRole('row', { name: /Second Post/ })).toBeVisible();
});

test('offers to try again rather than to sign in when GitHub can’t be reached', async ({
  cms,
  page,
}) => {
  await cms.open();
  await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();

  const { setReachable } = await controlConnection(page);
  const retryButton = page.getByRole('button', { name: 'Try Again' });

  setReachable(false);
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Couldn’t connect to the server.');
  await expect(page.getByRole('button', { name: /Sign In/ })).toHaveCount(0);

  // Still unreachable
  await retryButton.click();
  await expect(retryButton).toBeVisible();

  setReachable(true);
  await retryButton.click();
  await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
});

test('starts by itself once back online', async ({ cms, page }) => {
  await cms.open();
  await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();

  const { setOffline, setReachable } = await controlConnection(page);

  setReachable(false);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Try Again' })).toBeVisible();
  await setOffline(true);
  await setOffline(false);
  await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
});
