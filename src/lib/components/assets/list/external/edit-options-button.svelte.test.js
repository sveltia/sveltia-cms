import { tick } from 'svelte';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { renamingExternalAsset, selectedCloudService } from '$lib/services/assets/external';
import { uploadingExternalAssets } from '$lib/services/assets/external/data';
import { assetMoveRequest } from '$lib/services/assets/state';
import { cmsConfig } from '$lib/services/config/state';
import { createMockCloudService, createMockExternalAsset } from '$lib/test/config';

import EditOptionsButton from './edit-options-button.svelte';

const asset = createMockExternalAsset({ fileName: 'photo.png' });

/**
 * Open the menu.
 * @returns {Promise<void>}
 */
const openMenu = async () => {
  // Wait for the previous popup to be unmounted
  await expect.poll(() => document.querySelector('dialog.popup')).toBeNull();
  await page.getByRole('button', { name: 'Show Edit Options' }).click();
};

/**
 * Pick a file with the file picker opened by the Replace item.
 * @param {File} file File.
 */
const pickReplacement = async (file) => {
  const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});

  try {
    await openMenu();
    await page.getByRole('menuitem', { name: 'Replace Asset' }).click();
    // The file picker is opened to choose the replacement
    expect(click).toHaveBeenCalledOnce();

    const input = /** @type {HTMLInputElement} */ (click.mock.instances[0]);
    const dataTransfer = new DataTransfer();

    dataTransfer.items.add(file);
    input.files = dataTransfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  } finally {
    click.mockRestore();
  }
};

