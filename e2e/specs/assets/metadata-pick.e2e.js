import { createPNG } from '../../fixtures/files.js';
import { expect, test } from '../../fixtures/test.js';
import { getEditor, openEntry } from '../../fixtures/ui.js';

/**
 * Blog whose posts have a hero image with its alternative text and credit, like a figure.
 */
const CONFIG = {
  backend: { name: 'test-repo' },
  media_folder: 'static/images',
  public_folder: '/images',
  collections: [
    {
      name: 'posts',
      label: 'Posts',
      label_singular: 'Post',
      folder: 'content/posts',
      create: true,
      fields: [
        { name: 'title', label: 'Title' },
        {
          name: 'hero',
          label: 'Hero',
          widget: 'object',
          fields: [
            { name: 'image', label: 'Image', widget: 'image', required: false },
            { name: 'alt', label: 'Alt', required: false },
            { name: 'credit', label: 'Credit', required: false },
          ],
        },
      ],
    },
  ],
};

const CREDIT =
  '<a href="https://www.pexels.com/photo/red-barn-101/">Photo by Ana Lima on Pexels</a>';

test.use({ config: CONFIG });

test.beforeEach(async ({ cms }) => {
  await cms.open();
  await cms.seed({
    'static/images/barn.png': createPNG({ color: [200, 30, 30] }),
    '.sveltia/media/static/images/barn.png.json': `${JSON.stringify({
      credit: CREDIT,
      source: { service: 'pexels', id: '101' },
      alt: { _default: 'A red barn' },
    })}\n`,
  });
  await cms.signIn();
});

test('offers the credit and alternative text of an existing image picked again', async ({
  cms,
  page,
}) => {
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);

  await editor.getByRole('textbox', { name: 'Title' }).fill('Barn');
  await editor.getByRole('button', { name: 'Browse' }).click();

  const dialog = page.getByRole('dialog', { name: 'Select Image' });

  const option = dialog
    .getByRole('listbox', { name: 'Available Images' })
    .getByRole('option', { name: 'barn.png' });

  await option.click();
  await expect(option).toHaveAttribute('aria-selected', 'true');
  await dialog.getByRole('button', { name: 'Insert' }).click();

  // The credit kept in the metadata of the image is offered again, as it was when imported
  const creditDialog = page.getByRole('alertdialog', { name: 'Photo Credit' });

  await expect(creditDialog.getByRole('textbox')).toHaveValue(CREDIT);
  await creditDialog.getByRole('button', { name: /^Insert to/ }).click();

  // The alternative text goes to the empty Alt field next to the image
  await expect(editor.getByRole('textbox', { name: 'Alt' })).toHaveValue('A red barn');
  await expect(editor.getByRole('textbox', { name: 'Credit' })).toHaveValue(CREDIT);
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(async () => (await cms.readRepo())['content/posts/barn.md'])
    .toBe(
      '---\ntitle: Barn\nhero:\n  image: /images/barn.png\n  alt: A red barn\n' +
        `  credit: ${CREDIT}\n---\n`,
    );
});

test.describe('with asset metadata editing', () => {
  test.use({
    config: { ...CONFIG, media_libraries: { default: { config: { metadata: true } } } },
  });

  test('edits the metadata of an image in an entry, saved along with it', async ({ cms, page }) => {
    await cms.seed({
      'content/posts/barn.md': '---\ntitle: Barn\nhero:\n  image: /images/barn.png\n---\n',
    });
    await page.reload();

    const editor = await openEntry(page, 'Barn');

    await editor.getByRole('button', { name: 'Edit Metadata' }).click();

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });

    await expect(dialog.getByRole('textbox', { name: 'Alternative Text' })).toHaveValue(
      'A red barn',
    );
    await dialog.getByRole('textbox', { name: 'Alternative Text' }).fill('A red barn in the snow');
    await dialog.getByRole('button', { name: 'Done' }).click();
    // The edit alone makes the entry savable
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => {
        const text = (await cms.readRepo())['.sveltia/media/static/images/barn.png.json'];

        return text ? JSON.parse(text) : undefined;
      })
      .toEqual({
        credit: CREDIT,
        source: { service: 'pexels', id: '101' },
        alt: { _default: 'A red barn in the snow' },
      });

    // The Asset Library shows the saved metadata
    await page.getByRole('radio', { name: 'Assets' }).click();
    await page.getByRole('row', { name: 'barn.png' }).click();
    await expect(page.getByRole('group', { name: 'Asset Info' })).toContainText(
      'A red barn in the snow',
    );
  });
});
