import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { getAssetThumbnailURL } from '$lib/services/assets/info';
import { createMockImageFile } from '$lib/test/config';

import FileThumbnail from './file-thumbnail.svelte';

// PDF.js, which draws the thumbnail, is loaded from a CDN
vi.mock('$lib/services/assets/info', async (importOriginal) => ({
  ...(await importOriginal()),
  getAssetThumbnailURL: vi.fn(),
}));

/**
 * Render the thumbnail of a value on an external location.
 * @param {string} value Field value.
 * @returns {Promise<any>} Render result.
 */
const renderThumbnail = async (value) =>
  render(FileThumbnail, {
    urlArgs: {
      value,
      collectionName: 'posts',
      fieldConfig: { name: 'image', widget: 'image' },
    },
    source: { url: value },
  });

describe('FileThumbnail', () => {
  test('makes a thumbnail of an unsaved PDF file', async () => {
    // A real image, as the preview shows an icon if it fails to load
    const png = URL.createObjectURL(await createMockImageFile());

    vi.mocked(getAssetThumbnailURL).mockResolvedValue(png);

    const file = new File(['%PDF'], 'report.pdf', { type: 'application/pdf' });
    const value = URL.createObjectURL(file);

    const { container } = await render(FileThumbnail, {
      urlArgs: { value, collectionName: 'posts', fieldConfig: { name: 'file', widget: 'file' } },
      source: { file, url: value },
    });

    await expect.poll(() => container.querySelector('img')?.getAttribute('src')).toBe(png);
    expect(getAssetThumbnailURL).toHaveBeenCalledWith(
      expect.objectContaining({ file, name: 'report.pdf', unsaved: true }),
    );
  });

  test('shows an image URL and follows a change of the value', async () => {
    const { container, rerender } = await renderThumbnail('https://cdn.example.com/a.png');

    await expect
      .element(page.getByRole('button', { name: 'Preview \u2068a.png\u2069' }))
      .toBeInTheDocument();
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://cdn.example.com/a.png');

    await rerender({
      urlArgs: {
        value: 'https://cdn.example.com/b.png',
        collectionName: 'posts',
        fieldConfig: { name: 'image', widget: 'image' },
      },
      source: { url: 'https://cdn.example.com/b.png' },
    });

    await expect
      .poll(() => container.querySelector('img')?.getAttribute('src'))
      .toBe('https://cdn.example.com/b.png');
  });
});
