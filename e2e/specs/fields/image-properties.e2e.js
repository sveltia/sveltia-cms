import { createPNG } from '../../fixtures/files.js';
import { expect, test } from '../../fixtures/test.js';
import { expectFile, getEditor, getField, openEntry, saveEntry } from '../../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 */

const IMAGE_FIELDS = [
  { name: 'url', property: 'src' },
  { name: 'alt', required: true },
  'width',
  'height',
  'focus',
];

/**
 * Blog whose posts have a cover image and a gallery, saved along with their properties.
 */
const CONFIG = {
  backend: { name: 'test-repo' },
  media_folder: 'static/images',
  public_folder: '/images',
  media_libraries: { default: { config: { metadata: true } } },
  collections: [
    {
      name: 'posts',
      label: 'Posts',
      label_singular: 'Post',
      folder: 'content/posts',
      create: true,
      fields: [
        { name: 'title', label: 'Title' },
        { name: 'cover', label: 'Cover', widget: 'image', required: false, fields: IMAGE_FIELDS },
        {
          name: 'gallery',
          label: 'Gallery',
          widget: 'image',
          multiple: true,
          required: false,
          fields: ['src', 'alt'],
        },
      ],
    },
  ],
};

test.use({ config: CONFIG });

/**
 * Pick an existing image for a field.
 * @param {Page} page Page.
 * @param {Locator} button Button opening the dialog.
 * @param {string} name File name.
 */
const pickImage = async (page, button, name) => {
  await button.click();

  const dialog = page.getByRole('dialog', { name: 'Select Image' });

  const option = dialog
    .getByRole('listbox', { name: 'Available Images' })
    .getByRole('option', { name });

  await option.click();
  await expect(option).toHaveAttribute('aria-selected', 'true');
  await dialog.getByRole('button', { name: 'Insert' }).click();
  await expect(dialog).toBeHidden();
};

test.beforeEach(async ({ cms }) => {
  await cms.open();
  await cms.seed({
    'static/images/barn.png': createPNG({ color: [200, 30, 30] }),
    'static/images/dome.png': createPNG({ color: [30, 30, 200] }),
    'static/images/unused.png': createPNG({ color: [30, 200, 30] }),
    '.sveltia/media/static/images/barn.png.json': `${JSON.stringify({
      alt: { _default: 'A red barn' },
      focus: { x: 30, y: 70 },
    })}\n`,
    // Saved before the `fields` option was added
    'content/posts/old.md':
      '---\ntitle: Old\ncover: /images/dome.png\ngallery:\n  - /images/barn.png\n---\n',
  });
  await cms.signIn();
});

test('saves the properties of an image, filled in from the file and its metadata', async ({
  cms,
  page,
}) => {
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);
  const cover = getField(editor, 'Cover', { exact: true });
  const alt = cover.getByRole('textbox', { name: 'Alt Text' });

  await editor.getByRole('textbox', { name: 'Title' }).fill('New');
  // There’s nothing to describe yet
  await expect(alt).toBeHidden();
  await pickImage(page, cover.getByRole('button', { name: 'Browse' }), 'barn.png');
  await expect(alt).toHaveValue('A red barn');

  // Another image without metadata takes the text and the focal point with it
  await pickImage(page, cover.getByRole('button', { name: 'Replace Image' }), 'dome.png');
  await expect(alt).toHaveValue('');

  // The text is required along with the image
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(getField(cover, 'Alt Text').getByRole('alert')).toBeVisible();

  await alt.fill('A blue dome');
  await pickImage(page, cover.getByRole('button', { name: 'Replace Image' }), 'barn.png');
  await expect(cover.getByRole('slider')).toHaveAttribute('aria-valuenow', '30');
  // The text the user has written stays
  await expect(alt).toHaveValue('A blue dome');
  await saveEntry(editor);

  await expectFile(
    cms,
    'content/posts/new.md',
    [
      '---',
      'title: New',
      'cover:',
      '  url: /images/barn.png',
      '  alt: A blue dome',
      '  width: 32',
      '  height: 32',
      '  focus:',
      '    x: 30',
      "    'y': 70",
      'gallery: []',
      '---',
      '',
    ].join('\n'),
  );
});

test('saves nothing for an optional image without a file', async ({ cms, page }) => {
  const editor = await openEntry(page, 'Old');

  await getField(editor, 'Cover', { exact: true })
    .getByRole('button', { name: 'Remove Image' })
    .click();
  await saveEntry(editor);
  await expectFile(
    cms,
    'content/posts/old.md',
    "---\ntitle: Old\ncover: null\ngallery:\n  - src: /images/barn.png\n    alt: ''\n---\n",
  );
});

