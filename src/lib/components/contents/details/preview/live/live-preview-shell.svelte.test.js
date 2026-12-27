import { createRawSnippet } from 'svelte';
import { describe, expect, test } from 'vitest';

import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import LivePreviewShell from './live-preview-shell.svelte';

describe('LivePreviewShell', () => {
  test('lets the pane scroll the plain built-in preview', async () => {
    const frame = createRawSnippet(() => ({
      /**
       * Render the frame.
       * @returns {string} HTML.
       */
      render: () => '<iframe title="Frame"></iframe>',
    }));

    const fallback = createRawSnippet(() => ({
      /**
       * Render the built-in preview.
       * @returns {string} HTML.
       */
      render: () => '<div class="entry-preview"><div style="height: 2000px"></div></div>',
    }));

    const { container } = await renderWithDraft(LivePreviewShell, {
      draft: createMockDraft({ fields: [], values: { _default: {} } }),
      props: { locale: '_default', status: 'unavailable', fallback, frame },
    });

    // As tall as a pane
    container.style.height = '200px';

    const shell = /** @type {HTMLElement} */ (container.querySelector('.live-preview'));

    // The shell grows with the content rather than scrolling it, so the pane does
    await expect.poll(() => shell.offsetHeight).toBeGreaterThanOrEqual(2000);
  });
});
