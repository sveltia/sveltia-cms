import { BASE_CONFIG, expect, test } from '../fixtures/test.js';

// The build leaves the messages of configuration errors and warnings out of the main bundle, and
// loads them from a chunk only when there are any
const CHUNK_PATTERN = '**/chunks/config-messages.js';

/**
 * Collect the console warnings of a page.
 * @param {import('@playwright/test').Page} page Page.
 * @returns {string[]} Warnings, added to as they come.
 */
const collectWarnings = (page) => {
  /** @type {string[]} */
  const warnings = [];

  page.on('console', (message) => {
    if (message.type() === 'warning') {
      warnings.push(message.text());
    }
  });

  return warnings;
};

test.describe('with a config that has a warning', () => {
  test.use({ config: { ...BASE_CONFIG, search: false } });

  test('logs it in words', async ({ cms, page }) => {
    const warnings = collectWarnings(page);

    await cms.open();

    await expect
      .poll(() => warnings)
      .toContainEqual(expect.stringContaining('option is not supported in Sveltia CMS'));
    await expect(page.getByRole('button', { name: /^(Sign In|Work with)/ })).not.toHaveCount(0);
  });
});

test.describe('when the messages can’t be loaded', () => {
  test.use({ config: { ...BASE_CONFIG, collections: [] } });

  // The development server isn’t split, so it has nothing to load
  test.skip(process.env.E2E_TARGET === 'dev');

  test('tells that there are errors without their details', async ({ cms, page }) => {
    await page.context().route(CHUNK_PATTERN, (route) => route.abort());

    await cms.open();

    await expect(page.getByRole('alert')).toContainText('their details couldn’t be loaded');
    await expect(page.getByRole('alert')).not.toContainText('config.');
  });
});
