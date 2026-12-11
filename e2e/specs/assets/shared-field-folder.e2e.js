import { createPNG } from '../../fixtures/files.js';
import { BASE_CONFIG, expect, test } from '../../fixtures/test.js';
import { getEditor, getField } from '../../fixtures/ui.js';

/**
 * An Image field whose own media folder is the same directory as the global one, with a public
 * folder relative to the entry, written as a path relative to the entry or to the repository root.
 * @see https://github.com/sveltia/sveltia-cms/issues/1239
 */
[
  {
    label: 'a relative field media folder',
    mediaFolder: '../media/images',
    publicFolder: '../media/images',
  },
  {
    label: 'an absolute field media folder',
    mediaFolder: '/src/content/media/images',
    publicFolder: '../media/images',
  },
  {
    label: 'a relative field media folder and entries in folders of their own',
    path: '{{slug}}/index',
    mediaFolder: '../../media/images',
    publicFolder: '../../media/images',
  },
].forEach(({ label, path, mediaFolder, publicFolder }) => {
  test.describe(`with ${label}`, () => {
    test.use({
      config: {
        ...BASE_CONFIG,
        media_folder: 'src/content/media/images',
        public_folder: '/src/content/media/images',
        collections: [
          {
            name: 'artworks',
            label: 'Artworks',
            folder: 'src/content/artworks',
            ...(path ? { path } : {}),
            create: true,
            fields: [
              { name: 'title', label: 'Title' },
              {
                name: 'image',
                label: 'Image',
                widget: 'image',
                media_folder: mediaFolder,
                public_folder: publicFolder,
              },
            ],
          },
        ],
      },
    });

    const entryPath = `src/content/artworks/sunset${path ? '/index' : ''}.md`;

    ['Field Assets', 'Global Assets'].forEach((location) => {
      test(`saves the field’s public path of an image picked in ${location}`, async ({
        cms,
        page,
      }) => {
        await cms.open();
        await cms.seed({
          'src/content/media/images/photo.png': createPNG({ color: [200, 100, 50] }),
        });
        await cms.signIn();
        await page.getByRole('button', { name: 'Create New Entry' }).first().click();

        const editor = getEditor(page);
        const image = getField(editor, 'Image', { exact: true });

        await editor.getByRole('textbox', { name: 'Title' }).fill('Sunset');
        await image.getByRole('button', { name: 'Browse' }).click();

        const dialog = page.getByRole('dialog', { name: 'Select Image' });

        await dialog.getByRole('option', { name: location }).click();
        await dialog
          .getByRole('listbox', { name: 'Available Images' })
          .getByRole('option', { name: 'photo.png' })
          .click();
        await dialog.getByRole('button', { name: 'Insert' }).click();
        await expect(dialog).toBeHidden();

        // The image is found before the entry is saved
        const thumbnail = image.locator('img');

        await expect(thumbnail).toBeVisible();
        await expect.poll(() => thumbnail.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);

        await editor.getByRole('button', { name: 'Save' }).click();

        await expect
          .poll(async () => (await cms.readRepo())[entryPath])
          .toBe(`---\ntitle: Sunset\nimage: ${publicFolder}/photo.png\n---\n`);
      });
    });
  });
});
