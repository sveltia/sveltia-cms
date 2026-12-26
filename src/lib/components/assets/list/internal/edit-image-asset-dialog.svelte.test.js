import { beforeAll, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import AssetUpdatesToast from '$lib/components/assets/shared/asset-updates-toast.svelte';
import { saveAssets } from '$lib/services/assets/data/create';
import { imageToolsChunk } from '$lib/services/assets/image-tools-loader';
import { getAssetBlob } from '$lib/services/assets/info';
import { assetMetadataFiles, getAssetMetadataPath } from '$lib/services/assets/metadata';
import { editingAsset } from '$lib/services/assets/state';
import { showAssetOverlay } from '$lib/services/assets/view';
import { createMockAsset, createMockImageFile } from '$lib/test/config';
import { getShownToastText, waitForToastsToHide } from '$lib/test/toast';

import EditImageAssetDialog from './edit-image-asset-dialog.svelte';

vi.mock('$lib/services/assets/data/create', () => ({
  createFileList: vi.fn(),
  updateStores: vi.fn(),
  saveAssets: vi.fn(),
}));

vi.mock('$lib/services/assets/info', { spy: true });

const dialog = page.getByRole('dialog', { name: 'Edit \u2068photo.png\u2069' });
const widthInput = dialog.getByRole('textbox', { name: 'Width' });
const saveButton = dialog.getByRole('button', { name: 'Save' });
/** @type {any} */
let asset;

/**
 * Crop the image and click the Save button.
 */
const cropAndSave = async () => {
  await widthInput.fill('100');
  await userEvent.tab();
  await saveButton.click();
};

/**
 * Silence the errors logged to the console.
 */
const silenceErrors = () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});

  onTestFinished(() => {
    error.mockRestore();
  });
};

