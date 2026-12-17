import { parse, stringify } from 'yaml';

import { expectNoViolations } from '../../fixtures/axe.js';
import { MONOLINGUAL_CONFIG, MONOLINGUAL_FILES } from '../../fixtures/configs/monolingual.js';
import { BASE_CONFIG, expect, test } from '../../fixtures/test.js';
import { enableDevMode, openCollection, openConfigSection } from '../../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 */

/**
 * Get the button on the sign-in page, which is filled with the accent color.
 * @param {Page} page Page.
 * @returns {Locator} Button.
 */
const getSignInButton = (page) => page.getByRole('button', { name: 'Work with Test Repository' });

test.describe('with a theme', () => {
  test.use({
    config: {
      ...BASE_CONFIG,
      theme: {
        colors: { accent: '#ffcc00', neutral: '#78716c' },
        fonts: { body: 'Georgia, serif' },
        border_radius: 12,
      },
    },
  });

  test('applies the colors, fonts and corners from the sign-in page on', async ({ cms, page }) => {
    await cms.open();

    const button = getSignInButton(page);

    await expect(button).toHaveCSS('background-color', 'rgb(255, 204, 0)');
    // The text stands out on the light accent color
    await expect(button).toHaveCSS('color', 'color(srgb-linear 0 0 0)');
    await expect(button).toHaveCSS('border-top-left-radius', '12px');
    await expect(button).toHaveCSS(
      'font-family',
      'Georgia, serif, "Source Sans 3", system-ui, sans-serif',
    );

    await cms.signIn();
    await expect(page.getByRole('button', { name: 'Create New Entry' }).first()).toHaveCSS(
      'border-top-left-radius',
      '12px',
    );
  });

  test('lets a style sheet on the page win over the theme', async ({ cms, page }) => {
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style');

        style.textContent = ':root { --sui-color-accent: rgb(1 2 3) }';
        document.head.prepend(style);
      });
    });
    await cms.open();
    await expect(getSignInButton(page)).toHaveCSS('background-color', 'rgb(1, 2, 3)');
  });
});

test.describe('with a color for each theme', () => {
  test.use({
    config: {
      ...BASE_CONFIG,
      theme: { colors: { accent: { light: '#7c3aed', dark: '#a78bfa' } } },
    },
  });

  test('follows the appearance of the system', async ({ cms, page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await cms.open();
    await expect(getSignInButton(page)).toHaveCSS('background-color', 'rgb(124, 58, 237)');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(getSignInButton(page)).toHaveCSS('background-color', 'rgb(167, 139, 250)');
  });
});

test.describe('with an invalid color', () => {
  test.use({ config: { ...BASE_CONFIG, theme: { colors: { accent: 'purplish' } } } });

  test('warns about it and uses the default', async ({ cms, page }) => {
    /** @type {string[]} */
    const warnings = [];

    page.on('console', (message) => {
      if (message.type() === 'warning') {
        warnings.push(message.text());
      }
    });

    await cms.open();
    await expect(getSignInButton(page)).toHaveCSS('background-color', 'rgb(20, 102, 184)');
    await expect
      .poll(() => warnings.join('\n'))
      .toContain('The `\u2068theme.colors.accent\u2069` option is set to `\u2068purplish\u2069`');
  });
});

test.describe('with values meant to add other rules', () => {
  test.use({
    config: {
      ...BASE_CONFIG,
      theme: {
        colors: {
          // The browser keeps a function it doesn’t know as it’s written, with the string open
          accent: '--a("',
          neutral: '--b(")} } body { background-image: url(https://example.com/a.png) } /*")',
        },
      },
    },
  });

  test('ignores them', async ({ cms, page }) => {
    await cms.open();
    await expect(getSignInButton(page)).toHaveCSS('background-color', 'rgb(20, 102, 184)');
    await expect(page.locator('body')).toHaveCSS('background-image', 'none');
  });
});

// Colors that would be illegible if they were used as they are: light on a light background, dark
// on a dark one, and one in the middle
['#ffee00', '#1e1b4b', '#757575'].forEach((accent) => {
  ['light', 'dark'].forEach((colorScheme) => {
    test.describe(`with ${accent} as the accent in the ${colorScheme} theme`, () => {
      test.use({
        colorScheme: /** @type {'light' | 'dark'} */ (colorScheme),
        config: { ...MONOLINGUAL_CONFIG, theme: { colors: { accent, neutral: accent } } },
      });

      test('keeps the contrast of the text', async ({ cms, page }) => {
        await cms.start(MONOLINGUAL_FILES);
        await openCollection(page, 'Posts');
        await expect(page.getByRole('row', { name: /^First Light/ })).toBeVisible();
        await expectNoViolations(page, { rules: ['color-contrast'] });
      });
    });
  });
});

test.describe('in the configuration editor', () => {
  test.use({ config: stringify(BASE_CONFIG) });

  test('sets the options', async ({ cms, page }) => {
    await enableDevMode(page);
    await cms.start({ 'static/admin/config.yml': stringify(BASE_CONFIG) });
    await openConfigSection(page);

    const main = page.getByRole('main', { name: 'CMS Configuration' });

    await main.getByRole('button', { name: 'theme', exact: true }).click();
    await main.getByRole('button', { name: 'colors', exact: true }).click();
    await main.getByRole('button', { name: 'fonts', exact: true }).click();
    // A color is text or an object with a color for each theme
    await main.getByRole('combobox', { name: 'accent', exact: true }).click();
    await page.getByRole('option', { name: 'Text', exact: true }).click();
    await main.getByRole('textbox', { name: 'accent', exact: true }).fill('#7c3aed');
    await main.getByRole('textbox', { name: 'heading', exact: true }).fill('Georgia, serif');
    await main.getByRole('spinbutton', { name: 'border_radius', exact: true }).fill('8');

    // The page reloads once the file is saved
    const reloaded = page.waitForEvent('load');

    await main.getByRole('button', { name: 'Save', exact: true }).click();
    await reloaded;

    expect(parse((await cms.readRepo())['static/admin/config.yml']).theme).toEqual({
      colors: { accent: '#7c3aed' },
      fonts: { heading: 'Georgia, serif' },
      border_radius: 8,
    });
  });
});
