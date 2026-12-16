import { MEDIA_CONFIG, MEDIA_FILES } from '../../fixtures/configs/media.js';
import { createPNG } from '../../fixtures/files.js';
import { expect, test } from '../../fixtures/test.js';
import { chooseFiles, getEditor, openCollection, openFolder } from '../../fixtures/ui.js';

test.use({ config: { ...MEDIA_CONFIG, asset_library: { readonly: true } } });

test.beforeEach(async ({ cms }) => {
  await cms.open();
  await cms.seed(MEDIA_FILES);
  await cms.signIn();
});

test('shows the assets for reference only', async ({ cms, page }) => {
  await page.getByRole('radio', { name: 'Assets' }).click();
  await openFolder(page, /Global Assets/);
  await page.getByRole('row', { name: 'forest.png' }).click();

  await expect(page.getByRole('status').filter({ hasText: 'read-only' })).toHaveText(
    /The Asset Library is read-only\. You can view assets but cannot make any changes\./,
  );
  await expect(page.getByRole('button', { name: 'Upload New Assets' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'New Folder' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Delete Selected Asset' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Download' })).toBeEnabled();

  await cms.openPopup(
    page.getByRole('button', { name: 'Show Edit Options' }),
    page.getByRole('menuitem', { name: 'Rename Asset' }),
  );
  await expect(page.getByRole('menuitem', { name: 'Rename Asset' })).toBeDisabled();
  await expect(page.getByRole('menuitem', { name: 'Move Asset' })).toBeDisabled();
  await expect(page.getByRole('menuitem', { name: 'Replace Asset' })).toBeDisabled();
});

test('still uploads an image with an entry', async ({ cms, page }) => {
  const kite = createPNG({ color: [255, 255, 0] });

  await openCollection(page, 'Projects');
  await page.getByRole('row', { name: 'Bridge' }).click();

  const editor = getEditor(page);

  await editor.getByRole('button', { name: 'Replace Image' }).click();

  const dialog = page.getByRole('dialog', { name: 'Select Image' });

  await chooseFiles(dialog.getByRole('button', { name: 'Upload' }), {
    name: 'kite.png',
    mimeType: 'image/png',
    buffer: kite,
  });
  await expect(dialog.getByRole('option', { name: 'kite.png' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await dialog.getByRole('button', { name: 'Insert' }).click();
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(async () => (await cms.readRepo())['content/projects/bridge.md'])
    .toContain('image: /projects/kite.png');
  expect(await cms.readRepoFile('static/projects/kite.png')).toEqual(kite);
});
