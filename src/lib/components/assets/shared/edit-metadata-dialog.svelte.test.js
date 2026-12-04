import { describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { AssetMetadataForm } from '$lib/services/assets/data/metadata-form.svelte';
import { createMockImageFile } from '$lib/test/config';

import EditMetadataDialog from './edit-metadata-dialog.svelte';

vi.mock('$lib/services/assets/tags', async (importOriginal) => ({
  ...(await importOriginal()),
  getAssetTagChoices: vi.fn(() => ({ options: [], restricted: true })),
}));

describe('EditMetadataDialog', () => {
  /**
   * Create the values of the dialog.
   * @returns {AssetMetadataForm} Form.
   */
  const createForm = () =>
    new AssetMetadataForm({
      metadata: { credit: 'Photo by Jane', alt: { en: 'A barn' } },
      fields: [{ name: 'year', label: 'Year', widget: 'number', i18n: false, options: [] }],
      locales: ['en', 'ja'],
    });

  test('shows the values of the form, and saves them once edited', async () => {
    const onSave = vi.fn(() => true);

    await render(EditMetadataDialog, { open: true, form: createForm(), onSave });

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });
    const save = dialog.getByRole('button', { name: 'Save' });

    await expect
      .element(dialog.getByRole('textbox', { name: 'Credit' }))
      .toHaveValue('Photo by Jane');
    await expect
      .element(dialog.getByRole('textbox', { name: 'Alternative Text (\u2068English\u2069)' }))
      .toHaveValue('A barn');
    await expect.element(save).toBeDisabled();

    await dialog.getByRole('textbox', { name: 'Year' }).fill('1902');
    await save.click();

    await vi.waitFor(() =>
      expect(onSave).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ credit: 'Photo by Jane', fields: { year: 1902 } }),
      ),
    );
    await expect.element(dialog).not.toBeInTheDocument();
  });

  test('sets the focal point of an image, after the tags', async () => {
    const onSave = vi.fn(() => true);
    const form = createForm();

    form.imageSrc = URL.createObjectURL(await createMockImageFile());

    const { container } = await render(EditMetadataDialog, { open: true, form, onSave });
    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });
    const slider = dialog.getByRole('slider', { name: 'Focal Point' });

    await expect.element(slider).toBeVisible();

    const labels = [...container.ownerDocument.querySelectorAll('.field > .label')].map((label) =>
      label.textContent?.trim(),
    );

    // After the tags, before the credit
    expect(labels.slice(labels.indexOf('Tags'), labels.indexOf('Credit') + 1)).toEqual([
      'Tags',
      'Focal Point',
      'Credit',
    ]);

    /** @type {HTMLElement} */ (slider.element()).focus();
    await userEvent.keyboard('{End}');
    await dialog.getByRole('button', { name: 'Save' }).click();

    await vi.waitFor(() =>
      expect(onSave).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ focus: { x: 100, y: 50 } }),
      ),
    );
  });

  test('leaves out the focal point of an image the browser can’t show', async () => {
    const form = createForm();

    // Like a TIFF image, which Chromium can’t decode
    form.imageSrc = URL.createObjectURL(new Blob(['not an image'], { type: 'image/tiff' }));
    await render(EditMetadataDialog, { open: true, form, onSave: vi.fn() });

    await expect.element(page.getByRole('dialog', { name: 'Edit Metadata' })).toBeVisible();
    await expect.poll(() => form.imageSrc).toBe(undefined);
    expect(page.getByRole('slider').elements()).toHaveLength(0);
    expect(page.getByText('Focal Point').elements()).toHaveLength(0);
  });

  test('offers no focal point for a file that isn’t an image', async () => {
    await render(EditMetadataDialog, { open: true, form: createForm(), onSave: vi.fn() });

    await expect.element(page.getByRole('dialog', { name: 'Edit Metadata' })).toBeVisible();
    expect(page.getByRole('slider').elements()).toHaveLength(0);
  });

  test('opens again with the edited values when saving fails', async () => {
    const onSave = vi.fn(async () => false);
    const form = createForm();

    await render(EditMetadataDialog, { open: true, form, okLabel: 'Apply', onSave });

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });
    const credit = dialog.getByRole('textbox', { name: 'Credit' });

    await credit.fill('Photo by Joe');
    await dialog.getByRole('button', { name: 'Apply' }).click();

    await vi.waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    await expect.element(credit).toHaveValue('Photo by Joe');
    expect(form.credit).toBe('Photo by Joe');
  });
});
