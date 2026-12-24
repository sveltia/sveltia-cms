import { openEntryPullRequest, post, WORKFLOW_CONFIG } from '../fixtures/configs/workflow.js';
import { expect, GITHUB_CONFIG, GITLAB_CONFIG, test } from '../fixtures/test.js';
import {
  enableDevMode,
  getEditor,
  getOpenedURL,
  openEntry,
  openFirstPost,
  saveEntry,
} from '../fixtures/ui.js';

/**
 * @import { ConsoleMessage, Page } from '@playwright/test';
 */

const POST_PATH = 'content/posts/first-post.md';
const FIRST_POST = post('First Post', 'Hello, world!');
const SITE_URL = 'https://www.example.com';
const CONFIG = { ...GITHUB_CONFIG, site_url: SITE_URL };

test.use({ config: CONFIG });

test.beforeEach(async ({ page }) => {
  // Never reach the live site
  await page.context().route(`${SITE_URL}/**`, (route) => route.fulfill({ body: '' }));
});

/**
 * Get the site status button in the global toolbar.
 * @param {Page} page Page.
 * @param {string} name Label of the state.
 * @returns {import('@playwright/test').Locator} Button.
 */
const getPill = (page, name) => page.getByRole('button', { name, exact: true });

/**
 * Get the site status button in any state.
 * @param {Page} page Page.
 * @returns {import('@playwright/test').Locator} Button.
 */
const getAnyPill = (page) =>
  page.getByRole('button', { name: /^(Building…|Site Updated|Build Failed)$/ });

/**
 * Get the live region announcing the site status, which works while the editor covers the toolbar.
 * @param {Page} page Page.
 * @param {string} label Label of the state.
 * @returns {import('@playwright/test').Locator} Live region.
 */
const getAnnouncement = (page, label) =>
  page.getByRole('status').filter({ hasText: new RegExp(`^${label}$`) });

/**
 * Change the body of the first post and save it, which closes the editor.
 * @param {Page} page Page.
 */
const saveFirstPost = async (page) => {
  const editor = await openFirstPost(page);

  await editor.getByRole('textbox', { name: 'Body' }).fill('Hello again!');
  await saveEntry(editor);
};

/**
 * Wait until a deployment lookup made in dev mode has come back with the given state for a commit,
 * which the CMS says in the console.
 * @param {Page} page Page.
 * @param {string} sha Commit SHA.
 * @param {string} state Deployment state.
 * @returns {Promise<ConsoleMessage>} Console message.
 */
const waitForLookup = (page, sha, state) => {
  /**
   * Check whether a console message reports that lookup.
   * @param {ConsoleMessage} message Console message.
   * @returns {Promise<boolean>} Result.
   */
  const predicate = async (message) => {
    if (!message.text().startsWith('deployPreview: resolved')) {
      return false;
    }

    const results = /** @type {Record<string, any>} */ (await message.args()[1]?.jsonValue());

    return results?.[sha]?.state === state;
  };

  return page.waitForEvent('console', { predicate });
};

