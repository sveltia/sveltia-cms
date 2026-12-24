import { createRawSnippet } from 'svelte';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import CardLayout from './card-layout.svelte';

/**
 * Create a snippet rendering a single element.
 * @param {string} html Markup.
 * @returns {any} Snippet.
 */
const snippet = (html) =>
  createRawSnippet(() => ({
    /**
     * Get the markup.
     * @returns {string} Markup.
     */
    render: () => html,
  }));

describe('CardLayout', () => {
  test('cannot be dragged without a pull request', async () => {
    const { container } = await render(CardLayout, {
      children: snippet('<p>Content</p>'),
      footerEnd: snippet('<button type="button">Discard</button>'),
    });

    const item = page.getByRole('listitem');

    await expect.element(item).not.toHaveAttribute('draggable');
    await expect.element(item).not.toHaveClass('static');
    expect(getComputedStyle(item.element()).cursor).toBe('auto');
    expect(container.querySelector('.author, .date, .actions')).toBeNull();
    expect(container.querySelector('footer > button')).not.toBeNull();
  });
});