describe('EditOptionsButton', () => {
  beforeEach(() => {
    uploadingExternalAssets.current = { files: [] };
    cmsConfig.current = undefined;
    renamingExternalAsset.current = undefined;
    assetMoveRequest.current = undefined;
  });

  test('offers to rename and replace the asset', async () => {
    selectedCloudService.current = createMockCloudService({ rename: vi.fn(), replace: vi.fn() });

    await render(EditOptionsButton, { asset });
    await openMenu();

    expect(
      page
        .getByRole('menuitem')
        .elements()
        .map((el) => el.textContent?.trim()),
    ).toEqual(['Rename', 'Replace']);

    await page.getByRole('menuitem', { name: 'Rename Asset' }).click();
    expect(renamingExternalAsset.current).toBe(asset);

    const file = new File(['x'], 'new.png', { type: 'image/png' });

    await pickReplacement(file);

    // The file is only overwritten once the user has seen which one it is
    const dialog = page.getByRole('alertdialog', { name: 'Replace Asset' });

    await expect
      .element(dialog)
      .toMatchTextContent('“\u2068images/photo.png\u2069” will be replaced with this file:');
    await expect.element(dialog.getByRole('listitem')).toMatchTextContent('new.png');
    expect(uploadingExternalAssets.current).toEqual({ files: [] });

    await dialog.getByRole('button', { name: 'Replace' }).click();
    await expect
      .poll(() => uploadingExternalAssets.current)
      .toEqual({ files: [file], originalAsset: asset });
  });

  test('leaves the asset alone when replacing it is cancelled', async () => {
    selectedCloudService.current = createMockCloudService({ replace: vi.fn() });

    await render(EditOptionsButton, { asset });
    await pickReplacement(new File(['x'], 'first.png', { type: 'image/png' }));

    const dialog = page.getByRole('alertdialog', { name: 'Replace Asset' });

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(uploadingExternalAssets.current).toEqual({ files: [] });

    // Another file can be picked afterwards
    await pickReplacement(new File(['x'], 'second.png', { type: 'image/png' }));
    await expect.element(dialog.getByRole('listitem')).toMatchTextContent('second.png');
  });

  test('drops the replacement once another service is selected', async () => {
    const service = createMockCloudService({ replace: vi.fn() });

    selectedCloudService.current = service;

    await render(EditOptionsButton, { asset });
    await pickReplacement(new File(['x'], 'new.png', { type: 'image/png' }));

    const dialog = page.getByRole('alertdialog', { name: 'Replace Asset' });

    await expect.element(dialog).toBeVisible();

    // The file would otherwise be written to the other service, e.g. after going back to it
    selectedCloudService.current = createMockCloudService({ replace: vi.fn() });
    await expect.element(dialog).not.toBeInTheDocument();

    selectedCloudService.current = service;
    await tick();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(uploadingExternalAssets.current).toEqual({ files: [] });
  });

  test('omits the operations the service doesn’t support', async () => {
    selectedCloudService.current = createMockCloudService({ rename: vi.fn() });

    await render(EditOptionsButton, { asset });
    await openMenu();

    expect(
      page
        .getByRole('menuitem')
        .elements()
        .map((el) => el.textContent?.trim()),
    ).toEqual(['Rename']);
  });

  test('disables the items without an asset', async () => {
    selectedCloudService.current = createMockCloudService({ rename: vi.fn(), replace: vi.fn() });

    await render(EditOptionsButton, { asset: undefined });
    await openMenu();

    await expect.element(page.getByRole('menuitem', { name: 'Rename Asset' })).toBeDisabled();
    await expect.element(page.getByRole('menuitem', { name: 'Replace Asset' })).toBeDisabled();
  });

  test('offers to move the selected assets on a service that can delete them', async () => {
    const service = createMockCloudService({ rename: vi.fn(), delete: vi.fn() });
    const other = createMockExternalAsset({ fileName: 'other.png' });

    selectedCloudService.current = service;

    await render(EditOptionsButton, { asset, assets: [asset, other] });
    await openMenu();

    expect(
      page
        .getByRole('menuitem')
        .elements()
        .map((el) => el.textContent?.trim()),
    ).toEqual(['Rename', 'Move']);

    await page.getByRole('menuitem', { name: 'Move Asset' }).click();
    expect(assetMoveRequest.current).toEqual({ externalAssets: [asset, other], service });
    expect(assetMoveRequest.current?.service).toBe(service);
  });

  test('moves the selected asset by default', async () => {
    const service = createMockCloudService({ delete: vi.fn() });

    selectedCloudService.current = service;

    await render(EditOptionsButton, { asset });
    await openMenu();
    await page.getByRole('menuitem', { name: 'Move Asset' }).click();
    expect(assetMoveRequest.current).toEqual({ externalAssets: [asset], service });
  });

  test('disables the Move item without an asset', async () => {
    selectedCloudService.current = createMockCloudService({ delete: vi.fn() });

    await render(EditOptionsButton, { asset: undefined });
    await openMenu();

    await expect.element(page.getByRole('menuitem', { name: 'Move Asset' })).toBeDisabled();
  });

  test('offers nothing without a service', async () => {
    selectedCloudService.current = undefined;

    await render(EditOptionsButton, { asset });
    await openMenu();

    expect(page.getByRole('menuitem').elements()).toHaveLength(0);
  });

  test('disables every item when the Asset Library is read-only', async () => {
    cmsConfig.current = /** @type {any} */ ({ asset_library: { readonly: true } });
    selectedCloudService.current = createMockCloudService({
      delete: vi.fn(),
      rename: vi.fn(),
      replace: vi.fn(),
    });

    await render(EditOptionsButton, { asset });
    await openMenu();

    await expect.element(page.getByRole('menuitem', { name: 'Rename Asset' })).toBeDisabled();
    await expect.element(page.getByRole('menuitem', { name: 'Move Asset' })).toBeDisabled();
    await expect.element(page.getByRole('menuitem', { name: 'Replace Asset' })).toBeDisabled();
  });

  test.each([
    [{ rename: false }, ['Move', 'Replace']],
    [{ move: false }, ['Rename', 'Replace']],
    [{ rename: false, move: false }, ['Replace']],
  ])('omits the items turned off with %o', async (assetLibrary, labels) => {
    cmsConfig.current = /** @type {any} */ ({ asset_library: assetLibrary });
    selectedCloudService.current = createMockCloudService({
      delete: vi.fn(),
      rename: vi.fn(),
      replace: vi.fn(),
    });

    await render(EditOptionsButton, { asset });
    await openMenu();

    expect(
      page
        .getByRole('menuitem')
        .elements()
        .map((el) => el.textContent?.trim()),
    ).toEqual(labels);
    await expect.element(page.getByRole('menuitem', { name: 'Replace Asset' })).toBeEnabled();
  });
});