describe('EditImageAssetDialog', () => {
  // Load the chunk up front, so the parts in it are there as soon as they’re needed
  beforeAll(async () => {
    await imageToolsChunk.load();
  }, 30000);

  beforeEach(async () => {
    showAssetOverlay.current = true;
    editingAsset.current = undefined;
    vi.mocked(saveAssets).mockResolvedValue(undefined);
    asset = createMockAsset({
      name: 'photo.png',
      file: await createMockImageFile({ width: 400, height: 200 }),
    });
  });

  test('saves the edited image in place of the original', async () => {
    await render(EditImageAssetDialog);
    editingAsset.current = asset;
    await cropAndSave();
    await vi.waitFor(() => expect(saveAssets).toHaveBeenCalledOnce());

    const [{ folder, files, originalAssets, imageEdit }, options] =
      vi.mocked(saveAssets).mock.calls[0];

    expect(folder).toBe(asset.folder);
    expect(originalAssets).toEqual([asset]);
    expect(files[0].name).toBe('photo.png');
    expect((await createImageBitmap(files[0])).width).toBe(100);
    // For the focal point in the entries using the image
    expect(imageEdit?.size).toEqual({ width: 400, height: 200 });
    expect(imageEdit?.region).toMatchObject({ width: 100, height: 200 });
    expect(options).toEqual({ commitType: 'uploadMedia' });
    await expect.poll(() => editingAsset.current).toBeUndefined();
  });

  test.each([
    // The middle 100 pixels of 400 are kept
    { focus: { x: 55, y: 20 }, expected: { x: 70, y: 20 } },
    // The spot has been cropped out, so the point goes back to the center
    { focus: { x: 90, y: 20 }, expected: undefined },
  ])('converts the focal point $focus of the image', async ({ focus, expected }) => {
    const path = getAssetMetadataPath(asset.path);
    const text = JSON.stringify({ credit: 'Jane', focus });

    assetMetadataFiles.current = [
      { path, name: 'photo.png.json', sha: 'meta', size: 1, text, type: 'assetMetadata' },
    ];
    onTestFinished(() => {
      assetMetadataFiles.current = [];
    });

    await render(EditImageAssetDialog);
    editingAsset.current = asset;
    await cropAndSave();
    await vi.waitFor(() => expect(saveAssets).toHaveBeenCalledOnce());

    const [change] = vi.mocked(saveAssets).mock.calls[0][0].metadataChanges ?? [];

    expect(change).toMatchObject({ action: 'update', path, previousSha: 'meta' });
    expect(JSON.parse(/** @type {string} */ (change.data))).toEqual({
      credit: 'Jane',
      ...(expected ? { focus: expected } : {}),
    });
  });

  test('leaves a text file to the other dialog', async () => {
    await render(EditImageAssetDialog);
    editingAsset.current = createMockAsset({ name: 'icon.svg', file: new File([''], 'icon.svg') });
    await Promise.resolve();
    expect(getAssetBlob).not.toHaveBeenCalled();
    expect(page.getByRole('dialog').elements()).toHaveLength(0);
  });

  test('lets go of the asset when it’s cancelled', async () => {
    await render(EditImageAssetDialog);
    editingAsset.current = asset;
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.poll(() => editingAsset.current).toBeUndefined();
    expect(saveAssets).not.toHaveBeenCalled();
  });

  test('closes along with the asset details overlay', async () => {
    await render(EditImageAssetDialog);
    editingAsset.current = asset;
    await expect.element(dialog).toBeInTheDocument();
    showAssetOverlay.current = false;
    await expect.poll(() => editingAsset.current).toBeUndefined();
  });

  test('reports a failure to download the image', async () => {
    silenceErrors();
    await render(AssetUpdatesToast, {});
    await render(EditImageAssetDialog);
    vi.mocked(getAssetBlob).mockRejectedValueOnce(new Error('offline'));
    editingAsset.current = asset;
    await expect
      .poll(() => getShownToastText('error'))
      .toBe('error Error Couldn’t download the file.');
    expect(editingAsset.current).toBeUndefined();
    expect(page.getByRole('dialog').elements()).toHaveLength(0);
    await waitForToastsToHide();
  }, 15000);

  test('drops an image downloaded after the asset has been let go of', async () => {
    const { promise, resolve } = /** @type {PromiseWithResolvers<Blob>} */ (
      Promise.withResolvers()
    );

    await render(EditImageAssetDialog);
    vi.mocked(getAssetBlob).mockReturnValueOnce(promise);
    editingAsset.current = asset;
    await vi.waitFor(() => expect(getAssetBlob).toHaveBeenCalled());
    editingAsset.current = undefined;
    resolve(asset.file);
    await promise;
    expect(page.getByRole('dialog').elements()).toHaveLength(0);
  });

  test('reopens with the changes when saving fails', async () => {
    silenceErrors();
    showAssetOverlay.current = false;
    await render(EditImageAssetDialog);
    vi.mocked(saveAssets).mockRejectedValueOnce(new Error('commit_cancelled'));
    editingAsset.current = asset;
    await cropAndSave();
    await vi.waitFor(() => expect(saveAssets).toHaveBeenCalledOnce());
    await expect.element(widthInput).toHaveValue('100');
    expect(editingAsset.current).toBe(asset);
    await saveButton.click();
    await vi.waitFor(() => expect(saveAssets).toHaveBeenCalledTimes(2));
    await expect.poll(() => editingAsset.current).toBeUndefined();
  });

  test('saves the image in its own place when another one is picked right away', async () => {
    const another = createMockAsset({ name: 'another.png' });

    await render(EditImageAssetDialog);
    editingAsset.current = asset;
    await cropAndSave();
    // While the dialog is closing, with the other image yet to be downloaded
    await expect.poll(() => document.querySelectorAll('dialog[open]').length).toBe(0);
    vi.mocked(getAssetBlob).mockReturnValueOnce(new Promise(() => {}));
    editingAsset.current = another;

    await vi.waitFor(() => expect(saveAssets).toHaveBeenCalledOnce());
    expect(vi.mocked(saveAssets).mock.calls[0][0].originalAssets).toEqual([asset]);
    expect(editingAsset.current).toBe(another);
  });

  test('keeps another image picked while the first one is being saved', async () => {
    const { promise, resolve } = /** @type {PromiseWithResolvers<void>} */ (
      Promise.withResolvers()
    );

    const another = createMockAsset({
      name: 'another.png',
      file: await createMockImageFile({ width: 300, height: 200 }),
    });

    const anotherDialog = page.getByRole('dialog', { name: 'Edit \u2068another.png\u2069' });

    await render(EditImageAssetDialog);
    vi.mocked(saveAssets).mockReturnValueOnce(promise);
    editingAsset.current = asset;
    await cropAndSave();
    await vi.waitFor(() => expect(saveAssets).toHaveBeenCalledOnce());

    editingAsset.current = another;
    await expect.element(anotherDialog.getByRole('textbox', { name: 'Width' })).toHaveValue('300');
    resolve();
    await promise;
    await new Promise((done) => {
      setTimeout(done, 50);
    });
    expect(editingAsset.current).toBe(another);
    await expect.element(anotherDialog.getByRole('textbox', { name: 'Width' })).toHaveValue('300');
  });

  test('lets go of the asset when saving fails after the overlay has closed', async () => {
    const { promise, reject } = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());

    await render(EditImageAssetDialog);
    vi.mocked(saveAssets).mockReturnValueOnce(promise);
    editingAsset.current = asset;
    await cropAndSave();
    await vi.waitFor(() => expect(saveAssets).toHaveBeenCalledOnce());
    showAssetOverlay.current = false;
    reject(new Error('commit_cancelled'));
    await expect.poll(() => editingAsset.current).toBeUndefined();
    expect(page.getByRole('dialog').elements()).toHaveLength(0);
  });
});
