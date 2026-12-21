import { MEDIA_CONFIG, MEDIA_FILES } from '../../fixtures/configs/media.js';
import { expect, test } from '../../fixtures/test.js';
import { getEditor, openCollection, openFolder } from '../../fixtures/ui.js';

/**
 * @import { Locator } from '@playwright/test';
 * @import { CMS } from '../../fixtures/test.js';
 */

/**
 * Generate a QR code in the given dialog, and proceed.
 * @param {Locator} dialog Dialog.
 * @param {string} format Image format.
 */
const createQRCode = async (dialog, format) => {
  await dialog.getByRole('option', { name: 'QR Code' }).click();
  await dialog.getByRole('textbox', { name: /QR code/ }).fill('https://example.com');
  await dialog.getByRole('radio', { name: format }).click();
  await dialog.getByRole('button', { name: 'Generate' }).click();
  await expect(dialog.getByRole('img', { name: 'QR Code Preview' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Done' }).click();
};

/**
 * Get the paths of the QR codes in the repository.
 * @param {CMS} cms CMS.
 * @returns {Promise<string[]>} Paths, with the date and time replaced.
 */
const getQRCodePaths = async (cms) =>
  Object.keys(await cms.readRepo())
    .filter((path) => path.includes('qr-code-'))
    .map((path) => path.replace(/\d{8}-\d{6}/, '*'));

test.describe('with the default options', () => {
  test.use({ config: MEDIA_CONFIG });

  test('uploads a new QR code to the Asset Library', async ({ cms, page }) => {
    await cms.start(MEDIA_FILES);
    await page.getByRole('radio', { name: 'Assets' }).click();
    await openFolder(page, /Global Assets/);
    await page.getByRole('button', { name: 'New Image' }).click();
    await createQRCode(page.getByRole('dialog', { name: 'Create Image' }), 'PNG');
    await page
      .getByRole('alertdialog', { name: 'Upload New Assets' })
      .getByRole('button', { name: 'Upload' })
      .click();

    await expect.poll(() => getQRCodePaths(cms)).toEqual(['static/uploads/qr-code-*.png']);
  });

  test('keeps the dialog open when a phone is rotated', async ({ cms, page }) => {
    await cms.start(MEDIA_FILES);
    await page.getByRole('radio', { name: 'Assets' }).click();
    await openFolder(page, /Global Assets/);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'New Image' }).click();

    const dialog = page.getByRole('dialog', { name: 'Create Image' });

    await dialog.getByRole('combobox', { name: 'Creation Methods' }).click();
    await page.getByRole('option', { name: 'QR Code' }).click();
    await dialog.getByRole('textbox', { name: /QR code/ }).fill('https://example.com');
    await dialog.getByRole('button', { name: 'Generate' }).click();
    await expect(dialog.getByRole('img', { name: 'QR Code Preview' })).toBeVisible();

    await page.setViewportSize({ width: 844, height: 390 });
    // The list of the methods is no longer a drop-down list
    await expect(dialog.getByRole('listbox', { name: 'Creation Methods' })).toBeVisible();
    await expect(dialog.getByRole('img', { name: 'QR Code Preview' })).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: /QR code/ })).toHaveValue(
      'https://example.com',
    );
  });

  test('inserts a new QR code into an entry', async ({ cms, page }) => {
    await cms.start(MEDIA_FILES);
    await openCollection(page, 'Projects');
    await page.getByRole('row', { name: 'Bridge' }).click();

    const editor = getEditor(page);

    await editor.getByRole('button', { name: 'Replace Image' }).click();

    const picker = page.getByRole('dialog', { name: 'Select Image' });

    await createQRCode(picker, 'SVG');
    await picker.getByRole('button', { name: 'Insert' }).click();
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect.poll(() => getQRCodePaths(cms)).toEqual(['static/projects/qr-code-*.svg']);
  });
});

test.describe('with image creation turned off', () => {
  test.use({ config: { ...MEDIA_CONFIG, media_libraries: { image_creation: false } } });

  test('offers no way to create an image', async ({ cms, page }) => {
    await cms.start(MEDIA_FILES);
    await page.getByRole('radio', { name: 'Assets' }).click();
    await openFolder(page, /Global Assets/);
    await expect(page.getByRole('button', { name: 'Upload New Assets' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'New Image' })).toHaveCount(0);

    await page.getByRole('radio', { name: 'Contents' }).click();
    await openCollection(page, 'Projects');
    await page.getByRole('row', { name: 'Bridge' }).click();
    await getEditor(page).getByRole('button', { name: 'Replace Image' }).click();

    const picker = page.getByRole('dialog', { name: 'Select Image' });

    await expect(picker.getByRole('option', { name: 'Enter URL' })).toBeVisible();
    await expect(picker.getByRole('option', { name: 'QR Code' })).toHaveCount(0);
  });
});
