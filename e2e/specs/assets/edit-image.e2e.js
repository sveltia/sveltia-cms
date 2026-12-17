import { MEDIA_CONFIG, MEDIA_FILES } from '../../fixtures/configs/media.js';
import { createPNG } from '../../fixtures/files.js';
import { expect, test } from '../../fixtures/test.js';
import {
  chooseFiles,
  expectFile,
  getEditor,
  openCollection,
  openFolder,
} from '../../fixtures/ui.js';

/**
 * @import { Locator } from '@playwright/test';
 * @import { CMS } from '../../fixtures/test.js';
 */

test.use({ config: MEDIA_CONFIG });

const IMAGE = createPNG({ width: 400, height: 200 });
/** Metadata of the image, with the focal point in the left half. */
const METADATA = `${JSON.stringify({ credit: 'Jane', focus: { x: 20, y: 30 } })}\n`;
/**
 * Get the size of a PNG image from its header.
 * @param {Buffer | undefined} bytes File content, if the file exists.
 * @returns {number[]} Width and height, or nothing without the file.
 */
const getSize = (bytes) => (bytes ? [bytes.readUInt32BE(16), bytes.readUInt32BE(20)] : []);

/**
 * Crop the image in the dialog to a square by dragging the right edge, and then rotate it by 90
 * degrees by dragging the area around it.
 * @param {Locator} dialog Edit Image dialog.
 */
const cropAndRotate = async (dialog) => {
  const { mouse, keyboard } = dialog.page();
  const width = dialog.getByRole('textbox', { name: 'Width' });

  await expect(width).toHaveValue('400');
  // Wait for the dialog to finish opening
  await expect(dialog).toHaveClass(/active/);

  const box = await dialog.getByRole('slider', { name: 'Crop Area' }).boundingBox();

  if (!box) {
    throw new Error('The crop area is not visible');
  }

  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

  await mouse.move(box.x + box.width, center.y);
  await mouse.down();
  await mouse.move(center.x, center.y, { steps: 5 });
  await mouse.up();
  await expect(width).toHaveValue('200');

  // Above the image to the right of it, clockwise
  await mouse.move(center.x, box.y - 20);
  await mouse.down();
  await keyboard.down('Shift');
  await mouse.move(box.x + box.width, center.y, { steps: 5 });
  await mouse.up();
  await keyboard.up('Shift');
  await expect(dialog.getByRole('slider', { name: 'Rotation' })).toHaveAttribute(
    'aria-valuenow',
    '90',
  );
  await dialog.getByRole('button', { name: 'Crop', exact: true }).click();
};

test.beforeEach(async ({ cms }) => {
  await cms.start({
    ...MEDIA_FILES,
    'static/uploads/wide.png': IMAGE,
    '.sveltia/media/static/uploads/wide.png.json': METADATA,
  });
});

/**
 * Open the Edit Image dialog for the image in the Asset Library.
 * @param {CMS} cms CMS.
 * @returns {Promise<Locator>} Dialog.
 */
const openDialog = async (cms) => {
  const { page } = cms;

  await page.getByRole('radio', { name: 'Assets' }).click();
  await openFolder(page, /Global Assets/);
  await page.getByRole('row', { name: 'wide.png' }).click();
  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Show Edit Options' }),
    page.getByRole('menuitem', { name: 'Edit Asset' }),
  );

  return page.getByRole('dialog', { name: /^Edit .*wide\.png/ });
};

test('edits an image in the Asset Library', async ({ cms }) => {
  const dialog = await openDialog(cms);

  await cropAndRotate(dialog);

  // Scale it down
  await dialog.getByRole('button', { name: 'Lock Aspect Ratio' }).click();
  await dialog.getByRole('textbox', { name: 'Width' }).fill('100');
  await dialog.getByRole('textbox', { name: 'Width' }).press('Enter');
  await expect(dialog.getByRole('textbox', { name: 'Height' })).toHaveValue('100');
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect(dialog).toBeHidden();
  await expect
    .poll(async () => getSize(await cms.readRepoFile('static/uploads/wide.png')))
    .toEqual([100, 100]);
});

