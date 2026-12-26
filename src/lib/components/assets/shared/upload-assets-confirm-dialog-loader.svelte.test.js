import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { loadChunk } from '$lib/services/app/dependencies';
import { assetsChunk } from '$lib/services/assets/assets-loader';
import { globalAssetFolder } from '$lib/services/assets/folders';
import { uploadingAssets } from '$lib/services/assets/state';
import { showAssetOverlay } from '$lib/services/assets/view';
import { initTestConfig } from '$lib/test/config';
import { getShownToastText, waitForToastsToHide } from '$lib/test/toast';

import UploadAssetsConfirmDialogLoader from './upload-assets-confirm-dialog-loader.svelte';

vi.mock('$lib/services/app/dependencies', { spy: true });

const doc = new File(['x'], 'notes.txt', { type: 'text/plain' });
const dialog = page.getByRole('alertdialog', { name: 'Upload New Assets' });
/** @type {any} */
let chunk;

/**
 * Choose a file to upload.
 */
const chooseFile = () => {
  uploadingAssets.current = { folder: globalAssetFolder.current, files: [doc] };
};

describe('UploadAssetsConfirmDialogLoader', () => {
  beforeAll(async () => {
    await initTestConfig({ media_folder: 'static/uploads' });
    chunk = await import('$lib/chunks/assets');
  }, 30000);

  beforeEach(() => {
    assetsChunk.reset();
    showAssetOverlay.current = true;
    uploadingAssets.current = { folder: undefined, files: [] };
    vi.mocked(loadChunk).mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('loads the dialog once there are files, keeping them', async () => {
    showAssetOverlay.current = false;
    vi.mocked(loadChunk).mockResolvedValueOnce(chunk);
    await render(UploadAssetsConfirmDialogLoader, {});

    expect(loadChunk).not.toHaveBeenCalled();
    chooseFile();
    await expect.element(dialog).toBeVisible();
    expect(uploadingAssets.current.files).toEqual([doc]);
    expect(loadChunk).toHaveBeenCalledExactlyOnceWith('assets');
  });

  test('closes along with the asset details overlay', async () => {
    vi.mocked(loadChunk).mockResolvedValueOnce(chunk);
    await render(UploadAssetsConfirmDialogLoader, {});

    chooseFile();
    await expect.element(dialog).toBeInTheDocument();

    showAssetOverlay.current = false;
    await expect.poll(() => uploadingAssets.current.files).toEqual([]);
    await expect.poll(() => page.getByRole('alertdialog').elements().length).toBe(0);
  });

  test('drops the files and says so if it can’t be loaded, then tries again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(loadChunk).mockRejectedValueOnce(new Error('Failed to fetch'));
    await render(UploadAssetsConfirmDialogLoader, {});

    chooseFile();
    await expect
      .poll(() => getShownToastText('error'))
      .toContain('Couldn’t load the asset tools. Please try again.');
    expect(uploadingAssets.current.files).toEqual([]);
    await waitForToastsToHide();

    vi.mocked(loadChunk).mockResolvedValueOnce(chunk);
    chooseFile();
    await expect.element(dialog).toBeVisible();
  }, 15000);
});
