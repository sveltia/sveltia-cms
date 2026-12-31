import { MockAzureBlobStorage } from '../../fixtures/cloud/azure.js';
import { MockCloudinary } from '../../fixtures/cloud/cloudinary.js';
import { MockImageKit } from '../../fixtures/cloud/imagekit.js';
import { MockS3 } from '../../fixtures/cloud/s3.js';
import { MockUploadcare } from '../../fixtures/cloud/uploadcare.js';
import { createPNG } from '../../fixtures/files.js';
import { expect, test } from '../../fixtures/test.js';
import { chooseFiles, getEditor, getEntryRows, openCollection } from '../../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 */

const SUNSET = createPNG({ color: [255, 128, 0] });
const KITE = createPNG({ color: [255, 255, 0] });

/**
 * A blog with an image field, and the given cloud storage service as a media library.
 * @param {Record<string, any>} mediaLibraries The `media_libraries` option.
 * @param {Record<string, any>[]} [extraFields] Fields to add to the posts.
 * @returns {Record<string, any>} Config.
 */
const createConfig = (mediaLibraries, extraFields = []) => ({
  backend: { name: 'test-repo' },
  media_folder: 'static/images',
  public_folder: '/images',
  media_libraries: mediaLibraries,
  collections: [
    {
      name: 'posts',
      label: 'Posts',
      label_singular: 'Post',
      folder: 'content/posts',
      create: true,
      fields: [
        { name: 'title', label: 'Title' },
        { name: 'cover', label: 'Cover', widget: 'image', required: false },
        ...extraFields,
      ],
    },
  ],
});

/**
 * Start a new post and open the Select Image dialog of its cover, showing a service.
 * @param {Page} page Page.
 * @param {string} service Service name.
 * @returns {Promise<{ editor: Locator, cover: Locator, dialog: Locator }>} Editor, cover field
 * and dialog.
 */
const openSelectImageDialog = async (page, service) => {
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);
  const cover = editor.getByRole('group', { name: '“\u2068Cover\u2069” Field' });
  const dialog = page.getByRole('dialog', { name: 'Select Image' });

  await editor.getByRole('textbox', { name: 'Title' }).fill('Lake');
  await cover.getByRole('button', { name: 'Browse' }).click();
  await dialog.getByRole('option', { name: service }).click();

  return { editor, cover, dialog };
};

/**
 * Enter the credential a service asks for, e.g. a secret key, in a dialog or a pane.
 * @param {Locator} container Dialog or pane.
 * @param {string} service Service name.
 * @param {string} credential Credential.
 */
const enterCredential = async (container, service, credential) => {
  await container
    .getByRole('textbox', { name: new RegExp(`${service}.* API Key`) })
    .fill(credential);
};

/**
 * Select an option in a list box.
 * @param {Locator} option Option.
 */
const selectOption = async (option) => {
  await option.click();
  await expect(option).toHaveAttribute('aria-selected', 'true');
};

/**
 * URL the Amazon S3 bucket is served at.
 */
const S3_URL = 'https://e2e-bucket.s3.eu-west-3.amazonaws.com';

