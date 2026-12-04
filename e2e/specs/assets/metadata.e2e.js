import { MEDIA_CONFIG, MEDIA_FILES } from '../../fixtures/configs/media.js';
import { createPNG } from '../../fixtures/files.js';
import { expect, test } from '../../fixtures/test.js';
import { listedAssets, openEntry, openFolder } from '../../fixtures/ui.js';

/**
 * @import { Page } from '@playwright/test';
 * @import { CMS } from '../../fixtures/test.js';
 */

test.use({ config: MEDIA_CONFIG });

/**
 * Metadata of the stock photo `static/uploads/sunset.png`.
 */
const SUNSET_METADATA = `${JSON.stringify({
  credit: 'Photo by <a href="https://unsplash.com/@jane">Jane</a> on Unsplash',
  source: { service: 'unsplash', id: 'abc' },
})}\n`;

/**
 * Metadata of an image that was deleted outside the CMS, leaving its metadata behind.
 */
const ORPHAN_METADATA = `${JSON.stringify({ credit: 'Photo by Joe' })}\n`;

test.beforeEach(async ({ cms, page }) => {
  await cms.open();
  await cms.seed({
    ...MEDIA_FILES,
    '.sveltia/media/static/uploads/sunset.png.json': SUNSET_METADATA,
    '.sveltia/media/static/uploads/kite.png.json': ORPHAN_METADATA,
  });
  await cms.signIn();
  await page.getByRole('radio', { name: 'Assets' }).click();
  await openFolder(page, /Global Assets/);
});

/**
 * Choose an item in the Edit Options menu of the given asset.
 * @param {Page} page Page.
 * @param {CMS} cms CMS fixture.
 * @param {string} name Asset name.
 * @param {string} item Menu item name.
 */
const chooseEditOption = async (page, cms, name, item) => {
  await page.getByRole('row', { name }).click();
  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Show Edit Options' }),
    page.getByRole('menuitem', { name: item }),
  );
};

test('moves the metadata of an asset along with it', async ({ cms, page }) => {
  // The metadata folder isn’t listed as assets
  await expect
    .poll(() => listedAssets(page))
    .toEqual(['forest.png', 'guide.txt', 'ocean.png', 'sunset.png']);

  await chooseEditOption(page, cms, 'sunset.png', 'Move Asset');

  const dialog = page.getByRole('dialog', { name: /^Move/ });

  await dialog.getByRole('treeitem', { name: 'Projects' }).click();
  await dialog.getByRole('button', { name: 'Move' }).click();

  await expect
    .poll(async () => (await cms.readRepo())['.sveltia/media/static/projects/sunset.png.json'])
    .toBe(SUNSET_METADATA);
  expect((await cms.readRepo())['.sveltia/media/static/uploads/sunset.png.json']).toBeUndefined();
});

test('renames the metadata of an asset along with it', async ({ cms, page }) => {
  await chooseEditOption(page, cms, 'sunset.png', 'Rename Asset');

  const dialog = page.getByRole('dialog', { name: /Rename.*sunset\.png/ });

  await dialog.getByRole('textbox').fill('dusk.png');
  await dialog.getByRole('button', { name: 'Rename' }).click();

  await expect
    .poll(async () => (await cms.readRepo())['.sveltia/media/static/uploads/dusk.png.json'])
    .toBe(SUNSET_METADATA);
  expect((await cms.readRepo())['.sveltia/media/static/uploads/sunset.png.json']).toBeUndefined();

  // Renamed again, the metadata is found where it was moved to
  await chooseEditOption(page, cms, 'dusk.png', 'Rename Asset');
  await page
    .getByRole('dialog', { name: /Rename.*dusk\.png/ })
    .getByRole('textbox')
    .fill('eve.png');
  await page
    .getByRole('dialog', { name: /Rename/ })
    .getByRole('button', { name: 'Rename' })
    .click();

  await expect
    .poll(async () => (await cms.readRepo())['.sveltia/media/static/uploads/eve.png.json'])
    .toBe(SUNSET_METADATA);
  expect((await cms.readRepo())['.sveltia/media/static/uploads/dusk.png.json']).toBeUndefined();
});

