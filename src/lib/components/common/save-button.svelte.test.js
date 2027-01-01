import { createRawSnippet } from 'svelte';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { env } from '$lib/services/user/env.svelte';

import SaveButton from './save-button.svelte';

describe('SaveButton', () => {
  const popup = createRawSnippet(() => ({
    /**
     * Render the menu.
     * @returns {string} HTML.
     */
    render: () => '<div role="menu">Alternatives</div>',
  }));

  const button = page.getByRole('button', { name: 'Save', exact: true });

  beforeEach(() => {
    env.isSmallScreen = false;
  });

  test.each([
    ['on its own', undefined],
    ['with a menu', popup],
  ])('shows the label, or an icon on a small screen, %s', async (_name, snippet) => {
    const onclick = vi.fn();

    await render(SaveButton, { label: 'Save', popup: snippet, onclick });

    await expect.element(button).not.toHaveClass('iconic');
    expect(button.element().querySelector('.icon')).toBeNull();

    env.isSmallScreen = true;
    // The label still names the button
    await expect.element(button).toHaveClass('iconic');
    expect(button.element().querySelector('.icon')?.textContent?.trim()).toBe('send');
    await button.click();
    expect(onclick).toHaveBeenCalledOnce();
  });

  test('turns the icon while saving', async () => {
    env.isSmallScreen = true;
    await render(SaveButton, { label: 'Save', saving: true });

    expect(button.element().querySelector('.icon')?.textContent?.trim()).toBe('progress_activity');
  });

  test('keeps the label on a small screen when asked', async () => {
    env.isSmallScreen = true;
    await render(SaveButton, { label: 'Save', keepLabel: true });

    await expect.element(button).not.toHaveClass('iconic');
    expect(button.element().querySelector('.icon')).toBeNull();
  });
});
