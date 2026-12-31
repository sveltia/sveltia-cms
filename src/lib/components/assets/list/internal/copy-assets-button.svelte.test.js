import { sleep } from '@sveltia/utils/misc';
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { getAssetBlob } from '$lib/services/assets/info';
import { createMockAsset, initTestConfig } from '$lib/test/config';

import CopyAssetsButton from './copy-assets-button.svelte';

vi.mock('$lib/services/assets/info', async (importOriginal) => {
  const actual = /** @type {any} */ (await importOriginal());

  return { ...actual, getAssetBlob: vi.fn(actual.getAssetBlob) };
});

const textAsset = createMockAsset({
  name: 'notes.txt',
  file: new File(['Hello'], 'notes.txt', { type: 'text/plain' }),
});

const zipAsset = createMockAsset({
  name: 'archive.zip',
  file: new File(['x'], 'archive.zip', { type: 'application/zip' }),
});

/**
 * Open the copy menu.
 * @returns {Promise<void>}
 */
const openMenu = async () => {
  // Wait for the previous popup to be unmounted
  await expect.poll(() => document.querySelector('dialog.popup')).toBeNull();
  await page.getByRole('button', { name: 'Copy' }).click();
};

describe('CopyAssetsButton', () => {
  /** @type {import('vitest').MockInstance} */
  let writeText;

  beforeAll(async () => {
    await initTestConfig({ site_url: 'https://example.com' });
  });

  beforeEach(() => {
    writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  });

  test('copies the public URL, file path or data of an asset', async () => {
    await render(CopyAssetsButton, { assets: [textAsset] });
    await openMenu();

    await page.getByRole('menuitem', { name: 'Public URL' }).click();
    expect(writeText).toHaveBeenLastCalledWith('https://example.com/uploads/notes.txt');
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('check_circle Success URL copied to clipboard.');

    await openMenu();
    await page.getByRole('menuitem', { name: 'File Path' }).click();
    expect(writeText).toHaveBeenLastCalledWith('/static/uploads/notes.txt');

    await openMenu();
    await page.getByRole('menuitem', { name: 'File Data' }).click();
    await vi.waitFor(() => expect(writeText).toHaveBeenLastCalledWith('Hello'));
  });

  test('copies the URLs and paths of multiple assets', async () => {
    await render(CopyAssetsButton, { assets: [textAsset, zipAsset] });
    await openMenu();

    // Only a single file’s data can be copied
    await expect.element(page.getByRole('menuitem', { name: 'File Data' })).toBeDisabled();

    await page.getByRole('menuitem', { name: 'Public URLs' }).click();
    expect(writeText).toHaveBeenLastCalledWith(
      'https://example.com/uploads/notes.txt\nhttps://example.com/uploads/archive.zip',
    );
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('check_circle Success 2 URLs copied to clipboard.');
    // No file is downloaded to copy several of them
    expect(getAssetBlob).not.toHaveBeenCalled();
  });

  test('reports the number of URLs copied, as not every asset has one', async () => {
    // A file stored next to an entry has no public URL
    const relativeAsset = createMockAsset({
      name: 'hero.png',
      asset: { folder: { ...textAsset.folder, entryRelative: true } },
    });

    await render(CopyAssetsButton, { assets: [textAsset, relativeAsset] });
    await openMenu();
    await page.getByRole('menuitem', { name: 'Public URLs' }).click();

    expect(writeText).toHaveBeenLastCalledWith('https://example.com/uploads/notes.txt');
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('check_circle Success URL copied to clipboard.');
  });

  test('can’t copy the data of a binary file', async () => {
    await render(CopyAssetsButton, { assets: [zipAsset] });
    await openMenu();

    await expect.element(page.getByRole('menuitem', { name: 'File Data' })).toBeDisabled();
  });

  test('copies the image data as a PNG', async () => {
    const write = vi.spyOn(navigator.clipboard, 'write').mockResolvedValue();
    const canvas = new OffscreenCanvas(4, 3);

    canvas.getContext('2d');

    const jpegAsset = createMockAsset({
      name: 'photo.jpg',
      file: new File([await canvas.convertToBlob({ type: 'image/jpeg' })], 'photo.jpg', {
        type: 'image/jpeg',
      }),
    });

    try {
      await render(CopyAssetsButton, { assets: [jpegAsset] });
      await openMenu();
      await page.getByRole('menuitem', { name: 'File Data' }).click();
      await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());

      const [items] = write.mock.calls[0];

      expect(items[0].types).toEqual(['image/png']);

      // A PNG is copied as is
      const pngAsset = createMockAsset({
        name: 'photo.png',
        file: new File([await canvas.convertToBlob({ type: 'image/png' })], 'photo.png', {
          type: 'image/png',
        }),
      });

      await render(CopyAssetsButton, { assets: [pngAsset] });
      await page.getByRole('button', { name: 'Copy' }).nth(1).click();
      await page.getByRole('menuitem', { name: 'File Data' }).click();
      await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    } finally {
      write.mockRestore();
    }
  });

  test('is disabled without assets', async () => {
    await render(CopyAssetsButton, {});
    await expect.element(page.getByRole('button', { name: 'Copy' })).toBeDisabled();
  });

  test('ignores the data of an asset focused earlier that arrives late', async () => {
    const { promise, resolve } = /** @type {PromiseWithResolvers<Blob>} */ (
      Promise.withResolvers()
    );

    vi.mocked(getAssetBlob).mockReturnValueOnce(promise);

    const { rerender } = await render(CopyAssetsButton, { assets: [textAsset] });

    await rerender({ assets: [zipAsset] });
    resolve(new Blob(['Hello'], { type: 'text/plain' }));
    await sleep(50);
    await openMenu();
    await expect.element(page.getByRole('menuitem', { name: 'File Data' })).toBeDisabled();
    await page.getByRole('menuitem', { name: 'Public URL' }).click();
    expect(writeText).toHaveBeenLastCalledWith('https://example.com/uploads/archive.zip');
  });

  test('can’t copy the data of an asset focused earlier while another is looked up', async () => {
    const { rerender } = await render(CopyAssetsButton, { assets: [textAsset] });

    await openMenu();
    await expect.element(page.getByRole('menuitem', { name: 'File Data' })).toBeEnabled();
    await userEvent.keyboard('{Escape}');

    const { promise, resolve } = /** @type {PromiseWithResolvers<Blob>} */ (
      Promise.withResolvers()
    );

    vi.mocked(getAssetBlob).mockReturnValueOnce(promise);
    await rerender({ assets: [createMockAsset({ name: 'other.txt', file: textAsset.file })] });
    await openMenu();
    await expect.element(page.getByRole('menuitem', { name: 'File Data' })).toBeDisabled();
    // The URL doesn’t need the file
    await expect.element(page.getByRole('menuitem', { name: 'Public URL' })).toBeEnabled();

    resolve(new Blob(['Hello'], { type: 'text/plain' }));
    await expect.element(page.getByRole('menuitem', { name: 'File Data' })).toBeEnabled();
  });

  test('can’t copy the data of a file that can’t be downloaded', async () => {
    // The test backend can’t download a file that isn’t held in memory
    await render(CopyAssetsButton, { assets: [createMockAsset({ name: 'lost.txt' })] });
    await openMenu();

    await expect.element(page.getByRole('menuitem', { name: 'Public URL' })).toBeEnabled();
    await expect.element(page.getByRole('menuitem', { name: 'File Data' })).toBeDisabled();
  });
});
