import { MEDIA_CONFIG, MEDIA_FILES } from '../../fixtures/configs/media.js';
import { expect, test } from '../../fixtures/test.js';
import { getEditor, openCollection, openFolder } from '../../fixtures/ui.js';

/**
 * @import { CMS } from '../../fixtures/test.js';
 */

// Chromium plays a test pattern as the video of a fake camera, and allows the CMS to use it. The
// launch options apply to a whole file, so these tests have their own
test.use({
  config: MEDIA_CONFIG,
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
});

/**
 * Get the paths of the photos in the repository.
 * @param {CMS} cms CMS.
 * @returns {Promise<string[]>} Paths, with the date and time replaced.
 */
const getPhotoPaths = async (cms) =>
  Object.keys(await cms.readRepo())
    .filter((path) => path.includes('photo-'))
    .map((path) => path.replace(/\d{8}-\d{6}/, '*'));

test('resizes a photo and inserts it into an entry', async ({ cms, page }) => {
  await cms.start(MEDIA_FILES);
  await openCollection(page, 'Projects');
  await page.getByRole('row', { name: 'Bridge' }).click();

  const editor = getEditor(page);

  await editor.getByRole('button', { name: 'Replace Image' }).click();

  const picker = page.getByRole('dialog', { name: 'Select Image' });

  await picker.getByRole('option', { name: 'Camera' }).click();
  await expect(picker.getByLabel('Live Camera')).toBeVisible();
  await picker.getByRole('button', { name: 'Take Photo' }).click();
  await picker.getByRole('button', { name: 'Edit Image' }).click();

  const dialog = page.getByRole('dialog', { name: /^Edit .*photo-/ });
  const width = dialog.getByRole('textbox', { name: 'Width' });

  await width.fill('320');
  await width.press('Enter');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await picker.getByRole('button', { name: 'Done' }).click();
  await picker.getByRole('button', { name: 'Insert' }).click();
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect.poll(() => getPhotoPaths(cms)).toEqual(['static/projects/photo-*.jpg']);
});

test('uploads a photo to the Asset Library', async ({ cms, page }) => {
  await cms.start(MEDIA_FILES);
  await page.getByRole('radio', { name: 'Assets' }).click();
  await openFolder(page, /Global Assets/);
  await page.getByRole('button', { name: 'New Image' }).click();

  const dialog = page.getByRole('dialog', { name: 'Create Image' });

  await dialog.getByRole('option', { name: 'Camera' }).click();
  await dialog.getByRole('button', { name: 'Take Photo' }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await page
    .getByRole('alertdialog', { name: 'Upload New Assets' })
    .getByRole('button', { name: 'Upload' })
    .click();

  await expect.poll(() => getPhotoPaths(cms)).toEqual(['static/uploads/photo-*.jpg']);
});
