import { expect, GITHUB_CONFIG, test } from '../../fixtures/test.js';

/**
 * @import { Page } from '@playwright/test';
 */

/**
 * Check the language and direction of the UI.
 * @param {Page} page Page.
 * @param {string} lang Locale code.
 * @param {'ltr' | 'rtl'} [dir] Writing direction.
 */
const expectLanguage = async (page, lang, dir = 'ltr') => {
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  await expect(page.locator('html')).toHaveAttribute('dir', dir);
};

test.describe('`locale` option', () => {
  test.use({ config: { ...GITHUB_CONFIG, locale: 'fa' }, locale: 'en-US' });

  test.beforeEach(({ github }) => {
    github.commit({ 'content/posts/first-post.md': '---\ntitle: First Post\n---\n' });
  });

  test('is the initial UI language, over the browser’s', async ({ cms, page }) => {
    await cms.open();

    await expectLanguage(page, 'fa', 'rtl');
  });

  test('is remembered, so the next visit doesn’t start in the browser’s language', async ({
    cms,
    page,
  }) => {
    await cms.open();
    await expectLanguage(page, 'fa', 'rtl');
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('sveltia-cms.site-locale')))
      .toBe('"fa"');

    // Hold the configuration back, so only what’s remembered can be applied
    await page.route(
      (url) => url.pathname.endsWith('/config.yml'),
      () => new Promise(() => {}),
    );
    await page.reload();

    await expectLanguage(page, 'fa', 'rtl');
  });

  test('gives way to the language the user has picked', async ({ cms, page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('sveltia-cms.prefs', JSON.stringify({ locale: 'ja' }));
    });
    await cms.open();

    await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
    await expectLanguage(page, 'ja');
    // The site’s locale is known, but not applied
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('sveltia-cms.site-locale')))
      .toBe('"fa"');
  });

  test('can be left for the browser’s language from the infobar', async ({ cms, page }) => {
    await cms.open();

    const infobar = page.getByRole('status').filter({ hasText: 'is also available in' });

    await expect(infobar).toHaveText(/Sveltia CMS is also available in \u2068English/);
    await infobar.getByRole('button', { name: 'Change Language' }).click();
    await expectLanguage(page, 'en-US');
    await expect(page.getByRole('button', { name: 'Show Account Menu' })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('button', { name: 'Show Account Menu' })).toBeVisible();
    await expectLanguage(page, 'en-US');
    await expect(infobar).toHaveCount(0);
  });
});

test.describe('unsupported `locale` option', () => {
  test.use({ config: { ...GITHUB_CONFIG, locale: 'th' }, locale: 'ja-JP' });

  test('falls back to the browser’s language, with a warning', async ({ cms, github, page }) => {
    /** @type {string[]} */
    const warnings = [];

    page.on('console', (message) => {
      if (message.type() === 'warning') {
        warnings.push(message.text());
      }
    });
    github.commit({ 'content/posts/first-post.md': '---\ntitle: First Post\n---\n' });
    await cms.open();

    await expect(page.getByRole('row', { name: /First Post/ })).toBeVisible();
    await expectLanguage(page, 'ja');
    // The warning is in English if the configuration is loaded before the Japanese strings
    await expect
      .poll(() => warnings.join('\n'))
      .toMatch(/サポートされていない UI 言語|isn’t a supported UI language/);
  });
});
