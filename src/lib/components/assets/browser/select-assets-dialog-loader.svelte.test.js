import { flushSync } from 'svelte';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { loadChunk } from '$lib/services/app/dependencies';
import { assetsChunk } from '$lib/services/assets/assets-loader';
import { showContentOverlay } from '$lib/services/contents/editor';
import { initTestConfig } from '$lib/test/config';
import { getShownToastText, waitForToastsToHide } from '$lib/test/toast';

import SelectAssetsDialogLoader from './select-assets-dialog-loader.svelte';

vi.mock('$lib/services/app/dependencies', { spy: true });

const dialog = page.getByRole('dialog', { name: 'Select File' });
/** @type {any} */
let chunk;

/**
 * Render the loader.
 * @returns {Promise<any>} Props.
 */
const renderLoader = async () => {
  const props = $state({
    open: false,
    pendingFiles: /** @type {File[]} */ ([]),
    assetLibraryFolderMap: {},
    enabledCloudServiceEntries: /** @type {any[]} */ ([]),
    onClose: vi.fn(),
  });

  await render(SelectAssetsDialogLoader, /** @type {any} */ (props));

  return props;
};

describe('SelectAssetsDialogLoader', () => {
  beforeAll(async () => {
    await initTestConfig({ media_folder: 'static/uploads' });
    chunk = await import('$lib/chunks/assets');
  }, 30000);

  beforeEach(() => {
    assetsChunk.reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('fetches the chunk when mounted, and opens the dialog once asked to', async () => {
    vi.mocked(loadChunk).mockResolvedValueOnce(chunk);

    const props = await renderLoader();

    await vi.waitFor(() => expect(loadChunk).toHaveBeenCalledExactlyOnceWith('assets'));
    expect(page.getByRole('dialog').elements()).toHaveLength(0);

    props.open = true;
    await expect.element(dialog).toBeVisible();

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(props.open).toBe(false);
    await vi.waitFor(() => expect(props.onClose).toHaveBeenCalledOnce());
  });

  test('doesn’t open the dialog if the editor is closed while the chunk is loading', async () => {
    const loading = Promise.withResolvers();

    vi.mocked(loadChunk).mockReturnValueOnce(loading.promise);
    showContentOverlay.current = true;

    const props = await renderLoader();

    props.open = true;
    flushSync();
    showContentOverlay.current = false;
    flushSync();
    expect(props.open).toBe(false);
    expect(props.onClose).toHaveBeenCalledOnce();

    loading.resolve(chunk);
    await vi.waitFor(() => expect(assetsChunk.loaded.current).toBe(true));
    flushSync();
    expect(page.getByRole('dialog').elements()).toHaveLength(0);
  });

  test('forgets the pending files and says so if it can’t be loaded, then tries again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(loadChunk)
      // The preload
      .mockRejectedValueOnce(new Error('Failed to fetch'))
      .mockRejectedValueOnce(new Error('Failed to fetch'));

    const props = await renderLoader();

    await vi.waitFor(() => expect(loadChunk).toHaveBeenCalledOnce());
    props.pendingFiles = [new File(['x'], 'a.txt')];
    props.open = true;

    await expect
      .poll(() => getShownToastText('error'))
      .toContain('Couldn’t load the asset tools. Please try again.');
    expect(props.open).toBe(false);
    expect(props.pendingFiles).toEqual([]);
    expect(props.onClose).toHaveBeenCalledOnce();
    await waitForToastsToHide();

    vi.mocked(loadChunk).mockResolvedValueOnce(chunk);
    props.open = true;
    await expect.element(dialog).toBeVisible();
  }, 15000);
});
