import { createRawSnippet } from 'svelte';
import { describe, expect, test, vi } from 'vitest';

import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import LivePreviewLoader from './live-preview-loader.svelte';

vi.mock('$lib/services/contents/editor/live-preview/renderer-url', () => ({
  /**
   * Test double.
   * @returns {any} Result.
   */
  getRendererURL: () => undefined,
}));
vi.mock('$lib/services/contents/editor/live-preview/draft-data', () => ({
  getPreviewData: vi.fn(() => new Promise(() => {})),
  buildEntryMessage: vi.fn(),
}));

const fallback = createRawSnippet(() => ({
  /**
   * Get the markup.
   * @returns {string} HTML.
   */
  render: () => '<p>Built-in</p>',
}));

describe('LivePreviewLoader', () => {
  test('loads the live preview', async () => {
    await renderWithDraft(LivePreviewLoader, {
      draft: createMockDraft(),
      props: { locale: '_default', fallback },
    });

    await expect.poll(() => document.querySelector('iframe')).toBeTruthy();
  });
});
