import { createRawSnippet } from 'svelte';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import PaneInfobar from './pane-infobar.svelte';

/**
 * Create a snippet rendering the given text.
 * @param {string} text Text.
 * @returns {import('svelte').Snippet} Snippet.
 */
const createChildren = (text) =>
  createRawSnippet(() => ({
    /**
     * Render the content.
     * @returns {string} HTML.
     */
    render: () => `<span>${text}</span>`,
  }));

describe('PaneInfobar', () => {
  test('renders the content as an information status by default', async () => {
    const { container } = await render(PaneInfobar, { children: createChildren('Read-only') });

    await expect.element(page.getByRole('status')).toMatchTextContent('Read-only');
    expect(container.querySelector('.infobar')).toHaveClass('info');
    expect(page.getByRole('button').elements()).toHaveLength(0);
  });

  test('renders an error as an alert', async () => {
    const { container } = await render(PaneInfobar, {
      status: 'error',
      children: createChildren('Something failed'),
    });

    await expect.element(page.getByRole('alert')).toMatchTextContent('Something failed');
    expect(container.querySelector('.infobar')).toHaveClass('error');
    expect(page.getByRole('button').elements()).toHaveLength(0);
  });
});