test('keeps the focal point over the same spot', async ({ cms }) => {
  const metadataPath = '.sveltia/media/static/uploads/wide.png.json';
  const dialog = await openDialog(cms);

  // The left half is kept and turned clockwise
  await cropAndRotate(dialog);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();

  await expect
    .poll(async () => JSON.parse((await cms.readRepo())[metadataPath]))
    .toEqual({ credit: 'Jane', focus: { x: 70, y: 40 } });
});

test('resizes the crop area after the area around it has been clicked', async ({ cms, page }) => {
  const dialog = await openDialog(cms);
  const width = dialog.getByRole('textbox', { name: 'Width' });
  const cropArea = dialog.getByRole('slider', { name: 'Crop Area' });
  const toolbar = dialog.getByRole('group', { name: 'Image Editing Tools' });

  await expect(width).toHaveValue('400');
  await expect(dialog).toHaveClass(/active/);

  const { x, y, width: right, height } = /** @type {DOMRect} */ (await cropArea.boundingBox());
  const toolbarImage = await toolbar.screenshot();

  // The focused element is raised by Sveltia UI, which mustn’t put the area over the handles, or
  // the shade around the crop area over the toolbar
  await page.mouse.click(x + right / 2, y - 20);
  await expect(dialog.getByRole('slider', { name: 'Rotation' })).toBeFocused();

  await page.mouse.move(x + right, y + height / 2);
  await page.mouse.down();
  await expect(cropArea).toBeFocused();
  expect((await toolbar.screenshot()).equals(toolbarImage)).toBe(true);
  await page.mouse.move(x + right / 2, y + height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(width).toHaveValue('200');
});

test('edits an image before it’s uploaded with an entry', async ({ cms, page }) => {
  await openCollection(page, 'Projects');
  await page.getByRole('row', { name: 'Bridge' }).click();

  const editor = getEditor(page);

  await editor.getByRole('button', { name: 'Replace Image' }).click();

  const picker = page.getByRole('dialog', { name: 'Select Image' });

  await chooseFiles(picker.getByRole('button', { name: 'Upload' }), {
    name: 'kite.png',
    mimeType: 'image/png',
    buffer: IMAGE,
  });
  await picker.getByRole('button', { name: /^Edit .*kite\.png/ }).click();

  const dialog = page.getByRole('dialog', { name: /^Edit .*kite\.png/ });

  await cropAndRotate(dialog);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();

  await expect(picker.getByRole('option', { name: 'kite.png' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await picker.getByRole('button', { name: 'Insert' }).click();
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(async () => getSize(await cms.readRepoFile('static/projects/kite.png')))
    .toEqual([200, 200]);
});

test.describe('with the properties of the image saved in an entry', () => {
  test.use({
    config: {
      backend: { name: 'test-repo' },
      media_folder: 'static/uploads',
      public_folder: '/uploads',
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          fields: [
            { name: 'title', label: 'Title' },
            {
              name: 'cover',
              label: 'Cover',
              widget: 'image',
              fields: ['src', 'alt', 'width', 'height', 'focus'],
            },
          ],
        },
      ],
    },
  });

  test('updates the size and the focal point in the entry', async ({ cms, page }) => {
    const path = 'content/posts/barn.md';

    /**
     * Create the content of the entry.
     * @param {number} width Image width.
     * @param {{ x: number, y: number }} focus Focal point, set by hand in the entry.
     * @returns {string} Content.
     */
    const createContent = (width, { x, y }) =>
      [
        '---',
        'title: Barn',
        'cover:',
        '  src: /uploads/wide.png',
        '  alt: A red barn',
        `  width: ${width}`,
        '  height: 200',
        '  focus:',
        `    x: ${x}`,
        `    'y': ${y}`,
        '---',
        '',
      ].join('\n');

    await cms.seed({ [path]: createContent(400, { x: 10, y: 30 }) });
    await page.reload();

    const dialog = await openDialog(cms);

    // The left half is kept and turned clockwise
    await cropAndRotate(dialog);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();

    await expectFile(cms, path, createContent(200, { x: 70, y: 20 }));
    expect(getSize(await cms.readRepoFile('static/uploads/wide.png'))).toEqual([200, 200]);
  });
});
