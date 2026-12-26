import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { loadChunk } from '$lib/services/app/dependencies';
import { imageToolsChunk } from '$lib/services/assets/image-tools-loader';

import ImageCreationPanelLoader from './image-creation-panel-loader.svelte';

vi.mock('$lib/services/app/dependencies', { spy: true });

/** @type {any} */
let chunk;

/**
 * Hold the chunk back.
 * @returns {PromiseWithResolvers<any>} Promise of the chunk, with its resolvers.
 */
const holdChunk = () => {
  const deferred = /** @type {PromiseWithResolvers<any>} */ (Promise.withResolvers());

  vi.mocked(loadChunk).mockReturnValueOnce(deferred.promise);

  return deferred;
};

/**
 * Render the loader with the QR Code panel.
 * @param {Record<string, any>} [props] Props to override.
 * @returns {Promise<any>} Result.
 */
const renderLoader = async (props = {}) =>
  render(ImageCreationPanelLoader, { method: 'qr_code', onCreate: vi.fn(), ...props });

describe('ImageCreationPanelLoader', () => {
  beforeEach(async () => {
    chunk = await import('$lib/chunks/image-tools');
    imageToolsChunk.reset();
  }, 30000);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('shows that it’s loading, then the panel', async () => {
    const deferred = holdChunk();

    await renderLoader();
    await expect.element(page.getByRole('status')).toHaveTextContent('Loading…');
    expect(loadChunk).toHaveBeenCalledExactlyOnceWith('image-tools');

    deferred.resolve(chunk);
    await expect.element(page.getByRole('textbox')).toBeVisible();
    await expect.element(page.getByText('Loading…')).not.toBeInTheDocument();
  });

  test('stays hidden while loading if asked to', async () => {
    holdChunk();
    await renderLoader({ hidden: true });
    await expect.element(page.getByText('Loading…')).not.toBeVisible();
  });

  test('offers to try again if the panel can’t be loaded', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new Error('Failed to load the image-tools chunk.');

    vi.mocked(loadChunk).mockRejectedValueOnce(error).mockResolvedValueOnce(chunk);
    await renderLoader();
    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent('Couldn’t load the image tools. Please try again.');
    expect(consoleError).toHaveBeenCalledWith(error);

    await page.getByRole('button', { name: 'Try Again' }).click();
    await expect.element(page.getByRole('textbox')).toBeVisible();
    expect(loadChunk).toHaveBeenCalledTimes(2);
  });

  test('renders nothing if it’s gone before the panel is loaded', async () => {
    const deferred = holdChunk();
    const { unmount } = await renderLoader();

    await unmount();
    deferred.resolve(chunk);
    await vi.waitFor(() => expect(imageToolsChunk.loaded.current).toBe(true));
    expect(page.getByRole('textbox').elements()).toHaveLength(0);
  });
});
