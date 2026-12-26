import { createRawSnippet } from 'svelte';
import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import ObjectSummary from './object-summary.svelte';

describe('ObjectSummary', () => {
  test('shows the summary text with the given id', async () => {
    await render(ObjectSummary, { summary: 'Hello', id: 'summary-1' });

    await expect.element(page.getByText('Hello')).toBeVisible();
    expect(document.getElementById('summary-1')?.classList.contains('summary')).toBe(true);
  });

  test('draws the content in place of the text', async () => {
    const summaryContent = createRawSnippet(() => ({
      /**
       * Render the content.
       * @returns {string} HTML.
       */
      render: () => '<b>Custom</b>',
    }));

    await render(ObjectSummary, { summary: 'Hello', summaryContent });

    await expect.element(page.getByText('Custom')).toBeVisible();
    expect(document.body.textContent).not.toContain('Hello');
  });

  test('shows the thumbnail and reports a failure to load it', async () => {
    const onThumbnailError = vi.fn();

    await render(ObjectSummary, {
      summary: 'Hello',
      thumbnail: { url: 'data:image/png;base64,AAAA' },
      onThumbnailError,
    });

    await expect.poll(() => onThumbnailError).toHaveBeenCalled();
  });
});
