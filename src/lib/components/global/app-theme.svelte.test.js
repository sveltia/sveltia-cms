import { afterEach, describe, expect, test } from 'vitest';
import { render } from 'vitest-browser-svelte';

import { cmsConfig } from '$lib/services/config';

import AppTheme from './app-theme.svelte';

describe('AppTheme', () => {
  /**
   * Get the `theme-color` values in the document head.
   * @returns {(string | null)[]} Colors.
   */
  const getThemeColors = () =>
    [...document.head.querySelectorAll('meta[name="theme-color"]')].map((meta) =>
      meta.getAttribute('content'),
    );

  afterEach(() => {
    cmsConfig.current = undefined;
  });

  test('applies the background in the configuration until it’s unmounted', async () => {
    const root = document.documentElement;
    const { unmount } = await render(AppTheme);

    expect(getThemeColors()).toEqual([]);
    expect(root).not.toHaveAttribute('data-custom-background');

    cmsConfig.current = /** @type {any} */ ({ theme: { colors: { background: 'navy' } } });
    await expect.poll(getThemeColors).toEqual(['navy']);
    expect(root).toHaveAttribute('data-custom-background');
    expect(getComputedStyle(root).getPropertyValue('--cms-background-color')).toBe('navy');

    await unmount();
    expect(getThemeColors()).toEqual([]);
    expect(root).not.toHaveAttribute('data-custom-background');
  });
});
