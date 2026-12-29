import { MEDIA_CONFIG, MEDIA_FILES } from '../../fixtures/configs/media.js';
import { createPNG } from '../../fixtures/files.js';
import { expect, test } from '../../fixtures/test.js';
import { chooseFiles, listedAssets, openFolder } from '../../fixtures/ui.js';

test.use({ config: { ...MEDIA_CONFIG, asset_library: { rename: false, move: false } } });

test.beforeEach(async ({ cms, page }) => {
  await cms.open();
  await cms.seed(MEDIA_FILES);
  await cms.signIn();
  await page.getByRole('radio', { name: 'Assets' }).click();
  await openFolder(page, /Global Assets/);
  await page.getByRole('row', { name: 'forest.png' }).click();
});

test('doesn’t offer to rename or move an asset', async ({ cms, page }) => {
  await cms.openPopup(
    page.getByRole('button', { name: 'Show Edit Options' }),
    page.getByRole('menuitem', { name: 'Replace Asset' }),
  );

  await expect(page.getByRole('menuitem', { name: 'Replace Asset' })).toBeEnabled();
  await expect(page.getByRole('menuitem', { name: 'Rename Asset' })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Move Asset' })).toHaveCount(0);
});

test('keeps the path of a replaced asset', async ({ cms, page }) => {
  const newForest = createPNG({ color: [0, 200, 0] });

  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Show Edit Options' }),
    page.getByRole('menuitem', { name: 'Replace Asset' }),
  );
  await chooseFiles(
    page.getByRole('dialog', { name: /Replace.*forest\.png/ }).getByRole('button', {
      name: /Choose File/,
    }),
    { name: 'new-forest.png', mimeType: 'image/png', buffer: newForest },
  );
  await page
    .getByRole('alertdialog', { name: 'Replace Asset' })
    .getByRole('button', { name: 'Replace' })
    .click();

  await expect.poll(() => cms.readRepoFile('static/uploads/forest.png')).toEqual(newForest);
  expect(await cms.readRepoFile('static/uploads/new-forest.png')).toBeUndefined();
  expect(await listedAssets(page)).toEqual(['forest.png', 'guide.txt', 'ocean.png', 'sunset.png']);
});
