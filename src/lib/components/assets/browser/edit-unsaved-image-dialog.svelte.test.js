import { beforeAll, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { imageToolsChunk } from '$lib/services/assets/image-tools-loader';
import { createMockAsset, createMockImageFile } from '$lib/test/config';

import EditUnsavedImageDialog from './edit-unsaved-image-dialog.svelte';

describe('EditUnsavedImageDialog', () => {
  // Load the chunk up front, so the parts in it are there as soon as they’re needed
  beforeAll(async () => {
    await imageToolsChunk.load();
  }, 30000);

  test('edits one image at a time until it’s listed', async () => {
    const { promise, resolve } = /** @type {PromiseWithResolvers<void>} */ (
      Promise.withResolvers()
    );

    const onSave = vi.fn(() => promise);
    const { component } = await render(EditUnsavedImageDialog, { onSave });

    const asset = createMockAsset({
      name: 'photo.png',
      file: await createMockImageFile({ width: 200, height: 100 }),
    });

    const another = createMockAsset({ name: 'another.png', file: await createMockImageFile() });

    expect(component.isBusy()).toBe(false);
    component.edit(asset);
    expect(component.isBusy()).toBe(true);
    await page.getByRole('textbox', { name: 'Width' }).fill('50');
    await userEvent.tab();
    await page.getByRole('button', { name: 'Save' }).click();
    await vi.waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    expect(onSave).toHaveBeenCalledWith(asset, expect.any(File), {
      size: { width: 200, height: 100 },
      region: { x: 0, y: 0, width: 50, height: 100, angle: 0 },
    });
    await expect.poll(() => page.getByRole('dialog').elements().length).toBe(0);

    // The edited image has yet to be listed
    component.edit(another);
    expect(component.isBusy()).toBe(true);
    expect(page.getByRole('dialog').elements()).toHaveLength(0);

    resolve();
    await expect.poll(() => component.isBusy()).toBe(false);
    component.edit(another);
    await expect
      .element(page.getByRole('dialog', { name: 'Edit \u2068another.png\u2069' }))
      .toBeInTheDocument();

    component.close();
    await expect.poll(() => component.isBusy()).toBe(false);
    expect(onSave).toHaveBeenCalledOnce();
  });
});