test('deletes the metadata of an asset along with it', async ({ cms, page }) => {
  await page.getByRole('row', { name: 'sunset.png' }).click();
  await page.getByRole('button', { name: 'Delete Selected Asset' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();

  await expect.poll(() => listedAssets(page)).toEqual(['forest.png', 'guide.txt', 'ocean.png']);
  await expect
    .poll(async () => Object.keys(await cms.readRepo()).filter((p) => p.startsWith('.sveltia/')))
    .toEqual(['.sveltia/media/static/uploads/kite.png.json']);
});

test('keeps the metadata of an asset replaced with another file', async ({ cms, page }) => {
  // Unlike the seeded image, which is orange
  const newSunset = createPNG({ color: [40, 80, 160] });

  await chooseEditOption(page, cms, 'sunset.png', 'Replace Asset');

  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page
      .getByRole('dialog', { name: /Replace.*sunset\.png/ })
      .getByRole('button', { name: /Choose File/ })
      .click(),
  ]);

  await chooser.setFiles({ name: 'new-sunset.png', mimeType: 'image/png', buffer: newSunset });
  await page
    .getByRole('alertdialog', { name: 'Replace Asset' })
    .getByRole('button', { name: 'Replace' })
    .click();

  await expect.poll(() => cms.readRepoFile('static/uploads/sunset.png')).toEqual(newSunset);
  expect((await cms.readRepo())['.sveltia/media/static/uploads/sunset.png.json']).toBe(
    SUNSET_METADATA,
  );
});

test('deletes the metadata left behind where a new asset is uploaded', async ({ cms, page }) => {
  const kite = createPNG({ color: [0, 128, 255] });

  await page.getByRole('button', { name: 'Upload New Assets' }).click();

  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page
      .getByRole('dialog', { name: 'Upload New Assets' })
      .getByRole('button', { name: 'Choose Files' })
      .click(),
  ]);

  await chooser.setFiles([{ name: 'kite.png', mimeType: 'image/png', buffer: kite }]);
  await page
    .getByRole('alertdialog', { name: 'Upload New Assets' })
    .getByRole('button', { name: 'Upload' })
    .click();

  await expect.poll(() => cms.readRepoFile('static/uploads/kite.png')).toEqual(kite);
  // The new image doesn’t take over the credit of the one deleted outside the CMS
  expect((await cms.readRepo())['.sveltia/media/static/uploads/kite.png.json']).toBeUndefined();
  expect((await cms.readRepo())['.sveltia/media/static/uploads/sunset.png.json']).toBe(
    SUNSET_METADATA,
  );
});

test('shows the credit and source of an asset, and finds it by its credit', async ({ page }) => {
  await page.getByRole('row', { name: 'sunset.png' }).click();

  const info = page.getByRole('group', { name: 'Asset Info' });

  await expect(info).toContainText('Photo by Jane on Unsplash');
  await expect(info.getByRole('link', { name: 'Jane' })).toHaveAttribute('target', '_blank');
  await expect(info).toContainText('Unsplash');
  // Editing takes the `metadata` option
  await expect(info.getByRole('button', { name: 'Edit Metadata' })).toHaveCount(0);

  await page.getByRole('searchbox', { name: 'Search for assets…' }).fill('jane');

  const results = page.getByRole('main').getByRole('grid', { name: 'Assets' }).getByRole('row');

  await expect(results).toHaveCount(1);
  await expect(results.first()).toHaveAccessibleName(/sunset\.png$/);
});

