import { createPNG } from '../../fixtures/files.js';
import { expect, test } from '../../fixtures/test.js';
import { getField, openEntry, openFolder, saveEntry } from '../../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 */

test.use({
  config: {
    backend: { name: 'test-repo' },
    media_folder: 'static/images',
    public_folder: '/images',
    media_libraries: { default: { config: { metadata: true } } },
    collections: [
      {
        name: 'posts',
        label: 'Posts',
        folder: 'content/posts',
        fields: [
          { name: 'title', label: 'Title' },
          {
            name: 'body',
            label: 'Body',
            widget: 'markdown',
            image_fields: [
              'src',
              'alt',
              'width',
              'height',
              'focus',
              {
                name: 'align',
                property: 'class',
                label: 'Alignment',
                options: [
                  { label: 'Left', value: 'img-left' },
                  { label: 'Right', value: 'img-right' },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
});

const PATH = 'content/posts/old.md';

/** Images in every form, which have to stay as they are. */
const BODY = [
  'Intro',
  '![Dome](/images/dome.png "The dome")',
  '<img src="/images/barn.png" alt="Barn" width="40" height="20" style="object-position: 10% 30%" />',
  '<img src="/images/barn.png" alt="Raw" width="40" loading="lazy">',
  // Markdown isn’t processed within other HTML, so the image has to stay in HTML
  '<picture>\n  <source srcset="/images/dome.png" media="(min-width: 600px)">\n  <img src="/images/barn.png" alt="Barn">\n</picture>',
  '<a href="/barn" class="more"><img src="/images/barn.png" alt="a &amp;lt; b"></a>',
].join('\n\n');

/**
 * Pick an existing image in the dialog.
 * @param {Page} page Page.
 * @param {Locator} button Button opening the dialog.
 * @param {string} name File name.
 */
const pickImage = async (page, button, name) => {
  await button.click();

  const dialog = page.getByRole('dialog', { name: 'Select Image' });

  await dialog
    .getByRole('listbox', { name: 'Available Images' })
    .getByRole('option', { name })
    .click();
  await dialog.getByRole('button', { name: 'Insert' }).click();
  await expect(dialog).toBeHidden();
};

test.beforeEach(async ({ cms }) => {
  await cms.open();
  await cms.seed({
    'static/images/barn.png': createPNG({ width: 40, height: 20, color: [200, 30, 30] }),
    'static/images/dome.png': createPNG({ width: 30, height: 10, color: [30, 30, 200] }),
    '.sveltia/media/static/images/barn.png.json': `${JSON.stringify({
      alt: { _default: 'A red barn' },
      focus: { x: 30, y: 70 },
    })}\n`,
    [PATH]: `---\ntitle: Old\n---\n\n${BODY}\n`,
  });
  await cms.signIn();
});

test('inserts an image with its properties, leaving the others as they are', async ({
  cms,
  page,
}) => {
  const editor = await openEntry(page, 'Old');
  const body = getField(editor, 'Body');

  await body.getByText('Intro', { exact: true }).click();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End');
  await page.keyboard.press('Enter');
  await pickImage(page, body.getByRole('button', { name: 'Image', exact: true }).first(), 'barn');
  await saveEntry(editor);

  await expect
    .poll(async () => (await cms.readRepo())[PATH])
    .toBe(
      [
        '---\ntitle: Old\n---\n\nIntro\n\n<img src="/images/barn.png" alt="A red barn" width="40" ',
        `height="20" style="object-position: 30% 70%" />${BODY.replace('Intro', '')}\n`,
      ].join(''),
    );
});

test('fills in the properties of an image replaced, and aligns it', async ({ cms, page }) => {
  const editor = await openEntry(page, 'Old');
  const image = getField(editor, 'Body').getByRole('group', { name: 'Image', exact: true }).first();

  await pickImage(page, image.getByRole('button', { name: 'Replace Image' }), 'barn');
  await expect(image.getByRole('textbox', { name: 'Alt Text' })).toHaveValue('Dome');
  await image.getByRole('radio', { name: 'Left' }).click();
  await saveEntry(editor);

  await expect
    .poll(async () => (await cms.readRepo())[PATH])
    .toContain(
      '<img src="/images/barn.png" alt="Dome" title="The dome" class="img-left" width="40" height="20" style="object-position: 30% 70%" />',
    );
});

test('updates the size in a body when the image is replaced', async ({ cms, page }) => {
  await page.getByRole('radio', { name: 'Assets' }).click();
  await openFolder(page, /Global Assets/);
  await page.getByRole('row', { name: 'barn.png' }).click();
  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Show Edit Options' }),
    page.getByRole('menuitem', { name: 'Replace Asset' }),
  );
  await page
    .locator('input[type="file"]')
    .last()
    .setInputFiles({
      name: 'new.png',
      mimeType: 'image/png',
      buffer: createPNG({ width: 12, height: 8 }),
    });
  await page
    .getByRole('alertdialog', { name: 'Replace Asset' })
    .getByRole('button', { name: 'Replace' })
    .click();

  await expect
    .poll(async () => (await cms.readRepo())[PATH])
    .toBe(
      `---\ntitle: Old\n---\n\n${BODY.replace('width="40" height="20"', 'width="12" height="8"')}\n`,
    );
});

test('asks what to do with an uploaded image whose name is taken', async ({ cms, page }) => {
  const editor = await openEntry(page, 'Old');

  // The entry has no Image field
  await getField(editor, 'Body').getByRole('button', { name: 'Image', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: 'Select Image' });

  await expect(dialog).toBeVisible();
  await dialog
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: 'barn.png',
      mimeType: 'image/png',
      buffer: createPNG({ width: 12, height: 8 }),
    });
  await page
    .getByRole('alertdialog', { name: 'File Name Conflict Resolution' })
    .getByRole('button', { name: 'Keep Both' })
    .click();
  await dialog.getByRole('button', { name: 'Insert' }).click();
  await expect(dialog).toBeHidden();
  await saveEntry(editor);

  await expect
    .poll(async () => (await cms.readRepo())[PATH])
    .toContain('src="/images/barn-1.png" alt="" width="12" height="8"');
});
