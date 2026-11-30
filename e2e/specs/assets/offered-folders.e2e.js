import { MEDIA_CONFIG, MEDIA_FILES, MEDIA_IMAGES } from '../../fixtures/configs/media.js';
import { createPNG } from '../../fixtures/files.js';
import { expect, test } from '../../fixtures/test.js';
import { getEditor, getField, openCollection, openEntry } from '../../fixtures/ui.js';

/**
 * The `folders` option of the default media library, which limits the repository folders a field
 * offers (#653): an Astro-like download field offering its own folder alone, an article image
 * offering the dated folder its collection keeps images in, and a post cover offering Global Assets
 * alone, although the posts keep their images beside the entry file.
 */
const [notes, projects, posts] = MEDIA_CONFIG.collections;

test.use({
  config: {
    ...MEDIA_CONFIG,
    collections: [
      {
        ...notes,
        fields: notes.fields.map((field) =>
          field.name === 'attachment'
            ? {
                ...field,
                media_folder: '/public/files',
                public_folder: '/files',
                media_libraries: { default: { config: { folders: ['field'] } } },
              }
            : field,
        ),
      },
      projects,
      {
        ...posts,
        fields: posts.fields.map((field) =>
          field.name === 'cover'
            ? { ...field, media_libraries: { default: { config: { folders: ['global'] } } } }
            : field,
        ),
      },
      {
        name: 'articles',
        label: 'Articles',
        label_singular: 'Article',
        folder: 'content/articles',
        create: true,
        media_folder: '{{media_folder}}/{{year}}/{{month}}',
        public_folder: '{{public_folder}}/{{year}}/{{month}}',
        fields: [
          { name: 'title', label: 'Title' },
          {
            name: 'image',
            label: 'Image',
            widget: 'image',
            required: false,
            media_libraries: { default: { config: { folders: ['entry'] } } },
          },
        ],
      },
    ],
  },
});

const now = new Date();
/** The dated folder a new article keeps its images in. */
const datedFolder = `static/uploads/${now.getFullYear()}/${`${now.getMonth() + 1}`.padStart(2, '0')}`;

test.beforeEach(async ({ cms }) => {
  await cms.open();
  await cms.seed({
    ...MEDIA_FILES,
    'public/files/manual.txt': 'How to use it.\n',
  });
  await cms.signIn();
});

test('offers only the field’s own folder and uploads to it', async ({ cms, page }) => {
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);
  const attachment = getField(editor, 'Attachment', { exact: true });

  await editor.getByRole('textbox', { name: 'Title' }).fill('Manual');
  await attachment.getByRole('button', { name: 'Browse' }).click();

  const dialog = page.getByRole('dialog', { name: 'Select File' });

  // The global folder, with its images, isn’t offered for a download
  await expect(dialog.getByRole('option', { name: 'Field Assets' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(dialog.getByRole('option', { name: 'Global Assets' })).toHaveCount(0);
  await expect(
    dialog.getByRole('listbox', { name: 'Available Files' }).getByRole('option'),
  ).toHaveText([/manual\.txt/]);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();

  // A file added to the field goes to the field’s folder
  await attachment
    .locator('input[type="file"]')
    .first()
    .setInputFiles([{ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Hi.\n') }]);
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(async () => (await cms.readRepo())['content/notes/manual.md'])
    .toBe("---\ntitle: Manual\ncover: ''\nattachment: /files/notes.txt\ngallery: []\n---\n");
  expect((await cms.readRepo())['public/files/notes.txt']).toBe('Hi.\n');
});

test('offers a folder with template tags as Entry Assets without Global Assets', async ({
  cms,
  page,
}) => {
  await openCollection(page, 'Articles');
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);
  const image = getField(editor, 'Image', { exact: true });

  await editor.getByRole('textbox', { name: 'Title' }).fill('Spring');
  await image.getByRole('button', { name: 'Browse' }).click();

  const dialog = page.getByRole('dialog', { name: 'Select Image' });

  // The dated folder is usually browsed in Global Assets, which the field doesn’t offer. It’s
  // offered on its own instead, empty until the entry is saved and the date is known
  await expect(dialog.getByRole('option', { name: 'Entry Assets' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(dialog.getByRole('option', { name: 'Global Assets' })).toHaveCount(0);
  await expect(
    dialog.getByRole('listbox', { name: 'Available Images' }).getByRole('option'),
  ).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();

  // A file added to the field goes to the dated folder
  const blossom = createPNG({ color: [255, 190, 210] });

  await image
    .locator('input[type="file"]')
    .first()
    .setInputFiles([{ name: 'blossom.png', mimeType: 'image/png', buffer: blossom }]);
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(async () => (await cms.readRepo())['content/articles/spring.md'])
    .toMatch(/^---\ntitle: Spring\nimage: \/uploads\/\d{4}\/\d{2}\/blossom\.png\n---\n$/);
  expect(await cms.readRepoFile(`${datedFolder}/blossom.png`)).toEqual(blossom);
});

test('still copies an entry’s own image when duplicating it', async ({ cms, page }) => {
  const editor = await openEntry(page, 'Hello', { collection: 'Posts' });

  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Show Editor Options' }),
    page.getByRole('menuitem', { name: 'Duplicate Entry' }),
  );

  await expect(page.getByRole('status').filter({ hasText: 'Entry duplicated' })).toBeVisible();
  await editor.getByRole('textbox', { name: 'Title' }).fill('Hello Again');
  await editor.getByRole('button', { name: 'Save' }).click();

  // The cover was stored beside the original before the field limited its folders, so the copy
  // gets one of its own rather than a reference to a file that isn’t there
  await expect
    .poll(async () => (await cms.readRepo())['content/posts/hello-again/index.md'])
    .toBe('---\ntitle: Hello Again\ncover: hero.png\n---\n');
  expect(await cms.readRepoFile('content/posts/hello-again/hero.png')).toEqual(MEDIA_IMAGES.hero);
});