test.describe('with the metadata option', () => {
  test.use({
    config: { ...MEDIA_CONFIG, media_libraries: { default: { config: { metadata: true } } } },
  });

  test('edits the credit and alternative text of an asset', async ({ cms, page }) => {
    await page.getByRole('row', { name: 'sunset.png' }).click();
    await page
      .getByRole('group', { name: 'Asset Info' })
      .getByRole('button', { name: 'Edit Metadata' })
      .click();

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });

    await dialog.getByRole('textbox', { name: 'Credit' }).fill('Photo by Joe');
    await dialog.getByRole('textbox', { name: 'Alternative Text' }).fill('A sunset over the sea');
    await dialog.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => (await cms.readRepo())['.sveltia/media/static/uploads/sunset.png.json'])
      .toBe(
        `${JSON.stringify(
          {
            credit: 'Photo by Joe',
            source: { service: 'unsplash', id: 'abc' },
            alt: { _default: 'A sunset over the sea' },
          },
          null,
          2,
        )}\n`,
      );
    await expect(page.getByRole('group', { name: 'Asset Info' })).toContainText(
      'A sunset over the sea',
    );
  });

  test('sets the focal point of an image, and resets it', async ({ cms, page }) => {
    const info = page.getByRole('group', { name: 'Asset Info' });
    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });

    /**
     * Read the metadata file of the image.
     * @returns {Promise<Record<string, any>>} Metadata.
     */
    const readMetadata = async () =>
      JSON.parse((await cms.readRepo())['.sveltia/media/static/uploads/sunset.png.json']);

    await page.getByRole('row', { name: 'sunset.png' }).click();
    await info.getByRole('button', { name: 'Edit Metadata' }).click();

    const slider = dialog.getByRole('slider', { name: 'Focal Point' });

    await expect(slider).toHaveAttribute('aria-valuetext', '50% from the left, 50% from the top');
    await slider.focus();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+ArrowUp');
    await expect(slider).toHaveAttribute('aria-valuetext', '100% from the left, 40% from the top');
    await dialog.getByRole('button', { name: 'Save' }).click();

    await expect.poll(readMetadata).toEqual({
      credit: 'Photo by <a href="https://unsplash.com/@jane">Jane</a> on Unsplash',
      source: { service: 'unsplash', id: 'abc' },
      focus: { x: 100, y: 40 },
    });
    await expect(info).toContainText('100% from the left, 40% from the top');

    // The center is where the point is when none is set, so it’s removed from the file
    await info.getByRole('button', { name: 'Edit Metadata' }).click();
    await dialog.getByRole('button', { name: 'Reset to Center' }).click();
    await dialog.getByRole('button', { name: 'Save' }).click();

    await expect.poll(async () => (await readMetadata()).focus).toBeUndefined();
    await expect(info).not.toContainText('from the left');
  });

  test('clears the metadata of an asset replaced with another file if asked', async ({
    cms,
    page,
  }) => {
    const newSunset = createPNG({ color: [40, 80, 160] });

    await chooseEditOption(page, cms, 'sunset.png', 'Replace Asset');

    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page
        .getByRole('dialog', { name: /Replace.*sunset\.png/ })
        .getByRole('button', { name: /Choose File/ })
        .click(),
    ]);

    await chooser.setFiles({ name: 'new-sunset.png', mimeType: 'image/png', buffer: newSunset });

    const dialog = page.getByRole('alertdialog', { name: 'Replace Asset' });

    const checkbox = dialog.getByRole('checkbox', {
      name: 'Clear the credit, tags and other metadata',
    });

    await checkbox.click();
    await expect(checkbox).toBeChecked();
    await dialog.getByRole('button', { name: 'Replace' }).click();

    await expect.poll(() => cms.readRepoFile('static/uploads/sunset.png')).toEqual(newSunset);
    expect((await cms.readRepo())['.sveltia/media/static/uploads/sunset.png.json']).toBeUndefined();
  });
});

test.describe('with tags', () => {
  test.use({
    config: { ...MEDIA_CONFIG, media_libraries: { default: { config: { metadata: true } } } },
  });

  test('gives an asset tags of the user’s own, and finds it by a tag', async ({ cms, page }) => {
    await page.getByRole('row', { name: 'sunset.png' }).click();
    await page
      .getByRole('group', { name: 'Asset Info' })
      .getByRole('button', { name: 'Edit Metadata' })
      .click();

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });
    const newTag = dialog.getByRole('textbox', { name: 'New Tag' });

    await newTag.fill('evening');
    await newTag.press('Enter');
    await newTag.fill('sky');
    await dialog.getByRole('button', { name: 'Add Tag' }).click();
    await dialog.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => {
        const text = (await cms.readRepo())['.sveltia/media/static/uploads/sunset.png.json'];

        return text ? JSON.parse(text).tags : undefined;
      })
      .toEqual(['evening', 'sky']);
    await expect(page.getByRole('group', { name: 'Asset Info' })).toContainText('evening, sky');

    await page.getByRole('searchbox', { name: 'Search for assets…' }).fill('evening');

    const results = page.getByRole('main').getByRole('grid', { name: 'Assets' }).getByRole('row');

    await expect(results).toHaveCount(1);
    await expect(results.first()).toHaveAccessibleName(/sunset\.png$/);
  });
});

