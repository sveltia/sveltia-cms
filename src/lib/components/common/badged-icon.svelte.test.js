import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import BadgedIcon from './badged-icon.svelte';

/**
 * Get the badge.
 * @returns {Element | null} Badge, if shown.
 */
const getBadge = () => document.querySelector('.badge');

describe('BadgedIcon', () => {
  test.each([
    [1, '1'],
    [99, '99'],
    [100, '99+'],
  ])('shows a count of %i as %s, hidden from screen readers', async (count, text) => {
    await render(BadgedIcon, { name: 'chat', count });

    await expect.element(page.getByText(text, { exact: true })).toBeVisible();
    expect(getBadge()?.textContent).toBe(text);
    expect(getBadge()?.getAttribute('aria-hidden')).toBe('true');
  });

  test.each([undefined, 0])('shows the icon only with a count of %s', async (count) => {
    await render(BadgedIcon, { name: 'chat', count });

    await expect.element(page.getByText('chat')).toBeInTheDocument();
    expect(getBadge()).toBeNull();
  });
});
