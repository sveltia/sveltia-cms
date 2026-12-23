import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { selectedCloudService } from '$lib/services/assets/external';
import { uploadingExternalAssets } from '$lib/services/assets/external/data';
import { globalAssetFolder, selectedAssetFolder } from '$lib/services/assets/folders';
import { imageToolsChunk } from '$lib/services/assets/image-tools-loader';
import { uploadingAssets } from '$lib/services/assets/state';
import { selectedSubfolderPath } from '$lib/services/assets/subfolders';
import { showCreateImageDialog } from '$lib/services/assets/view';
import { createMockCloudService, initTestConfig } from '$lib/test/config';

import CreateAssetImageDialog from './create-asset-image-dialog.svelte';

const dialog = page.getByRole('dialog', { name: 'Create Image' });

/**
 * Generate a QR code in the dialog, and proceed.
 */
const createQRCode = async () => {
  await page.getByRole('option', { name: 'QR Code' }).click();
  await dialog.getByRole('textbox').fill('Hello');
  await dialog.getByRole('button', { name: 'Generate' }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();
};

describe('CreateAssetImageDialog', () => {
  // Load the chunk up front, so the parts in it are there as soon as they’re needed
  beforeAll(async () => {
    await imageToolsChunk.load();
  }, 30000);

  beforeEach(async () => {
    await initTestConfig();
    selectedAssetFolder.current = globalAssetFolder.current;
    selectedSubfolderPath.current = '2024';
    selectedCloudService.current = undefined;
    uploadingAssets.current = { folder: undefined, files: [] };
    uploadingExternalAssets.current = { files: [] };
    showCreateImageDialog.current = true;
  });

  test('uploads the image to the folder being browsed', async () => {
    await render(CreateAssetImageDialog);
    await createQRCode();

    // The app then asks the user to confirm the upload
    await expect
      .poll(() => uploadingAssets.current)
      .toEqual({
        folder: globalAssetFolder.current,
        subfolderPath: '2024',
        files: [expect.any(File)],
      });
    expect(showCreateImageDialog.current).toBe(false);
    expect(uploadingExternalAssets.current.files).toEqual([]);
  });

  test('uploads the image to the cloud storage service being browsed', async () => {
    selectedCloudService.current = createMockCloudService({ upload: vi.fn() });
    await render(CreateAssetImageDialog);
    await createQRCode();
    await expect.poll(() => uploadingExternalAssets.current).toEqual({ files: [expect.any(File)] });
    expect(uploadingAssets.current.files).toEqual([]);
  });

  test.each([
    [
      'another subfolder',
      () => {
        selectedSubfolderPath.current = '2025';
      },
    ],
    [
      'a read-only folder',
      () => {
        selectedAssetFolder.current = /** @type {any} */ ({
          ...globalAssetFolder.current,
          readonly: true,
        });
      },
    ],
    [
      'the folder list on a small screen',
      () => {
        selectedAssetFolder.current = undefined;
      },
    ],
    [
      // The image would be uploaded without a confirmation
      'a cloud storage service',
      () => {
        selectedAssetFolder.current = undefined;
        selectedCloudService.current = createMockCloudService({ upload: vi.fn() });
      },
    ],
  ])('is closed once the user moves to %s', async (_location, move) => {
    await render(CreateAssetImageDialog);
    await expect.element(dialog).toBeVisible();
    move();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(showCreateImageDialog.current).toBe(false);
  });

  test('isn’t opened again once the user has left the page', async () => {
    const { unmount } = await render(CreateAssetImageDialog);

    await expect.element(dialog).toBeVisible();
    await unmount();
    expect(showCreateImageDialog.current).toBe(false);
  });

  test('is left out if the site turns off creating images', async () => {
    await initTestConfig({ media_libraries: { image_creation: false } });
    await render(CreateAssetImageDialog);
    expect(dialog.elements()).toHaveLength(0);
  });
});