test.describe('with tags from a collection', () => {
  test.use({
    config: {
      ...MEDIA_CONFIG,
      collections: [
        ...MEDIA_CONFIG.collections,
        {
          name: 'tags',
          label: 'Tags',
          folder: 'content/tags',
          create: true,
          fields: [{ name: 'title', label: 'Title' }],
        },
      ],
      media_libraries: {
        default: {
          config: { metadata: true, tags: { collection: 'tags', display_fields: ['title'] } },
        },
      },
    },
  });

  test.beforeEach(async ({ cms }) => {
    await cms.seed({ 'content/tags/farm.md': '---\ntitle: Farm Life\n---\n' });
  });

  test('gives an asset the tags of the collection alone', async ({ cms, page }) => {
    await page.reload();
    await page.getByRole('radio', { name: 'Assets' }).click();
    await page.getByRole('option', { name: /Global Assets/ }).click();
    await page.getByRole('row', { name: 'sunset.png' }).click();
    await page
      .getByRole('group', { name: 'Asset Info' })
      .getByRole('button', { name: 'Edit Metadata' })
      .click();

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });

    await expect(dialog.getByRole('textbox', { name: 'New Tag' })).toHaveCount(0);
    await dialog.getByRole('combobox', { name: 'Tags' }).click();
    await page.getByRole('option', { name: 'Farm Life' }).click();
    await dialog.getByRole('button', { name: 'Save' }).click();

    // The entry slug is saved, and the title shown
    await expect
      .poll(async () => {
        const text = (await cms.readRepo())['.sveltia/media/static/uploads/sunset.png.json'];

        return text ? JSON.parse(text).tags : undefined;
      })
      .toEqual(['farm']);
    await expect(page.getByRole('group', { name: 'Asset Info' })).toContainText('Farm Life');
  });
});

test.describe('with custom properties', () => {
  test.use({
    config: {
      ...MEDIA_CONFIG,
      media_libraries: {
        default: {
          config: {
            metadata: true,
            fields: [
              { name: 'location', label: 'Location' },
              { name: 'year', label: 'Year', widget: 'number' },
            ],
          },
        },
      },
    },
  });

  test('edits the custom properties of an asset, and finds it by one', async ({ cms, page }) => {
    await page.getByRole('row', { name: 'sunset.png' }).click();

    const info = page.getByRole('group', { name: 'Asset Info' });

    await info.getByRole('button', { name: 'Edit Metadata' }).click();

    const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });

    await dialog.getByRole('textbox', { name: 'Location' }).fill('Okinawa');
    await dialog.getByRole('textbox', { name: 'Year' }).fill('2024');
    await dialog.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => {
        const text = (await cms.readRepo())['.sveltia/media/static/uploads/sunset.png.json'];

        return text ? JSON.parse(text).fields : undefined;
      })
      .toEqual({ location: 'Okinawa', year: 2024 });
    await expect(info).toContainText('Okinawa');

    await page.getByRole('searchbox', { name: 'Search for assets…' }).fill('okinawa');

    const results = page.getByRole('main').getByRole('grid', { name: 'Assets' }).getByRole('row');

    await expect(results).toHaveCount(1);
    await expect(results.first()).toHaveAccessibleName(/sunset\.png$/);
  });
});

test('copies the metadata of an image stored with an entry when duplicating it', async ({
  cms,
  page,
}) => {
  const heroMetadata = `${JSON.stringify({
    credit: 'Photo by <a href="https://www.pexels.com/@ana">Ana</a> on Pexels',
    source: { service: 'pexels', id: '101' },
    alt: { _default: 'A hero' },
  })}\n`;

  await cms.seed({ '.sveltia/media/content/posts/hello/hero.png.json': heroMetadata });
  await page.reload();
  await page.getByRole('radio', { name: 'Contents' }).click();

  const editor = await openEntry(page, 'Hello', { collection: 'Posts' });

  await cms.chooseMenuItem(
    page.getByRole('button', { name: 'Show Editor Options' }),
    page.getByRole('menuitem', { name: 'Duplicate Entry' }),
  );
  await expect(page.getByRole('status').filter({ hasText: 'Entry duplicated' })).toBeVisible();
  await editor.getByRole('textbox', { name: 'Title' }).fill('Hello Again');
  await editor.getByRole('button', { name: 'Save' }).click();

  // The copied image keeps the credit and the rest, which the original keeps as well
  await expect
    .poll(async () => (await cms.readRepo())['content/posts/hello-again/index.md'])
    .toBe('---\ntitle: Hello Again\ncover: hero.png\n---\n');

  const files = await cms.readRepo();

  expect(JSON.parse(files['.sveltia/media/content/posts/hello-again/hero.png.json'])).toEqual(
    JSON.parse(heroMetadata),
  );
  expect(files['.sveltia/media/content/posts/hello/hero.png.json']).toBe(heroMetadata);
});
