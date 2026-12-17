// @vitest-environment happy-dom

import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { initTheme, metaThemeColors } from '$lib/services/app/theme';
import { cmsConfig } from '$lib/services/config';
import { prefs } from '$lib/services/user/prefs.svelte';

describe('initTheme', () => {
  /** A style sheet the page has adopted on its own. */
  const otherSheet = new CSSStyleSheet();
  /** Declarations of the rule in the style sheet, as happy-dom doesn’t parse a cascade layer. */
  const { style } = document.createElement('span');

  beforeEach(() => {
    document.adoptedStyleSheets = [otherSheet];
    cmsConfig.current = undefined;
    vi.spyOn(CSSStyleSheet.prototype, 'replaceSync').mockImplementation(
      /**
       * Add the rule to the style sheet.
       * @this {any}
       */
      function replaceSync() {
        this.cssRules.push({ cssRules: [{ style }] });
      },
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cmsConfig.current = undefined;
  });

  test('follows the configuration until stopped', () => {
    const stop = initTheme();

    flushSync();
    expect(document.adoptedStyleSheets).toHaveLength(2);
    expect(document.adoptedStyleSheets[0]).toBe(otherSheet);
    expect(CSSStyleSheet.prototype.replaceSync).toHaveBeenCalledExactlyOnceWith(
      '@layer sui.theme { :root {} }',
    );
    expect(style).toHaveLength(0);

    cmsConfig.current = /** @type {any} */ ({
      theme: { colors: { accent: 'red' }, border_radius: 8 },
    });
    flushSync();
    expect(style).toHaveLength(2);
    expect(style.getPropertyValue('--sui-color-accent')).toBe('red');
    expect(style.getPropertyValue('--sui-border-radius-md')).toBe('8px');

    // An option that’s gone is back to the default
    cmsConfig.current = /** @type {any} */ ({ theme: { border_radius: 0 } });
    flushSync();
    expect(style).toHaveLength(1);
    expect(style.getPropertyValue('--sui-border-radius-md')).toBe('0px');

    // The styles of the background are only used with its color
    expect(document.documentElement.hasAttribute('data-custom-background')).toBe(false);
    cmsConfig.current = /** @type {any} */ ({ theme: { colors: { background: 'navy' } } });
    flushSync();
    expect(document.documentElement.hasAttribute('data-custom-background')).toBe(true);

    stop();
    expect(document.adoptedStyleSheets).toEqual([otherSheet]);
    expect(document.documentElement.hasAttribute('data-custom-background')).toBe(false);
  });
});

describe('metaThemeColors', () => {
  /**
   * Set the background color.
   * @param {any} [background] The `theme.colors.background` option value.
   */
  const setBackground = (background) => {
    cmsConfig.current = /** @type {any} */ ({ theme: { colors: { background } } });
  };

  afterEach(() => {
    cmsConfig.current = undefined;
    delete prefs.theme;
  });

  test('has nothing without a valid background color', () => {
    cmsConfig.current = undefined;
    expect(metaThemeColors.current).toEqual([]);
    setBackground();
    expect(metaThemeColors.current).toEqual([]);
    setBackground('nope');
    expect(metaThemeColors.current).toEqual([]);
  });

  test('has the color used in both themes', () => {
    setBackground('navy');
    expect(metaThemeColors.current).toEqual([{ content: 'navy' }]);
  });

  test('has the color for the appearance of the system, or the theme the user has picked', () => {
    setBackground({ light: 'navy', dark: 'black' });

    const both = [
      { content: 'navy', media: '(prefers-color-scheme: light)' },
      { content: 'black', media: '(prefers-color-scheme: dark)' },
    ];

    expect(metaThemeColors.current).toEqual(both);
    prefs.theme = 'auto';
    expect(metaThemeColors.current).toEqual(both);
    prefs.theme = 'light';
    expect(metaThemeColors.current).toEqual([{ content: 'navy' }]);
    prefs.theme = 'dark';
    expect(metaThemeColors.current).toEqual([{ content: 'black' }]);
  });
});
