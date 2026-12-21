import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { retrieveFileFromURL } from '$lib/services/assets/browser/url-retrieval';

import EnterUrlPanel from './enter-url-panel.svelte';

vi.mock('$lib/services/assets/browser/url-retrieval', { spy: true });

const PHOTO_URL = 'https://example.com/photo.png';
const button = page.getByRole('button', { name: 'Retrieve if Possible' });

/**
 * Render the panel.
 * @param {Record<string, any>} [overrides] Props to override.
 * @returns {Promise<{ props: any, unmount: () => any }>} Props and a function to remove the panel.
 */
const renderPanel = async (overrides = {}) => {
  const props = $state({ url: '', onInput: vi.fn(), onRetrieve: vi.fn(), ...overrides });
  const { unmount } = await render(EnterUrlPanel, /** @type {any} */ (props));

  return { props, unmount };
};

describe('EnterUrlPanel', () => {
  test('takes a URL', async () => {
    const { props } = await renderPanel({ kind: 'image', onRetrieve: undefined });

    await page.getByRole('textbox').fill(PHOTO_URL);
    expect(props.url).toBe(PHOTO_URL);
    expect(props.onInput).toHaveBeenCalled();
    // Retrieving isn’t offered without a destination
    expect(page.getByRole('button').elements()).toHaveLength(0);
  });

  test('retrieves the file, or tells why it can’t', async () => {
    const { props } = await renderPanel({ maxSize: 1000 });
    const file = new File(['x'], 'photo.png');

    await expect.element(button).toBeDisabled();
    await page.getByRole('textbox').fill(PHOTO_URL);

    vi.mocked(retrieveFileFromURL).mockResolvedValueOnce({ error: 'network' });
    await button.click();
    await expect.element(page.getByRole('alert')).toBeVisible();
    expect(props.onRetrieve).not.toHaveBeenCalled();
    expect(vi.mocked(retrieveFileFromURL).mock.calls[0][0]).toMatchObject({
      url: PHOTO_URL,
      maxSize: 1000,
    });

    vi.mocked(retrieveFileFromURL).mockResolvedValueOnce({ file });
    await button.click();
    await vi.waitFor(() => expect(props.onRetrieve).toHaveBeenCalledWith(file));
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });

  test('cancels the retrieval once the panel is gone', async () => {
    const { promise, resolve } = /** @type {PromiseWithResolvers<any>} */ (Promise.withResolvers());
    const { props, unmount } = await renderPanel({ url: PHOTO_URL });

    vi.mocked(retrieveFileFromURL).mockReturnValueOnce(promise);
    await button.click();
    await vi.waitFor(() => expect(retrieveFileFromURL).toHaveBeenCalledOnce());
    await unmount();
    expect(vi.mocked(retrieveFileFromURL).mock.calls[0][0].signal?.aborted).toBe(true);
    resolve({ file: new File(['x'], 'photo.png') });
    await promise;
    expect(props.onRetrieve).not.toHaveBeenCalled();
  });
});