test('updates the other entries using an image replaced from the editor', async ({ cms, page }) => {
  /**
   * Create the content of another entry using the image.
   * @param {{ width: number, height: number }} size Image size.
   * @returns {string} Content.
   */
  const createContent = ({ width, height }) =>
    [
      '---',
      'title: Other',
      'cover:',
      '  url: /images/barn.png',
      '  alt: A barn',
      `  width: ${width}`,
      `  height: ${height}`,
      '---',
      '',
    ].join('\n');

  await cms.seed({ 'content/posts/other.md': createContent({ width: 32, height: 32 }) });
  await page.reload();

  const editor = await openEntry(page, 'Old');
  const cover = getField(editor, 'Cover', { exact: true });

  await cover
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: 'barn.png',
      mimeType: 'image/png',
      buffer: createPNG({ width: 80, height: 40 }),
    });
  await page
    .getByRole('alertdialog', { name: 'File Name Conflict Resolution' })
    .getByRole('button', { name: 'Replace' })
    .click();

  // The text is required
  await cover.getByRole('textbox', { name: 'Alt Text' }).fill('A new barn');
  await saveEntry(editor);

  await expectFile(cms, 'content/posts/other.md', createContent({ width: 80, height: 40 }));
  expect((await cms.readRepo())['content/posts/old.md']).toContain('  width: 80\n  height: 40\n');
});

test('reads an image saved as a string, which still counts as used', async ({ page }) => {
  const editor = await openEntry(page, 'Old');
  const cover = getField(editor, 'Cover', { exact: true });

  await expect(cover.getByText('/images/dome.png')).toBeVisible();
  // Opening the entry isn’t a change
  await expect(editor.getByRole('button', { name: 'Save' })).toBeDisabled();

  await page.goBack();
  await page.getByRole('radio', { name: 'Assets' }).click();
  await page.getByRole('row', { name: 'dome.png' }).click();

  await expect(page.getByRole('group', { name: 'Asset Info' })).toContainText('Old');
  await page.getByRole('row', { name: 'unused.png' }).click();
  await expect(page.getByRole('group', { name: 'Asset Info' })).not.toContainText('Old');
});

test('adds several images to a list at once', async ({ cms, page }) => {
  const editor = await openEntry(page, 'Old');
  const gallery = getField(editor, 'Gallery', { exact: true });
  const items = gallery.getByRole('group', { name: /^Item/ });

  // Required
  await getField(editor, 'Cover', { exact: true })
    .getByRole('textbox', { name: 'Alt Text' })
    .fill('A dome');
  // The items are only rendered once they come into view
  await gallery.getByRole('button', { name: 'Browse' }).scrollIntoViewIfNeeded();
  await expect(items).toHaveCount(1);

  // The area of the list holds that of each item. A `DataTransfer` built here can’t hold the file
  // system entries of a real drop
  await gallery
    .locator('.drop-target')
    .first()
    .evaluate(
      (element, images) => {
        const event = new Event('drop', { bubbles: true, cancelable: true });

        Object.defineProperty(event, 'dataTransfer', {
          value: {
            types: ['Files'],
            items: images.map(({ name, data }) => ({
              kind: 'file',
              // eslint-disable-next-line jsdoc/require-jsdoc
              webkitGetAsEntry: () => ({
                name,
                isFile: true,
                /**
                 * Read the file.
                 * @param {(file: File) => void} callback Callback.
                 */
                file: (callback) => {
                  callback(new File([Uint8Array.from(data)], name, { type: 'image/png' }));
                },
              }),
            })),
          },
        });

        element.dispatchEvent(event);
      },
      [
        { name: 'kite.png', data: [...createPNG({ color: [30, 200, 200] })] },
        { name: 'boat.png', data: [...createPNG({ color: [200, 200, 30] })] },
      ],
    );
  await expect(gallery.getByText('3 Gallery')).toBeVisible();

  // An existing image is added in the same way, with the text from its metadata
  await pickImage(page, gallery.getByRole('button', { name: 'Browse' }), 'barn.png');
  await expect(gallery.getByText('4 Gallery')).toBeVisible();
  await saveEntry(editor);

  await expectFile(
    cms,
    'content/posts/old.md',
    [
      '---',
      'title: Old',
      'cover:',
      '  url: /images/dome.png',
      '  alt: A dome',
      '  width: null',
      '  height: null',
      '  focus: null',
      'gallery:',
      '  - src: /images/barn.png',
      "    alt: ''",
      // In the order of the file names
      '  - src: /images/boat.png',
      "    alt: ''",
      '  - src: /images/kite.png',
      "    alt: ''",
      '  - src: /images/barn.png',
      '    alt: A red barn',
      '---',
      '',
    ].join('\n'),
  );
});

