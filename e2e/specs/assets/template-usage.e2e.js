import { MEDIA_CONFIG, MEDIA_FILES } from '../../fixtures/configs/media.js';
import { expect, test } from '../../fixtures/test.js';
import { listedAssets, openFolder } from '../../fixtures/ui.js';

test.use({ config: MEDIA_CONFIG });

test('counts an asset used by an entry template only as used', async ({ cms, page }) => {
  await cms.open();
  await cms.seed({
    ...MEDIA_FILES,
    '.sveltia/templates/notes/trip.json': JSON.stringify({
      label: 'Trip',
      content: { _default: { cover: '/uploads/ocean.png' } },
    }),
  });
  await cms.signIn();
  await page.getByRole('radio', { name: 'Assets' }).click();
  await openFolder(page, /Global Assets/);

  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Type', exact: true }),
    page.getByRole('menuitemcheckbox', { name: 'Not Used in Entries' }),
  );
  // Neither the image an entry uses nor the one the template does is offered for deletion
  await expect.poll(() => listedAssets(page)).toEqual(['forest.png', 'guide.txt']);

  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Type', exact: true }),
    page.getByRole('menuitemcheckbox', { name: 'Not Used in Entries' }),
  );
  await page.getByRole('row', { name: 'ocean.png' }).click();
  await page.getByRole('link', { name: /Notes.*Trip.*\(template\)/ }).click();

  await expect(page).toHaveURL(/#\/collections\/notes\/new\?_template=trip$/);
});
