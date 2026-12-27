import { createRawSnippet } from 'svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import LivePreview from './live-preview.svelte';

const { getRendererURL } = vi.hoisted(() => ({ getRendererURL: vi.fn() }));

vi.mock('$lib/services/contents/editor/live-preview/renderer-url', () => ({ getRendererURL }));
vi.mock('$lib/services/contents/editor/live-preview/client', () => ({
  /**
   * Test double.
   * @returns {any} Result.
   */
  getRendererClient: () => ({ render: vi.fn(), syncFiles: vi.fn() }),
}));
vi.mock('$lib/services/contents/editor/live-preview/draft-data', () => ({
  getPreviewData: vi.fn(() => new Promise(() => {})),
  buildRenderMessage: vi.fn(),
  buildEntryMessage: vi.fn(),
}));

const fallback = createRawSnippet(() => ({
  /**
   * Get the markup.
   * @returns {string} HTML.
   */
  render: () => '<p>Built-in</p>',
}));

/**
 * Render the preview.
 * @returns {Promise<Element>} Frame.
 */
const renderPreview = async () => {
  await renderWithDraft(LivePreview, {
    draft: createMockDraft(),
    props: { locale: '_default', fallback },
  });
  await expect.element(page.getByText('Built-in')).toBeVisible();

  return /** @type {Element} */ (document.querySelector('iframe[title="Content Preview"]'));
};

describe('LivePreview', () => {
  afterEach(() => {
    getRendererURL.mockReset();
  });

  test('uses the renderer worker named on the page', async () => {
    getRendererURL.mockReturnValue('/renderer.js');

    const iframe = await renderPreview();

    expect(iframe.getAttribute('sandbox')).toBe('allow-same-origin');
  });

  test('loads the page itself without a renderer', async () => {
    const iframe = await renderPreview();

    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts allow-forms allow-popups');
  });
});
