import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { canEditAssetMetadata, saveAssetMetadata } from '$lib/services/assets/data/metadata';
import { getFocalPointImageURL } from '$lib/services/assets/focal-point-image';
import { createMockAsset, createMockImageFile } from '$lib/test/config';

import EditMetadataButton from './edit-metadata-button.svelte';

vi.mock('$lib/services/assets/data/commit', () => ({
  runAssetCommit: vi.fn(async (/** @type {() => Promise<any>} */ action) => {
    await action();

    return { ok: true, cancelled: false, result: undefined, error: undefined };
  }),
}));

vi.mock('$lib/services/assets/focal-point-image', () => ({
  getFocalPointImageURL: vi.fn(async () => undefined),
}));

vi.mock('$lib/services/assets/data/metadata', () => ({
  canEditAssetMetadata: vi.fn(() => false),
  getAssetMetadataLocales: vi.fn(() => ['_default']),
  saveAssetMetadata: vi.fn(),
}));

describe('EditMetadataButton', () => {
  const asset = createMockAsset({ name: 'barn.jpg' });

  test('is hidden when the metadata can’t be edited', async () => {
    const { container } = await render(EditMetadataButton, { asset });

    expect(container.querySelector('button')).toBeNull();
  });

  test('opens the Edit Metadata dialog, and commits the values', async () => {
    vi.mocked(canEditAssetMetadata).mockReturnValue(true);

    await render(EditMetadataButton, { asset });
    await page.getByRole('button', { name: 'Edit Metadata' }).click();

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });

    await dialog.getByRole('textbox', { name: 'Credit' }).fill('Photo by Jane');
    await dialog.getByRole('button', { name: 'Save' }).click();

    await vi.waitFor(() =>
      expect(saveAssetMetadata).toHaveBeenCalledExactlyOnceWith(
        asset,
        expect.objectContaining({ credit: 'Photo by Jane' }),
      ),
    );
  });

  test('shows an image to set its focal point on', async () => {
    vi.mocked(canEditAssetMetadata).mockReturnValue(true);
    vi.mocked(getFocalPointImageURL).mockResolvedValueOnce(
      URL.createObjectURL(await createMockImageFile()),
    );

    await render(EditMetadataButton, { asset });
    await page.getByRole('button', { name: 'Edit Metadata' }).click();

    await expect
      .element(
        page.getByRole('dialog', { name: 'Edit Metadata' }).getByRole('slider', {
          name: 'Focal Point',
        }),
      )
      .toBeVisible();
    expect(getFocalPointImageURL).toHaveBeenCalledWith({ asset });
  });
});