test('fills in the size of an image created in the CMS', async ({ cms, page }) => {
  const editor = await openEntry(page, 'Old');
  const cover = getField(editor, 'Cover', { exact: true });

  await cover.getByRole('button', { name: 'Replace Image' }).click();

  const dialog = page.getByRole('dialog', { name: 'Select Image' });

  await dialog.getByRole('option', { name: 'QR Code' }).click();
  await dialog.getByRole('textbox', { name: /QR code/ }).fill('https://example.com');
  await dialog.getByRole('button', { name: 'Generate' }).click();
  await expect(dialog.getByRole('img', { name: 'QR Code Preview' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await dialog.getByRole('button', { name: 'Insert' }).click();
  await expect(dialog).toBeHidden();

  await expect(cover.getByRole('spinbutton', { name: 'Width' })).toHaveValue(/^[1-9]\d*$/);
  await cover.getByRole('textbox', { name: 'Alt Text' }).fill('QR code');
  await saveEntry(editor);

  await expect
    .poll(async () => (await cms.readRepo())['content/posts/old.md'])
    .toMatch(
      /cover:\n {2}url: \/images\/qr-code-\S+\n {2}alt: QR code\n {2}width: (\d+)\n {2}height: \1\n/,
    );
});

test.describe('in an editor component', () => {
  test.use({
    config: {
      ...CONFIG,
      collections: [
        {
          ...CONFIG.collections[0],
          fields: [
            { name: 'title', label: 'Title' },
            { name: 'body', label: 'Body', widget: 'markdown' },
          ],
        },
      ],
    },
  });

  /**
   * Script registering a component with an Image field holding an object.
   */
  const REGISTER_COMPONENT = `
    CMS.registerEditorComponent({
      id: 'figure',
      label: 'Figure',
      fields: [{ name: 'photo', label: 'Photo', widget: 'image', fields: ['src', 'alt'] }],
      pattern: /^{{< figure (\\S+)(?: "(.*)")? >}}$/,
      fromBlock: ([, src, alt]) => ({ photo: alt === undefined ? src : { src, alt } }),
      toBlock: ({ photo }) => '{{< figure ' + photo?.src + ' "' + (photo?.alt ?? '') + '" >}}',
      toPreview: ({ photo }) => '<strong>' + photo?.src + '</strong>',
    });
  `;

  test('fills in the properties, and reads an image given as a string', async ({ cms, page }) => {
    await cms.seed({
      'content/posts/figure.md': '---\ntitle: Figure\n---\n\n{{< figure /images/dome.png >}}\n',
    });
    await page.reload();
    await page.evaluate(REGISTER_COMPONENT);

    const editor = await openEntry(page, 'Figure');
    const component = getField(editor, 'Body').getByRole('group', { name: 'Figure', exact: true });

    await expect(component.getByText('/images/dome.png')).toBeVisible();

    await expect(
      editor
        .getByRole('document', { name: 'Content Preview' })
        .getByText('/images/dome.png', { exact: true }),
    ).toBeVisible();

    await pickImage(page, component.getByRole('button', { name: 'Replace Image' }), 'barn.png');
    await expect(component.getByRole('textbox', { name: 'Alt Text' })).toHaveValue('A red barn');
    await saveEntry(editor);
    await expect
      .poll(async () => (await cms.readRepo())['content/posts/figure.md'])
      .toContain('{{< figure /images/barn.png "A red barn" >}}');
  });
});

test.describe('with the same image in several fields', () => {
  test.use({
    config: {
      ...CONFIG,
      collections: [
        {
          ...CONFIG.collections[0],
          fields: [
            { name: 'title', label: 'Title' },
            { name: 'cover', label: 'Cover', widget: 'image', fields: ['src', 'width'] },
            { name: 'banner', label: 'Banner', widget: 'image', fields: ['src', 'width'] },
            {
              name: 'body',
              label: 'Body',
              widget: 'markdown',
              image_fields: ['src', 'alt', 'width'],
            },
          ],
        },
      ],
    },
  });

  test('updates them all when the file is replaced through one', async ({ cms, page }) => {
    /**
     * Create the content of the entry.
     * @param {number} width Image width.
     * @returns {string} Content.
     */
    const createContent = (width) =>
      [
        '---',
        'title: Same',
        'cover:',
        '  src: /images/barn.png',
        `  width: ${width}`,
        'banner:',
        '  src: /images/barn.png',
        `  width: ${width}`,
        '---',
        '',
        `<img src="/images/barn.png" alt="" width="${width}" />`,
        '',
      ].join('\n');

    await cms.seed({ 'content/posts/same.md': createContent(32) });
    await page.reload();

    const editor = await openEntry(page, 'Same');

    await getField(editor, 'Cover', { exact: true })
      .locator('input[type="file"]')
      .first()
      .setInputFiles({
        name: 'barn.png',
        mimeType: 'image/png',
        buffer: createPNG({ width: 80, height: 40 }),
      });
    await page
      .getByRole('alertdialog', { name: 'File Name Conflict Resolution' })
      .getByRole('button', { name: 'Replace' })
      .click();
    await saveEntry(editor);
    await expectFile(cms, 'content/posts/same.md', createContent(80));
  });
});