test.describe('Amazon S3', () => {
  test.use({
    config: createConfig({
      aws_s3: {
        access_key_id: 'AKIAE2ETESTKEY000000',
        bucket: 'e2e-bucket',
        region: 'eu-west-3',
        prefix: 'uploads/',
      },
    }),
  });

  /** @type {MockS3} */
  let s3;

  test.beforeEach(async ({ cms, page }) => {
    s3 = new MockS3({
      bucket: 'e2e-bucket',
      region: 'eu-west-3',
      baseURL: 'https://e2e-bucket.s3.eu-west-3.amazonaws.com',
    });
    s3.put({ 'uploads/sunset.png': SUNSET, 'uploads/trips/': '', 'uploads/trips/map.png': KITE });
    await s3.install(page);
    await cms.open();
    // An entry links to a file in a folder of the bucket
    await cms.seed({
      'content/posts/hike.md': `---\ntitle: Hike\ncover: ${S3_URL}/uploads/trips/map.png\n---\n`,
    });
    await cms.signIn();
  });

  test.afterEach(() => {
    // Every request is signed with the secret access key
    expect(s3.refused).toEqual([]);
  });

  test('picks an image from the bucket, which the entry links to', async ({ cms, page }) => {
    const { editor, cover, dialog } = await openSelectImageDialog(page, 'Amazon S3');

    await enterCredential(dialog, 'Amazon S3', s3.secretAccessKey);

    const images = dialog.getByRole('listbox', { name: 'Available Images' });

    // The files under the prefix are listed, and the folders separately
    await expect(images.getByRole('option')).toHaveCount(1);
    await expect(dialog.getByRole('listbox', { name: 'Folders' }).getByRole('option')).toHaveText([
      /trips/,
    ]);
    await selectOption(images.getByRole('option', { name: 'sunset.png' }));
    await dialog.getByRole('button', { name: 'Insert' }).click();

    const url = 'https://e2e-bucket.s3.eu-west-3.amazonaws.com/uploads/sunset.png';

    await expect(cover.getByRole('textbox', { name: 'Cover' })).toHaveText(url);
    await editor.getByRole('button', { name: 'Save' }).click();
    await expect
      .poll(async () => (await cms.readRepo())['content/posts/lake.md'])
      .toBe(`---\ntitle: Lake\ncover: ${url}\n---\n`);
  });

  test('uploads an image to a folder of the bucket, and picks it', async ({ page }) => {
    const { cover, dialog } = await openSelectImageDialog(page, 'Amazon S3');
    const balloon = createPNG({ color: [0, 128, 255] });

    await enterCredential(dialog, 'Amazon S3', s3.secretAccessKey);
    await dialog
      .getByRole('listbox', { name: 'Folders' })
      .getByRole('option', { name: 'trips' })
      .dblclick();
    await expect(
      dialog.getByRole('listbox', { name: 'Available Images' }).getByRole('option'),
    ).toHaveText(['map.png']);

    await chooseFiles(dialog.getByRole('button', { name: 'Upload' }), {
      name: 'balloon.png',
      mimeType: 'image/png',
      buffer: balloon,
    });

    // The upload goes to the folder being browsed, and is selected
    await expect.poll(() => s3.objects.get('uploads/trips/balloon.png')?.body).toEqual(balloon);
    await expect(
      dialog
        .getByRole('listbox', { name: 'Available Images' })
        .getByRole('option', { name: 'balloon.png' }),
    ).toHaveAttribute('aria-selected', 'true');
    await dialog.getByRole('button', { name: 'Insert' }).click();
    await expect(cover.getByRole('textbox', { name: 'Cover' })).toHaveText(
      'https://e2e-bucket.s3.eu-west-3.amazonaws.com/uploads/trips/balloon.png',
    );
  });

  test('says the secret access key is wrong when the bucket refuses it', async ({ page }) => {
    const { dialog } = await openSelectImageDialog(page, 'Amazon S3');

    await enterCredential(dialog, 'Amazon S3', 'w'.repeat(40));

    await expect(dialog.getByRole('alert')).toHaveText(/error/);
    // The bucket refused the signature
    expect(s3.refused).toEqual(['GET : invalid signature']);
    s3.refused = [];
  });

  test.describe('in the asset library', () => {
    test.beforeEach(async ({ page }) => {
      await page.getByRole('radio', { name: 'Assets' }).click();
      await page.getByRole('option', { name: /^Amazon S3/ }).click();
      await enterCredential(page.getByRole('main'), 'Amazon S3', s3.secretAccessKey);
      await expect(page.getByRole('option', { name: 'Amazon S3 (2 assets)' })).toBeVisible();
    });

    test('lists the files and folders of the bucket, and shows an image', async ({ page }) => {
      const grid = page.getByRole('grid', { name: 'Assets' });

      await expect(grid.getByRole('row')).toHaveText([/trips/, /sunset\.png/]);
      await expect
        .poll(() =>
          grid.getByRole('img', { name: 'sunset.png' }).evaluate((img) => img.naturalWidth),
        )
        .toBe(32);
    });

    test('deletes a file', async ({ page }) => {
      await page.getByRole('row', { name: 'sunset.png' }).click();
      await page.getByRole('button', { name: 'Delete Selected Asset' }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();

      await expect.poll(() => s3.objects.has('uploads/sunset.png')).toBe(false);
      await expect(page.getByRole('row', { name: 'sunset.png' })).toHaveCount(0);
    });

    test('renames a file, copying it to the new key', async ({ page }) => {
      await page.getByRole('row', { name: 'sunset.png' }).click();
      await page.getByRole('button', { name: 'Show Edit Options' }).click();
      await page.getByRole('menuitem', { name: /^Rename/ }).click();

      const dialog = page.getByRole('dialog', { name: /Rename/ });

      await dialog.getByRole('textbox').fill('dusk.png');
      await dialog.getByRole('button', { name: 'Rename' }).click();

      await expect.poll(() => s3.objects.get('uploads/dusk.png')?.body).toEqual(SUNSET);
      await expect.poll(() => s3.objects.has('uploads/sunset.png')).toBe(false);
      await expect(page.getByRole('row', { name: 'dusk.png' })).toBeVisible();
    });

    test('renames a file and updates the entry using it', async ({ cms, page }) => {
      await page.getByRole('row', { name: 'trips' }).dblclick();
      await page.getByRole('row', { name: 'map.png' }).click();
      await page.getByRole('button', { name: 'Show Edit Options' }).click();
      await page.getByRole('menuitem', { name: /^Rename/ }).click();

      const dialog = page.getByRole('dialog', { name: /Rename/ });

      await expect(dialog).toContainText('An entry using the asset will also be updated.');
      await dialog.getByRole('textbox').fill('route.png');
      await dialog.getByRole('button', { name: 'Rename' }).click();
      await expect.poll(() => s3.objects.has('uploads/trips/route.png')).toBe(true);
      await expect.poll(() => s3.objects.has('uploads/trips/map.png')).toBe(false);
      await expect
        .poll(async () => (await cms.readRepo())['content/posts/hike.md'])
        .toBe(`---\ntitle: Hike\ncover: ${S3_URL}/uploads/trips/route.png\n---\n`);

      await page.getByRole('radio', { name: 'Contents' }).click();
      await openCollection(page, 'Posts');
      await expect(getEntryRows(page)).toHaveCount(1);
    });

    test('renames a folder and updates the entry using a file in it', async ({ cms, page }) => {
      await page
        .getByRole('row', { name: 'trips' })
        .getByRole('button', { name: 'Show Folder Options' })
        .click();
      await page.getByRole('menuitem', { name: 'Rename Folder' }).click();

      const dialog = page.getByRole('dialog', { name: /Rename/ });

      await expect(dialog).toContainText(
        'The asset in the folder will be moved along, and any entry using it will be updated.',
      );
      await dialog.getByRole('textbox').fill('travel');
      await dialog.getByRole('button', { name: 'Rename' }).click();
      await expect.poll(() => s3.objects.has('uploads/travel/map.png')).toBe(true);
      await expect.poll(() => s3.objects.has('uploads/trips/map.png')).toBe(false);
      await expect
        .poll(async () => (await cms.readRepo())['content/posts/hike.md'])
        .toBe(`---\ntitle: Hike\ncover: ${S3_URL}/uploads/travel/map.png\n---\n`);

      await page.getByRole('radio', { name: 'Contents' }).click();
      await openCollection(page, 'Posts');
      await expect(getEntryRows(page)).toHaveCount(1);
    });

    test('creates a folder', async ({ page }) => {
      await page.getByRole('button', { name: 'New Folder' }).click();

      const dialog = page.getByRole('dialog', { name: 'New Folder' });

      await dialog.getByRole('textbox', { name: 'Folder Name' }).fill('beach');
      await dialog.getByRole('button', { name: 'Create' }).click();

      // An empty folder is kept with a placeholder object
      await expect
        .poll(() => s3.objects.get('uploads/beach/')?.contentType)
        .toBe('application/x-directory');
      await expect(page.getByRole('row', { name: 'beach' })).toBeVisible();
    });
  });
});

test.describe('Amazon S3 bucket holding more files than listed at once', () => {
  test.use({
    config: createConfig({
      aws_s3: {
        access_key_id: 'AKIAE2ETESTKEY000000',
        bucket: 'e2e-bucket',
        region: 'eu-west-3',
        prefix: 'uploads/',
      },
    }),
  });

  /** @type {MockS3} */
  let s3;

  test.beforeEach(async ({ cms, page }) => {
    s3 = new MockS3({ bucket: 'e2e-bucket', region: 'eu-west-3', baseURL: S3_URL });
    // A page holds a single object, so the 10 pages listed at once leave the end of the folder out
    s3.pageSize = 1;
    s3.put({
      'uploads/sunset.png': SUNSET,
      'uploads/trips/': '',
      ...Object.fromEntries(
        Array.from({ length: 10 }, (_, index) => [
          `uploads/trips/day${String(index + 1).padStart(2, '0')}.png`,
          KITE,
        ]),
      ),
      'uploads/trips/summer/map.png': KITE,
    });
    await s3.install(page);
    await cms.open();
    await cms.signIn();
    await page.getByRole('radio', { name: 'Assets' }).click();
    await page.getByRole('option', { name: /^Amazon S3/ }).click();
    await enterCredential(page.getByRole('main'), 'Amazon S3', s3.secretAccessKey);
  });

  test('says some files are left out, and deletes a folder in full', async ({ page }) => {
    await expect(page.getByRole('main').getByRole('alert')).toHaveText(
      /There are too many files on the service to list them all/,
    );

    await page
      .getByRole('row', { name: 'trips' })
      .getByRole('button', { name: 'Show Folder Options' })
      .click();
    await page.getByRole('menuitem', { name: 'Delete Folder' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();

    // The files left out of the list are deleted too, along with the placeholder
    await expect
      .poll(() => [...s3.objects.keys()], { timeout: 15_000 })
      .toEqual(['uploads/sunset.png']);
  });

  test('renames a folder in full', async ({ page }) => {
    await page
      .getByRole('row', { name: 'trips' })
      .getByRole('button', { name: 'Show Folder Options' })
      .click();
    await page.getByRole('menuitem', { name: 'Rename Folder' }).click();

    const dialog = page.getByRole('dialog', { name: /Rename/ });

    await dialog.getByRole('textbox').fill('journeys');
    await dialog.getByRole('button', { name: 'Rename' }).click();

    // The files left out of the list are moved too
    await expect
      .poll(() => [...s3.objects.keys()].filter((key) => key.startsWith('uploads/trips/')), {
        timeout: 15_000,
      })
      .toEqual([]);
    expect(s3.objects.has('uploads/journeys/summer/map.png')).toBe(true);
    expect(s3.objects.has('uploads/journeys/day10.png')).toBe(true);
  });
});

test.describe('Self-hosted S3-compatible storage', () => {
  test.use({
    config: createConfig({
      aws_s3: {
        access_key_id: 'GKe2e0000000000000000000000',
        bucket: 'e2e-bucket',
        label: 'Garage',
        region: 'garage',
        endpoint: 'https://s3.example.com',
        public_url: 'https://web.example.com',
      },
    }),
  });

  test('goes by its label, accepts a longer secret key than Amazon S3, and picks an image', async ({
    cms,
    page,
  }) => {
    // A Garage server is addressed with the bucket in the path, and its secret keys are 64 hex
    // digits rather than the 40 characters of Amazon S3
    const garage = new MockS3({
      bucket: 'e2e-bucket',
      region: 'garage',
      baseURL: 'https://s3.example.com/e2e-bucket',
      publicURL: 'https://web.example.com',
    });

    garage.accessKeyId = 'GKe2e0000000000000000000000';
    garage.secretAccessKey = '0123456789abcdef'.repeat(4);
    garage.put({ 'sunset.png': SUNSET });
    await garage.install(page);
    await cms.open();
    await cms.signIn();

    const { cover, dialog } = await openSelectImageDialog(page, 'Garage');

    await enterCredential(dialog, 'Garage', garage.secretAccessKey);
    await selectOption(
      dialog
        .getByRole('listbox', { name: 'Available Images' })
        .getByRole('option', { name: 'sunset.png' }),
    );
    await dialog.getByRole('button', { name: 'Insert' }).click();

    await expect(cover.getByRole('textbox', { name: 'Cover' })).toHaveText(
      'https://web.example.com/sunset.png',
    );
    expect(garage.refused).toEqual([]);
  });
});

test.describe('Amazon S3 with a prefix made of an entry field', () => {
  const config = createConfig(
    {
      aws_s3: {
        access_key_id: 'AKIAE2ETESTKEY000000',
        bucket: 'e2e-bucket',
        region: 'eu-west-3',
      },
    },
    [{ name: 'release', label: 'Release', widget: 'number', value_type: 'int', required: false }],
  );

  // The bucket and the other options are inherited from the site level
  config.collections[0].fields[1].media_libraries = { aws_s3: { prefix: '{{fields.release}}/' } };
  test.use({ config });

  test('waits for the field to be filled in, then stays in the folder it names', async ({
    cms,
    page,
  }) => {
    const s3 = new MockS3({ bucket: 'e2e-bucket', region: 'eu-west-3', baseURL: S3_URL });
    const balloon = createPNG({ color: [0, 128, 255] });

    s3.put({ '12/sunset.png': SUNSET, '13/kite.png': KITE });
    await s3.install(page);
    await cms.open();
    await cms.signIn();

    const { editor, cover, dialog } = await openSelectImageDialog(page, 'Amazon S3');

    await expect(dialog.getByText('Fill in the fields this location depends on')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Upload' })).toBeHidden();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();

    await editor.getByRole('spinbutton', { name: 'Release' }).fill('12');
    await cover.getByRole('button', { name: 'Browse' }).click();
    await dialog.getByRole('option', { name: 'Amazon S3' }).click();
    await enterCredential(dialog, 'Amazon S3', s3.secretAccessKey);
    await expect(
      dialog.getByRole('listbox', { name: 'Available Images' }).getByRole('option'),
    ).toHaveText(['sunset.png']);

    await chooseFiles(dialog.getByRole('button', { name: 'Upload' }), {
      name: 'balloon.png',
      mimeType: 'image/png',
      buffer: balloon,
    });
    await expect.poll(() => s3.objects.get('12/balloon.png')?.body).toEqual(balloon);
    await dialog.getByRole('button', { name: 'Insert' }).click();
    await expect(cover.getByRole('textbox', { name: 'Cover' })).toHaveText(
      `${S3_URL}/12/balloon.png`,
    );
    expect(s3.refused).toEqual([]);
  });
});

test.describe('Amazon S3 with a file name made of an entry field', () => {
  const config = createConfig(
    {
      aws_s3: {
        access_key_id: 'AKIAE2ETESTKEY000000',
        bucket: 'e2e-bucket',
        region: 'eu-west-3',
      },
    },
    [{ name: 'release', label: 'Release', widget: 'number', value_type: 'int', required: false }],
  );

  config.collections[0].fields[1].media_libraries = {
    all: { filename_template: 'guestpic{{release}}' },
  };
  test.use({ config });

  test('names an uploaded file after the field, as filled in at the time', async ({
    cms,
    page,
  }) => {
    const s3 = new MockS3({ bucket: 'e2e-bucket', region: 'eu-west-3', baseURL: S3_URL });
    const balloon = createPNG({ color: [0, 128, 255] });

    await s3.install(page);
    await cms.open();
    await cms.signIn();

    const { editor, cover, dialog } = await openSelectImageDialog(page, 'Amazon S3');

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await editor.getByRole('spinbutton', { name: 'Release' }).fill('521');
    await cover.getByRole('button', { name: 'Browse' }).click();
    await dialog.getByRole('option', { name: 'Amazon S3' }).click();
    await enterCredential(dialog, 'Amazon S3', s3.secretAccessKey);

    await chooseFiles(dialog.getByRole('button', { name: 'Upload' }), {
      name: 'balloon.png',
      mimeType: 'image/png',
      buffer: balloon,
    });
    await expect.poll(() => s3.objects.get('guestpic521.png')?.body).toEqual(balloon);
    await dialog.getByRole('button', { name: 'Insert' }).click();
    await expect(cover.getByRole('textbox', { name: 'Cover' })).toHaveText(
      `${S3_URL}/guestpic521.png`,
    );
    expect(s3.refused).toEqual([]);
  });
});

test.describe('Cloudflare R2', () => {
  test.use({
    config: createConfig({
      cloudflare_r2: {
        access_key_id: 'AKIAE2ETESTKEY000000',
        account_id: 'e2e-account',
        bucket: 'e2e-bucket',
        public_url: 'https://cdn.example.com',
      },
    }),
  });

  test('picks an image, which the entry links to at its public URL', async ({ cms, page }) => {
    // R2 is addressed with the bucket in the path, and signed for the `auto` region
    const r2 = new MockS3({
      bucket: 'e2e-bucket',
      region: 'auto',
      baseURL: 'https://e2e-account.r2.cloudflarestorage.com/e2e-bucket',
      publicURL: 'https://cdn.example.com',
    });

    r2.put({ 'sunset.png': SUNSET });
    await r2.install(page);
    await cms.open();
    await cms.signIn();

    const { cover, dialog } = await openSelectImageDialog(page, 'Cloudflare R2');

    await enterCredential(dialog, 'Cloudflare R2', r2.secretAccessKey);
    await selectOption(
      dialog
        .getByRole('listbox', { name: 'Available Images' })
        .getByRole('option', { name: 'sunset.png' }),
    );
    await dialog.getByRole('button', { name: 'Insert' }).click();

    await expect(cover.getByRole('textbox', { name: 'Cover' })).toHaveText(
      'https://cdn.example.com/sunset.png',
    );
    expect(r2.refused).toEqual([]);
  });
});

/**
 * S3 endpoint of the Neon branch, as shown as `AWS_ENDPOINT_URL_S3` in the Neon Console.
 */
const NEON_ENDPOINT = 'https://br-e2e-branch-a1b2c3d4.storage.c-1.us-east-2.aws.neon.tech';

test.describe('Neon Object Storage', () => {
  test.use({
    config: createConfig({
      neon_object_storage: {
        access_key_id: 'nak_live_0123456789abcdef0123456789abcdef',
        bucket: 'e2e-bucket',
        endpoint: NEON_ENDPOINT,
      },
    }),
  });

  test('picks an image, which the entry links to at the branch endpoint', async ({ cms, page }) => {
    // Neon is addressed with the bucket in the path, and signed for the region in the endpoint’s
    // hostname. A `public_read` bucket serves its objects at the same URL without a signature.
    const neon = new MockS3({
      bucket: 'e2e-bucket',
      region: 'us-east-2',
      baseURL: `${NEON_ENDPOINT}/e2e-bucket`,
    });

    neon.accessKeyId = 'nak_live_0123456789abcdef0123456789abcdef';
    neon.secretAccessKey = `nsk_live_${'0123456789abcdef'.repeat(4)}`;
    neon.put({ 'sunset.png': SUNSET });
    await neon.install(page);
    await cms.open();
    await cms.signIn();

    const { cover, dialog } = await openSelectImageDialog(page, 'Neon Object Storage');

    await enterCredential(dialog, 'Neon Object Storage', neon.secretAccessKey);
    await selectOption(
      dialog
        .getByRole('listbox', { name: 'Available Images' })
        .getByRole('option', { name: 'sunset.png' }),
    );
    await dialog.getByRole('button', { name: 'Insert' }).click();

    await expect(cover.getByRole('textbox', { name: 'Cover' })).toHaveText(
      `${NEON_ENDPOINT}/e2e-bucket/sunset.png`,
    );
    expect(neon.refused).toEqual([]);
  });
});

test.describe('Azure Blob Storage', () => {
  test.use({
    config: createConfig({
      azure_blob_storage: { account_name: 'e2eaccount', container: 'media', prefix: 'blog' },
    }),
  });

  /** @type {MockAzureBlobStorage} */
  let azure;

  test.beforeEach(async ({ cms, page }) => {
    azure = new MockAzureBlobStorage({ accountName: 'e2eaccount', container: 'media' });
    azure.put({ 'blog/sunset.png': SUNSET, 'elsewhere/kite.png': KITE });
    await azure.install(page);
    await cms.open();
    await cms.signIn();
  });

  test.afterEach(() => {
    // Every request carries the SAS token
    expect(azure.refused).toEqual([]);
  });

  test('picks an image, which the entry links to without the SAS token', async ({ page }) => {
    const { cover, dialog } = await openSelectImageDialog(page, 'Azure Blob Storage');

    await enterCredential(dialog, 'Azure Blob Storage', azure.sasToken);

    const images = dialog.getByRole('listbox', { name: 'Available Images' });

    // Only the blobs under the prefix are listed
    await expect(images.getByRole('option')).toHaveCount(1);
    await selectOption(images.getByRole('option', { name: 'sunset.png' }));
    await dialog.getByRole('button', { name: 'Insert' }).click();

    // The token expires, so it’s left out of the link
    await expect(cover.getByRole('textbox', { name: 'Cover' })).toHaveText(
      'https://e2eaccount.blob.core.windows.net/media/blog/sunset.png',
    );
  });

  test('uploads, replaces, renames and deletes a file in the asset library', async ({ page }) => {
    await page.getByRole('radio', { name: 'Assets' }).click();
    await page.getByRole('option', { name: /^Azure Blob Storage/ }).click();
    await enterCredential(page.getByRole('main'), 'Azure Blob Storage', azure.sasToken);
    await expect(page.getByRole('row', { name: 'sunset.png' })).toBeVisible();

    await chooseFiles(page.getByRole('button', { name: 'Upload New Assets' }), {
      name: 'kite.png',
      mimeType: 'image/png',
      buffer: KITE,
    });
    await expect.poll(() => azure.objects.get('blog/kite.png')?.body).toEqual(KITE);
    await expect(page.getByRole('row', { name: 'kite.png' })).toBeVisible();

    await page.getByRole('row', { name: 'kite.png' }).click();
    await page.getByRole('button', { name: 'Show Edit Options' }).click();
    await chooseFiles(page.getByRole('menuitem', { name: 'Replace Asset' }), {
      name: 'evening.png',
      mimeType: 'image/png',
      buffer: SUNSET,
    });

    const replaceDialog = page.getByRole('alertdialog', { name: 'Replace Asset' });

    await expect(replaceDialog).toContainText('kite.png');
    await expect(replaceDialog.getByRole('listitem')).toContainText('evening.png');
    expect(azure.objects.get('blog/kite.png')?.body).toEqual(KITE);
    await replaceDialog.getByRole('button', { name: 'Replace' }).click();
    await expect.poll(() => azure.objects.get('blog/kite.png')?.body).toEqual(SUNSET);

    await page.getByRole('row', { name: 'sunset.png' }).click();
    await page.getByRole('button', { name: 'Show Edit Options' }).click();
    await page.getByRole('menuitem', { name: /^Rename/ }).click();
    await page
      .getByRole('dialog', { name: /Rename/ })
      .getByRole('textbox')
      .fill('dusk.png');
    await page
      .getByRole('dialog', { name: /Rename/ })
      .getByRole('button', { name: 'Rename' })
      .click();
    await expect.poll(() => azure.objects.get('blog/dusk.png')?.body).toEqual(SUNSET);
    await expect.poll(() => azure.objects.has('blog/sunset.png')).toBe(false);

    await page.getByRole('row', { name: 'dusk.png' }).click();
    await page.getByRole('button', { name: 'Delete Selected Asset' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect.poll(() => azure.objects.has('blog/dusk.png')).toBe(false);
  });
});

test.describe('Uploadcare', () => {
  test.use({
    config: createConfig({ uploadcare: { config: { publicKey: 'e2epublickey00000000' } } }),
  });

  /** @type {MockUploadcare} */
  let uploadcare;

  test.beforeEach(async ({ cms, page }) => {
    uploadcare = new MockUploadcare();
    uploadcare.add('sunset.png', SUNSET);
    await uploadcare.install(page);
    await cms.open();
    await cms.signIn();
  });

  test.afterEach(() => {
    // Every request carries the keys, and every upload is signed
    expect(uploadcare.refused).toEqual([]);
  });

  test('picks an image, which the entry links to on the CDN', async ({ page }) => {
    const { cover, dialog } = await openSelectImageDialog(page, 'Uploadcare');

    await enterCredential(dialog, 'Uploadcare', uploadcare.secretKey);
    await selectOption(
      dialog
        .getByRole('listbox', { name: 'Available Images' })
        .getByRole('option', { name: 'sunset.png' }),
    );
    await dialog.getByRole('button', { name: 'Insert' }).click();

    await expect(cover.getByRole('textbox', { name: 'Cover' })).toHaveText(
      `https://ucarecdn.com/${uploadcare.files[0].uuid}/`,
    );
  });

  test('uploads an image with a signature, and picks it', async ({ page }) => {
    const { cover, dialog } = await openSelectImageDialog(page, 'Uploadcare');

    await enterCredential(dialog, 'Uploadcare', uploadcare.secretKey);
    await expect(dialog.getByRole('option', { name: 'sunset.png' })).toBeVisible();

    await chooseFiles(dialog.getByRole('button', { name: 'Upload' }), {
      name: 'kite.png',
      mimeType: 'image/png',
      buffer: KITE,
    });
    await expect
      .poll(() => uploadcare.files.map(({ name }) => name))
      .toEqual(['sunset.png', 'kite.png']);
    expect(uploadcare.files[1].body).toEqual(KITE);
    await expect(dialog.getByRole('option', { name: 'kite.png' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await dialog.getByRole('button', { name: 'Insert' }).click();
    await expect(cover.getByRole('textbox', { name: 'Cover' })).toHaveText(
      `https://ucarecdn.com/${uploadcare.files[1].uuid}/`,
    );
  });

  test('uploads an image to a project on its own CDN subdomain', async ({ page }) => {
    // Newer projects serve their files from a subdomain, which the upload response doesn’t tell
    uploadcare.cdnOrigin = 'https://e2e.ucarecd.net';

    const { cover, dialog } = await openSelectImageDialog(page, 'Uploadcare');

    await enterCredential(dialog, 'Uploadcare', uploadcare.secretKey);

    await chooseFiles(dialog.getByRole('button', { name: 'Upload' }), {
      name: 'kite.png',
      mimeType: 'image/png',
      buffer: KITE,
    });
    await expect(dialog.getByRole('option', { name: 'kite.png' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await dialog.getByRole('button', { name: 'Insert' }).click();
    await expect(cover.getByRole('textbox', { name: 'Cover' })).toHaveText(
      `https://e2e.ucarecd.net/${uploadcare.files[1].uuid}/`,
    );
  });

  test('deletes a file in the asset library', async ({ page }) => {
    await page.getByRole('radio', { name: 'Assets' }).click();
    await page.getByRole('option', { name: /^Uploadcare/ }).click();
    await enterCredential(page.getByRole('main'), 'Uploadcare', uploadcare.secretKey);
    await page.getByRole('row', { name: 'sunset.png' }).click();
    await page.getByRole('button', { name: 'Delete Selected Asset' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();

    await expect.poll(() => uploadcare.files).toEqual([]);
    await expect(page.getByRole('row', { name: 'sunset.png' })).toHaveCount(0);
  });
});

test.describe('Cloudinary', () => {
  test.use({
    config: createConfig(
      { cloudinary: { config: { cloud_name: 'e2e-cloud', api_key: '123456789012345' } } },
      [
        {
          name: 'gallery',
          label: 'Gallery',
          widget: 'image',
          multiple: true,
          max: 3,
          required: false,
        },
      ],
    ),
  });

  /** @type {MockCloudinary} */
  let cloudinary;

  test.beforeEach(async ({ cms, page }) => {
    cloudinary = new MockCloudinary();
    cloudinary.add('sunset.png', SUNSET);
    await cloudinary.install(page);
    await cms.open();
    await cms.signIn();
  });

  test('picks an image with the media library widget', async ({ page }) => {
    const { cover, dialog } = await openSelectImageDialog(page, 'Cloudinary');

    // The user signs in to Cloudinary in a new tab first, so the widget can use the session
    const [loginTab] = await Promise.all([
      page.waitForEvent('popup'),
      dialog.getByRole('button', { name: 'Activate Cloudinary' }).click(),
    ]);

    await loginTab.close();

    // The widget opens in a dialog, and is told what to show
    const widget = page.frameLocator('iframe#cloudinary-iframe');

    await widget.getByRole('button', { name: 'Insert sunset.png' }).click();
    await expect(cover.getByRole('textbox', { name: 'Cover' })).toHaveText(
      'https://res.cloudinary.com/e2e-cloud/image/upload/v1/sunset.png',
    );
    // The widget is loaded for the cloud, and configured for the field
    expect(Object.fromEntries(cloudinary.widgetParams[0])).toMatchObject({
      cloud_name: 'e2e-cloud',
      api_key: '123456789012345',
    });
    await expect
      .poll(() => cloudinary.widgetConfigs.at(-1))
      .toMatchObject({ multiple: false, folder: { path: '', resource_type: 'image' } });
  });

  test('tells the widget a multiple image field takes several images', async ({ page }) => {
    await page.getByRole('button', { name: 'Create New Entry' }).first().click();
    await page
      .getByRole('group', { name: '“\u2068Gallery\u2069” Field' })
      .getByRole('button', { name: 'Browse' })
      .click();

    const dialog = page.getByRole('dialog', { name: 'Select Image' });

    await dialog.getByRole('option', { name: 'Cloudinary' }).click();

    const [loginTab] = await Promise.all([
      page.waitForEvent('popup'),
      dialog.getByRole('button', { name: 'Activate Cloudinary' }).click(),
    ]);

    await loginTab.close();
    await expect
      .poll(() => cloudinary.widgetConfigs.at(-1))
      .toMatchObject({
        multiple: true,
        max_files: 3,
      });
  });
});

test.describe('ImageKit', () => {
  test.use({
    config: createConfig(
      {
        imagekit: {
          url_endpoint: 'https://ik.imagekit.io/e2e',
          config: { initialView: { folderPath: '/blog' } },
        },
      },
      [
        {
          name: 'gallery',
          label: 'Gallery',
          widget: 'image',
          multiple: true,
          max: 3,
          required: false,
        },
      ],
    ),
  });

  /** @type {MockImageKit} */
  let imagekit;

  test.beforeEach(async ({ cms, page }) => {
    imagekit = new MockImageKit();
    imagekit.add('sunset.png', SUNSET);
    await imagekit.install(page);
    await cms.open();
    await cms.signIn();
  });

  test('picks an image with the media library widget', async ({ page }) => {
    const { cover, dialog } = await openSelectImageDialog(page, 'ImageKit');

    await dialog.getByRole('button', { name: 'Open ImageKit' }).click();

    // The widget opens in a dialog, and is told what to show
    const widget = page.frameLocator('iframe#imagekit-iframe');

    await widget.getByRole('button', { name: 'Insert sunset.png' }).click();
    await expect(cover.getByRole('textbox', { name: 'Cover' })).toHaveText(
      'https://ik.imagekit.io/e2e/sunset.png',
    );
    // The configured initial view goes in the URL, and the settings are sent once loaded
    expect(
      JSON.parse(atob(/** @type {string} */ (imagekit.widgetParams[0].get('mlWidgetInitialView')))),
    ).toEqual({ folderPath: '/blog' });
    expect(imagekit.widgetSettings.at(-1)).toMatchObject({
      multiple: false,
      initialView: { folderPath: '/blog' },
    });
  });

  test('tells the widget a multiple image field takes several images', async ({ page }) => {
    await page.getByRole('button', { name: 'Create New Entry' }).first().click();
    await page
      .getByRole('group', { name: /Gallery/ })
      .getByRole('button', { name: 'Browse' })
      .click();

    const dialog = page.getByRole('dialog', { name: 'Select Image' });

    await dialog.getByRole('option', { name: 'ImageKit' }).click();
    await dialog.getByRole('button', { name: 'Open ImageKit' }).click();
    await expect
      .poll(() => imagekit.widgetSettings.at(-1))
      .toMatchObject({ multiple: true, maxFiles: 3 });

    // Closing the widget leaves the dialog open
    await page
      .frameLocator('iframe#imagekit-iframe')
      .getByRole('button', { name: 'Close' })
      .click();
    await expect(page.locator('iframe#imagekit-iframe')).toBeHidden();
    await expect(dialog).toBeVisible();
  });
});