test.describe('on GitHub', () => {
  test.beforeEach(async ({ github }) => {
    github.commit({ [POST_PATH]: FIRST_POST });
  });

  test('follows the build of a saved change until the site is updated', async ({
    cms,
    github,
    page,
  }) => {
    await page.clock.install();
    await cms.open();
    await saveFirstPost(page);

    const sha = github.head.oid;

    github.reportBuild(sha, {
      deployments: [{ environment: 'Production', state: 'IN_PROGRESS' }],
    });
    await page.clock.fastForward('00:06');

    await expect(getPill(page, 'Building…')).toBeVisible();

    await getPill(page, 'Building…').click();
    await expect(page.getByRole('dialog', { name: 'Site Status' })).toContainText(
      'The site is being updated with the latest changes. This may take a few minutes.',
    );
    await page.keyboard.press('Escape');

    github.reportBuild(sha, { deployments: [{ environment: 'Production', state: 'SUCCESS' }] });
    await page.clock.fastForward('00:06');

    await expect(getPill(page, 'Site Updated')).toBeVisible();
    // It stays for a while, then goes away by itself
    await page.clock.fastForward('00:05');
    await expect(getPill(page, 'Site Updated')).toBeVisible();
    await page.clock.fastForward('00:06');
    await expect(getAnyPill(page)).toHaveCount(0);
  });

  test('doesn’t count down while the editor covers the toolbar', async ({ cms, github, page }) => {
    await page.clock.install();
    await cms.open();
    await saveFirstPost(page);

    const sha = github.head.oid;

    github.reportBuild(sha, {
      deployments: [{ environment: 'Production', state: 'IN_PROGRESS' }],
    });
    await page.clock.fastForward('00:06');
    await expect(getPill(page, 'Building…')).toBeVisible();

    const editor = await openEntry(page, 'First Post');

    github.reportBuild(sha, { deployments: [{ environment: 'Production', state: 'SUCCESS' }] });
    await page.clock.fastForward('00:06');
    await expect(getAnnouncement(page, 'Site Updated')).toBeAttached();
    // Longer than the countdown
    await page.clock.fastForward('00:30');
    await expect(getAnnouncement(page, 'Site Updated')).toBeAttached();

    await editor.getByRole('button', { name: 'Cancel Editing' }).click();
    await expect(editor).toBeHidden();

    await expect(getPill(page, 'Site Updated')).toBeVisible();
    await page.clock.fastForward('00:05');
    await expect(getPill(page, 'Site Updated')).toBeVisible();
    await page.clock.fastForward('00:06');
    await expect(getAnyPill(page)).toHaveCount(0);
  });

  test('reports a failed build until dismissed', async ({ cms, github, page }) => {
    await page.clock.install();
    await cms.open();
    await saveFirstPost(page);

    github.reportBuild(github.head.oid, {
      deployments: [{ environment: 'Production', state: 'FAILURE' }],
    });
    await page.clock.fastForward('00:06');
    await getPill(page, 'Build Failed').click();

    const popup = page.getByRole('dialog', { name: 'Site Status' });

    await expect(popup).toContainText(
      'The latest changes are saved, but they’re not live yet because the site couldn’t be updated. This isn’t necessarily caused by your changes. If the problem persists, contact your site administrator.',
    );
    await expect(popup.getByRole('button', { name: 'Check Again' })).toBeVisible();
    expect(await getOpenedURL(page, popup.getByRole('button', { name: 'View on Live Site' }))).toBe(
      `${SITE_URL}/`,
    );

    // The popup may have closed when the new tab was opened
    if (!(await popup.isVisible())) {
      await getPill(page, 'Build Failed').click();
    }

    await popup.getByRole('button', { name: 'Dismiss' }).click();
    await expect(getAnyPill(page)).toHaveCount(0);
  });

  /**
   * Save the first post, have the provider report a job not named like a deployment, and check that
   * the toolbar shows nothing once the lookup has come back.
   * @param {object} args Arguments.
   * @param {import('../fixtures/test.js').CMS} args.cms CMS.
   * @param {import('../fixtures/github.js').MockGitHub} args.github GitHub mock.
   * @param {Page} args.page Page.
   * @param {string} args.state Deployment state the report amounts to.
   * @param {Parameters<import('../fixtures/github.js').MockGitHub['reportBuild']>[1]} args.builds
   * Builds to report.
   */
  const checkIgnoredJob = async ({ cms, github, page, state, builds }) => {
    // The only signal that a lookup has come back without the toolbar showing anything
    await enableDevMode(page);
    await page.clock.install();
    await cms.open();
    await saveFirstPost(page);

    const sha = github.head.oid;

    github.reportBuild(sha, builds);

    const lookup = waitForLookup(page, sha, state);

    await page.clock.fastForward('00:06');
    await lookup;

    await expect(getAnyPill(page)).toHaveCount(0);
  };

  test('ignores a finished check run not named like a deployment', async ({
    cms,
    github,
    page,
  }) => {
    await checkIgnoredJob({
      cms,
      github,
      page,
      state: 'ready',
      builds: { checkRuns: [{ name: 'lint', status: 'COMPLETED', conclusion: 'SUCCESS' }] },
    });
  });

  test('ignores a failed commit status not named like a deployment', async ({
    cms,
    github,
    page,
  }) => {
    await checkIgnoredJob({
      cms,
      github,
      page,
      state: 'error',
      builds: { statuses: [{ context: 'lint', state: 'FAILURE' }] },
    });
  });

  test('follows a build still running after a reload', async ({ cms, github, page }) => {
    await page.clock.install();
    await cms.open();
    await saveFirstPost(page);

    const sha = github.head.oid;

    github.reportBuild(sha, {
      deployments: [{ environment: 'Production', state: 'IN_PROGRESS' }],
    });
    await page.reload();

    await expect(getPill(page, 'Building…')).toBeVisible();

    github.reportBuild(sha, { deployments: [{ environment: 'Production', state: 'SUCCESS' }] });
    await page.clock.fastForward('00:06');

    await expect(getPill(page, 'Site Updated')).toBeVisible();
  });
});

