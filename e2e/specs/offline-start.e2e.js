import { expect, GITHUB_CONFIG, GITLAB_CONFIG, test } from '../fixtures/test.js';
import { getEditor } from '../fixtures/ui.js';

/**
 * @import { Page } from '@playwright/test';
 * @import { CMS } from '../fixtures/test.js';
 */

const POST_PATH = 'content/posts/first-post.md';

test.use({ config: { ...GITHUB_CONFIG, service_worker: 'sw.js' } });

test.beforeEach(async ({ github }) => {
  github.commit({ [POST_PATH]: '---\ntitle: First Post\n---\n\nHello, world!\n' });
});

/**
 * Open the CMS online, wait until everything needed offline has been kept, then go offline.
 * @param {CMS} cms CMS fixture.
 * @param {Page} page Page.
 * @param {object} [options] Options.
 * @param {string} [options.name] Backend name.
 * @param {string[]} [options.files] Paths of other files to wait for.
 * @returns {Promise<(offline: boolean) => Promise<void>>} Function to lose or restore the
 * connection.
 */
const visitThenGoOffline = async (cms, page, { name = 'github', files = [] } = {}) => {
  let failing = false;

  // The requests are mocked even while the browser is offline
  await page.context().route(
    ({ hostname }) => hostname !== '127.0.0.1',
    (route) => (failing ? route.abort('internetdisconnected') : route.fallback()),
  );

  /**
   * Lose or restore the connection.
   * @param {boolean} offline Whether to go offline.
   */
  const setOffline = async (offline) => {
    failing = offline;
    await page.context().setOffline(offline);
  };

  await cms.open();
  await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();

  await expect
    .poll(() =>
      page.evaluate(async () => {
        const keys = await (await caches.open('sveltia-cms-offline')).keys();

        return keys.map(({ url }) => new URL(url).pathname);
      }),
    )
    .toEqual(
      expect.arrayContaining(['/admin/', '/admin/config.yml', '/dist/sveltia-cms.js', ...files]),
    );

  // The commit is recorded in the file cache once the commit metadata has arrived
  await expect
    .poll(() =>
      page.evaluate(
        (databaseName) =>
          new Promise((resolve) => {
            const request = indexedDB.open(databaseName);

            // eslint-disable-next-line jsdoc/require-jsdoc
            request.onsuccess = () => {
              const { result: db } = request;

              if (!db.objectStoreNames.contains('meta')) {
                db.close();
                resolve(undefined);

                return;
              }

              const get = db.transaction('meta').objectStore('meta').get('last_commit_hash');

              // eslint-disable-next-line jsdoc/require-jsdoc
              get.onsuccess = () => {
                db.close();
                resolve(!!get.result);
              };
            };
          }),
        `${name}:sveltia/e2e-site`,
      ),
    )
    .toBe(true);

  await setOffline(true);

  return setOffline;
};

test('starts offline, and saves an edit made offline once back online', async ({
  cms,
  github,
  page,
}) => {
  const setOffline = await visitThenGoOffline(cms, page);
  const editor = getEditor(page);

  await page.reload();
  await expect(page.getByText('The content is from your last visit')).toBeVisible();
  await page.getByRole('row', { name: /First Post/ }).click();
  await editor.getByRole('textbox', { name: 'Body' }).fill('Written on a plane');
  await editor.getByRole('button', { name: 'Save' }).click();

  const dialog = page.getByRole('alertdialog', { name: 'Error' });

  await expect(dialog).toContainText('You’re offline. Your changes are still in the editor');
  await dialog.getByRole('button', { name: 'OK' }).click();
  expect(github.received).toHaveLength(0);

  await setOffline(false);
  await expect(page.getByText('The content is from your last visit')).toHaveCount(0);
  await expect(editor.getByRole('textbox', { name: 'Body' })).toHaveValue('Written on a plane');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => github.readFile(POST_PATH)).toContain('Written on a plane');
});

test('opens the settings offline though they were never opened online', async ({ cms, page }) => {
  // Both are kept in chunks of their own
  await visitThenGoOffline(cms, page, {
    files: [
      '/dist/chunks/settings.js',
      '/dist/chunks/image-tools.js',
      '/dist/chunks/rich-text-check.js',
    ],
  });
  await page.reload();
  await expect(page.getByText('The content is from your last visit')).toBeVisible();
  await page.getByRole('button', { name: 'Show Account Menu' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
});

test('asks before saving over a change made while offline', async ({ cms, github, page }) => {
  const setOffline = await visitThenGoOffline(cms, page);
  const editor = getEditor(page);

  await page.reload();
  await page.getByRole('row', { name: /First Post/ }).click();
  await editor.getByRole('textbox', { name: 'Body' }).fill('Written on a plane');
  github.commit({ [POST_PATH]: '---\ntitle: First Post\n---\n\nHello from Alex!\n' });

  await setOffline(false);
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(
    page.getByRole('alertdialog', { name: 'Entry Changed by Someone Else' }),
  ).toBeVisible();
  expect(github.readFile(POST_PATH)).toContain('Hello from Alex!');
});

test('asks to sign in again when the token has been revoked', async ({ cms, page }) => {
  const setOffline = await visitThenGoOffline(cms, page);

  await page.reload();
  await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();

  await page
    .context()
    .route('https://api.github.com/**', (route) =>
      route.fulfill({ status: 401, json: { message: 'Bad credentials' } }),
    );
  await setOffline(false);
  await expect(page.getByRole('button', { name: /Sign In with/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /First Post/ })).toHaveCount(0);
});

test('can’t be started offline once the user has signed out', async ({ cms, page }) => {
  const setOffline = await visitThenGoOffline(cms, page);

  await setOffline(false);
  await page.getByRole('button', { name: 'Show Account Menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign Out' }).click();
  await expect(page.getByRole('button', { name: /Sign In with/ })).toBeVisible();
  // The fixture stores the user again on every load
  await page.addInitScript(() => localStorage.removeItem('sveltia-cms.user'));
  await setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: /Sign In with/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /First Post/ })).toHaveCount(0);
});

test.describe('on GitLab', () => {
  test.use({ config: { ...GITLAB_CONFIG, service_worker: 'sw.js' } });

  test('starts offline after a single visit', async ({ cms, gitlab, page }) => {
    gitlab.commit({ [POST_PATH]: '---\ntitle: First Post\n---\n\nHello, world!\n' });

    // The backend is kept in a chunk of its own
    await visitThenGoOffline(cms, page, { name: 'gitlab', files: ['/dist/chunks/gitlab.js'] });
    await page.reload();
    await expect(page.getByText('The content is from your last visit')).toBeVisible();
    await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
  });
});
