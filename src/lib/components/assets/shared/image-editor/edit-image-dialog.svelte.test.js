import { describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { loadEditableImage, renderEditedImage } from '$lib/services/assets/image-editor/file';
import { createMockImageFile } from '$lib/test/config';
import { getShownToastText, waitForToastsToHide } from '$lib/test/toast';

import EditImageDialog from './edit-image-dialog.svelte';

vi.mock('$lib/services/assets/image-editor/file', { spy: true });

const dialog = page.getByRole('dialog', { name: 'Edit \u2068photo.png\u2069' });
const widthInput = dialog.getByRole('textbox', { name: 'Width' });
const saveButton = dialog.getByRole('button', { name: 'Save' });
const zoomSlider = dialog.getByRole('slider', { name: 'Zoom' });

/**
 * Render the dialog with an image.
 * @param {Record<string, any>} [overrides] Props to override.
 * @returns {Promise<any>} Props.
 */
const renderDialog = async (overrides = {}) => {
  const props = $state({
    open: true,
    blob: await createMockImageFile({ width: 2000, height: 1000 }),
    name: 'photo.png',
    onSave: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  });

  await render(EditImageDialog, props);

  return props;
};

/**
 * Enter the width of the image.
 * @param {string} width Width.
 */
const enterWidth = async (width) => {
  await widthInput.fill(width);
  await userEvent.tab();
};

describe('EditImageDialog', () => {
  test('gives the edited image', async () => {
    const props = await renderDialog();

    await expect.element(widthInput).toHaveValue('2000');
    await expect.element(saveButton).toBeDisabled();
    await enterWidth('500');
    await saveButton.click();
    await vi.waitFor(() => expect(props.onSave).toHaveBeenCalledOnce());

    const [file, edit] = props.onSave.mock.calls[0];
    const bitmap = await createImageBitmap(file);

    expect(file.name).toBe('photo.png');
    expect(file.type).toBe('image/png');
    expect([bitmap.width, bitmap.height]).toEqual([500, 1000]);
    expect(edit).toEqual({
      size: { width: 2000, height: 1000 },
      region: { x: 0, y: 0, width: 500, height: 1000, angle: 0 },
    });
    expect(props.onClose).toHaveBeenCalledOnce();
    expect(props.open).toBe(false);

    // The changes are kept for a retry
    props.open = true;
    await expect.element(widthInput).toHaveValue('500');

    // Another image starts afresh
    props.blob = await createMockImageFile({ width: 300, height: 200 });
    await expect.element(widthInput).toHaveValue('300');
    await expect.element(saveButton).toBeDisabled();
  });

  test('takes the size being typed when saving with the keyboard', async () => {
    const props = await renderDialog();

    await enterWidth('500');
    // The dialog only takes keyboard shortcuts once it’s open
    await expect
      .poll(() => document.querySelector('dialog')?.classList.contains('active'))
      .toBe(true);
    await widthInput.fill('400');
    await userEvent.keyboard('{ControlOrMeta>}s{/ControlOrMeta}');
    await vi.waitFor(() => expect(props.onSave).toHaveBeenCalledOnce());
    expect((await createImageBitmap(props.onSave.mock.calls[0][0])).width).toBe(400);
  });

  test('gives nothing when it’s cancelled', async () => {
    const props = await renderDialog({ onClose: undefined });

    await enterWidth('500');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.poll(() => page.getByRole('dialog').elements().length).toBe(0);
    expect(props.onSave).not.toHaveBeenCalled();
  });

  test('zooms the image', async () => {
    const fitButton = dialog.getByRole('button', { name: 'Fit to Screen' });

    await renderDialog();
    await expect.element(fitButton).toBeDisabled();

    const min = zoomSlider.element().getAttribute('aria-valuemin');

    await expect.element(zoomSlider).toHaveAttribute('aria-valuenow', min);
    await expect.element(zoomSlider).toHaveAttribute('aria-valuemax', '400');

    /** @type {HTMLElement} */ (zoomSlider.element()).focus();
    await userEvent.keyboard('{End}');
    await expect.element(zoomSlider).toHaveAttribute('aria-valuenow', '400');
    await fitButton.click();
    await expect.element(zoomSlider).toHaveAttribute('aria-valuenow', min);
    await expect.element(fitButton).toBeDisabled();

    /** @type {HTMLElement} */ (zoomSlider.element()).focus();
    await userEvent.keyboard('{End}{Home}');
    await expect.element(zoomSlider).toHaveAttribute('aria-valuenow', min);
  });

  test('tells the user if the image can’t be edited', async () => {
    const props = await renderDialog({ blob: new File(['broken'], 'photo.png') });

    await expect
      .element(dialog.getByRole('alert'))
      .toMatchTextContent(/This image can’t be edited\./);
    await expect.element(saveButton).toBeDisabled();

    props.blob = undefined;
    await expect.poll(() => page.getByRole('alert').elements().length).toBe(1);
  });

  test('drops an image loaded after another one has been given', async () => {
    const { promise, resolve } = /** @type {PromiseWithResolvers<any>} */ (Promise.withResolvers());
    const revoke = vi.spyOn(URL, 'revokeObjectURL');

    vi.mocked(loadEditableImage).mockReturnValueOnce(promise);

    const props = await renderDialog();

    props.blob = await createMockImageFile({ width: 300, height: 200 });
    await expect.element(widthInput).toHaveValue('300');
    resolve({ url: 'blob:late', width: 10, height: 10 });
    await vi.waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:late'));
    await expect.element(widthInput).toHaveValue('300');
    revoke.mockRestore();
  });

  test('stays open if the image can’t be created', async () => {
    const props = await renderDialog();

    vi.mocked(renderEditedImage).mockRejectedValueOnce(new Error('failed'));
    await enterWidth('500');
    await saveButton.click();
    await expect
      .poll(() => getShownToastText('error'))
      .toBe('error Error Couldn’t create the edited image.');
    expect(props.open).toBe(true);
    expect(props.onSave).not.toHaveBeenCalled();
    await expect.element(widthInput).toHaveValue('500');
    await waitForToastsToHide();
  }, 15000);

  test('gives nothing if it’s closed while the image is being created', async () => {
    const { promise, resolve } = /** @type {PromiseWithResolvers<any>} */ (Promise.withResolvers());
    const props = await renderDialog();

    vi.mocked(renderEditedImage).mockReturnValueOnce(promise);
    await enterWidth('500');
    await saveButton.click();
    props.open = false;
    await expect.poll(() => page.getByRole('dialog').elements().length).toBe(0);
    resolve(new File([], 'photo.png'));
    await promise;
    expect(props.onSave).not.toHaveBeenCalled();
  });
});