/**
 * Get the Publish Changes button in the global toolbar.
 * @param {Page} page Page.
 * @returns {import('@playwright/test').Locator} Button.
 */
const getPublishButton = (page) => page.getByRole('button', { name: 'Publish Changes' });

test.describe('on GitHub with automatic deployments off', () => {
  test.use({ config: { ...CONFIG, backend: { ...CONFIG.backend, skip_ci: true } } });

  test('follows the deployment triggered with Publish Changes', async ({ cms, github, page }) => {
    github.commit({ [POST_PATH]: FIRST_POST });
    await page.clock.install();
    await cms.open();
    await saveFirstPost(page);

    const sha = github.head.oid;

    // Nothing is being built yet
    await expect(getPublishButton(page)).toBeEnabled();
    await page.clock.fastForward('00:06');
    await expect(getAnyPill(page)).toHaveCount(0);

    await getPublishButton(page).click();
    await expect.poll(() => github.dispatches).toEqual(['sveltia-cms-publish']);

    github.reportBuild(sha, {
      deployments: [{ environment: 'Production', state: 'IN_PROGRESS' }],
    });
    await page.clock.fastForward('00:06');

    await expect(getPill(page, 'Building…')).toBeVisible();

    github.reportBuild(sha, { deployments: [{ environment: 'Production', state: 'SUCCESS' }] });
    await page.clock.fastForward('00:06');

    await expect(getPill(page, 'Site Updated')).toBeVisible();
  });
});

test.describe('on GitHub with automatic deployments on', () => {
  test.use({ config: { ...CONFIG, backend: { ...CONFIG.backend, skip_ci: false } } });

  /**
   * Wait until the builds of a commit have been looked up.
   * @param {Page} page Page.
   * @param {string} url GraphQL API URL.
   * @returns {Promise<import('@playwright/test').Response>} Response.
   */
  const waitForBuildLookup = (page, url) =>
    page.waitForResponse(
      (response) =>
        response.url() === url && !!response.request().postData()?.includes('deployments'),
    );

  test('follows a failed build retried with Publish Changes', async ({ cms, github, page }) => {
    const failed = { environment: 'Production', state: 'FAILURE' };

    github.commit({ [POST_PATH]: FIRST_POST });
    await page.clock.install();
    await cms.open();

    const editor = await openFirstPost(page);

    await editor.getByRole('textbox', { name: 'Body' }).fill('Hello again!');
    await editor.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(editor).toBeHidden();

    const sha = github.head.oid;

    github.reportBuild(sha, { deployments: [failed] });
    await page.clock.fastForward('00:06');
    await expect(getPill(page, 'Build Failed')).toBeVisible();

    await getPublishButton(page).click();
    await expect.poll(() => github.dispatches).toEqual(['sveltia-cms-publish']);

    // The new run hasn’t been reported yet, so the old failure is all there is. The result of the
    // first lookup has been applied by the time the second one is made
    for (let i = 0; i < 2; i += 1) {
      const lookup = waitForBuildLookup(page, github.graphqlURL);

      // eslint-disable-next-line no-await-in-loop
      await page.clock.fastForward('00:06');
      // eslint-disable-next-line no-await-in-loop
      await lookup;
    }

    await expect(getPill(page, 'Build Failed')).toHaveCount(0);

    const retried = { id: 'retried', environment: 'Production' };

    github.reportBuild(sha, { deployments: [failed, { ...retried, state: 'IN_PROGRESS' }] });
    await page.clock.fastForward('00:06');

    await expect(getPill(page, 'Building…')).toBeVisible();

    github.reportBuild(sha, { deployments: [failed, { ...retried, state: 'SUCCESS' }] });
    await page.clock.fastForward('00:06');

    await expect(getPill(page, 'Site Updated')).toBeVisible();
  });
});

test.describe('on GitHub with Editorial Workflow', () => {
  test.use({ config: { ...WORKFLOW_CONFIG, site_url: SITE_URL } });

  test('follows the build of the merge commit of a published entry', async ({
    cms,
    github,
    page,
  }) => {
    const pullRequest = openEntryPullRequest(github, {
      slug: 'second-post',
      files: { 'content/posts/second-post.md': post('Second Post', 'Coming soon.') },
      status: 'pending_publish',
    });

    await page.clock.install();
    await cms.open();

    const editor = await openEntry(page, 'Second Post');

    await editor.getByRole('button', { name: 'Publish Entry' }).click();
    await page
      .getByRole('alertdialog', { name: 'Publish Entry' })
      .getByRole('button', { name: 'Publish', exact: true })
      .click();
    await expect.poll(() => pullRequest.state).toBe('merged');
    await expect(getEditor(page)).toBeHidden();

    const sha = github.head.oid;

    github.reportBuild(sha, {
      deployments: [{ environment: 'Production', state: 'IN_PROGRESS' }],
    });
    await page.clock.fastForward('00:06');

    await expect(getPill(page, 'Building…')).toBeVisible();

    github.reportBuild(sha, { deployments: [{ environment: 'Production', state: 'SUCCESS' }] });
    await page.clock.fastForward('00:06');

    await expect(getPill(page, 'Site Updated')).toBeVisible();
  });
});

test.describe('on GitLab', () => {
  test.use({ config: { ...GITLAB_CONFIG, site_url: SITE_URL } });

  test('follows the deployment of a saved change until the site is updated', async ({
    cms,
    gitlab,
    page,
  }) => {
    gitlab.commit({ [POST_PATH]: FIRST_POST }, { message: 'Add the first post' });
    await page.clock.install();
    await cms.open();
    await saveFirstPost(page);

    const sha = gitlab.head.oid;

    gitlab.reportBuild(sha, { deployments: [{ environment: 'production', status: 'running' }] });
    await page.clock.fastForward('00:06');

    await expect(getPill(page, 'Building…')).toBeVisible();

    gitlab.reportBuild(sha, { deployments: [{ environment: 'production', status: 'success' }] });
    await page.clock.fastForward('00:06');

    await expect(getPill(page, 'Site Updated')).toBeVisible();
  });
});

test.describe('on GitLab with automatic deployments off', () => {
  test.use({
    config: {
      ...GITLAB_CONFIG,
      backend: { ...GITLAB_CONFIG.backend, skip_ci: true },
      site_url: SITE_URL,
    },
  });

  test('follows the pipeline triggered with Publish Changes', async ({ cms, gitlab, page }) => {
    gitlab.commit({ [POST_PATH]: FIRST_POST }, { message: 'Add the first post' });
    await page.clock.install();
    await cms.open();
    await saveFirstPost(page);

    const sha = gitlab.head.oid;

    // Nothing is being built yet
    await expect(getPublishButton(page)).toBeEnabled();
    await page.clock.fastForward('00:06');
    await expect(getAnyPill(page)).toHaveCount(0);

    await getPublishButton(page).click();
    await expect.poll(() => gitlab.dispatches).toEqual(['main']);

    gitlab.reportBuild(sha, { deployments: [{ environment: 'production', status: 'running' }] });
    await page.clock.fastForward('00:06');

    await expect(getPill(page, 'Building…')).toBeVisible();

    gitlab.reportBuild(sha, { deployments: [{ environment: 'production', status: 'success' }] });
    await page.clock.fastForward('00:06');

    await expect(getPill(page, 'Site Updated')).toBeVisible();
  });
});
