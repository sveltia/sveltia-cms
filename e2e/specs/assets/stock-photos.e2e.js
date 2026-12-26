import { createPNG } from '../../fixtures/files.js';
import { expect, test } from '../../fixtures/test.js';
import { getEditor } from '../../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 */

/**
 * Blog with an image field, which offers the stock photo services in its Select Image dialog.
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
        { name: 'cover', label: 'Cover', widget: 'image', required: false },
      ],
    },
  ],
};

/**
 * A made-up Pexels API key in the format the CMS expects: 56 alphanumeric characters.
 */
const PEXELS_API_KEY = 'e2e'.padEnd(56, '0');

/**
 * Photos listed by the mocked Pexels API.
 */
const PEXELS_PHOTOS = [
  { id: 101, name: 'red-barn', photographer: 'Ana Lima', color: [200, 30, 30] },
  { id: 102, name: 'green-field', photographer: 'Ben Ito', color: [30, 200, 30] },
].map(({ id, name, photographer, color }) => ({
  id,
  url: `https://www.pexels.com/photo/${name}-${id}/`,
  alt: name.replace('-', ' '),
  photographer,
  src: {
    medium: `https://images.pexels.com/photos/${id}/medium.png`,
    large2x: `https://images.pexels.com/photos/${id}/large.png`,
  },
  image: createPNG({ color: /** @type {[number, number, number]} */ (color) }),
}));

/**
 * Photos returned by the mocked Wikimedia Commons API.
 */
const COMMONS_PHOTOS = [
  { pageid: 201, name: 'Barn', color: [120, 40, 40] },
  { pageid: 202, name: 'Meadow', color: [40, 120, 40] },
].map(({ pageid, name, color }, i) => ({
  pageid,
  title: `File:${name}.png`,
  index: i + 1,
  imageinfo: [
    {
      thumburl: `https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/${name}.png/1920px-${name}.png`,
      descriptionurl: `https://commons.wikimedia.org/wiki/File:${name}.png`,
      extmetadata: {
        Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:Cleo">Cleo Roy</a>' },
        LicenseShortName: { value: 'CC BY 4.0' },
        LicenseUrl: { value: 'https://creativecommons.org/licenses/by/4.0' },
        ImageDescription: { value: `<b>${name}</b> in summer` },
      },
    },
  ],
  image: createPNG({ color: /** @type {[number, number, number]} */ (color) }),
}));

test.use({ config: CONFIG });

/**
 * Serve the Wikimedia Commons API and thumbnails from {@link COMMONS_PHOTOS}.
 * @param {Page} page Page.
 * @returns {Promise<URL[]>} API requests made, filled in as they’re made.
 */
const mockCommons = async (page) => {
  /** @type {URL[]} */
  const requests = [];

  await page.route('https://commons.wikimedia.org/w/api.php**', (route) => {
    const url = new URL(route.request().url());
    const search = url.searchParams.get('gsrsearch') ?? '';

    requests.push(url);

    // The featured pictures are listed unless there are terms in front of the filters
    const [term] = search.startsWith('incategory:') ? [''] : search.split(' ');

    const pages = COMMONS_PHOTOS.filter(({ title }) =>
      title.toLowerCase().includes(term.toLowerCase()),
    ).map(({ image: _image, ...photo }) => photo);

    return route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { batchcomplete: true, query: { pages } },
    });
  });
  await page.route('https://thumb.wikimedia.org/**', (route) => {
    const { pathname } = new URL(route.request().url());

    return route.fulfill({
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
      body: COMMONS_PHOTOS.find(({ title }) => pathname.includes(title.slice(5)))?.image,
    });
  });

  return requests;
};

test.beforeEach(async ({ cms, page }) => {
  // Never reach the real services
  // Each page has a landscape and a portrait photo
  await page.route('https://picsum.photos/v2/list**', (route) => {
    const pageNumber = Number(new URL(route.request().url()).searchParams.get('page'));

    return route.fulfill({
      json: [
        { id: `${pageNumber}0`, width: 2000, height: 1000 },
        { id: `${pageNumber}1`, width: 1000, height: 2000 },
      ],
    });
  });
  await page.route('https://picsum.photos/id/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: createPNG({ color: [0, 0, 255] }) }),
  );

  await mockCommons(page);
  await cms.open();
  await cms.signIn();
});

/**
 * Start a new post, fill in its title and open the Select Image dialog of an Image field.
 * @param {Page} page Page.
 * @param {string} title Title.
 * @param {string} [fieldLabel] Label of the Image field.
 * @returns {Promise<{ editor: Locator, cover: Locator, dialog: Locator }>} Content editor, Image
 * field and dialog.
 */
const openSelectImageDialog = async (page, title, fieldLabel = 'Cover') => {
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);
  const cover = editor.getByRole('group', { name: `“\u2068${fieldLabel}\u2069” Field` });

  await editor.getByRole('textbox', { name: 'Title' }).fill(title);
  await cover.getByRole('button', { name: 'Browse' }).click();

  return { editor, cover, dialog: page.getByRole('dialog', { name: 'Select Image' }) };
};

/**
 * Select an option in a list box of the Select Image dialog.
 * @param {Locator} option Option.
 */
const selectOption = async (option) => {
  await option.click();
  await expect(option).toHaveAttribute('aria-selected', 'true');
};

/**
 * Serve the Pexels API and photos from {@link PEXELS_PHOTOS}.
 * @param {Page} page Page.
 * @returns {Promise<URL[]>} API requests made, filled in as they’re made.
 */
const mockPexels = async (page) => {
  /** @type {URL[]} */
  const requests = [];

  await page.route('https://api.pexels.com/v1/**', (route) => {
    const request = route.request();

    requests.push(new URL(request.url()));

    if (request.headers().authorization !== PEXELS_API_KEY) {
      return route.fulfill({ status: 401, json: { error: 'Unauthorized' } });
    }

    const { pathname, searchParams } = new URL(request.url());

    const photos =
      pathname === '/v1/search'
        ? PEXELS_PHOTOS.filter(({ alt }) => alt.includes(searchParams.get('query') ?? ''))
        : PEXELS_PHOTOS;

    return route.fulfill({ json: { photos: photos.map(({ image: _image, ...photo }) => photo) } });
  });
  await page.route('https://images.pexels.com/photos/**', (route) => {
    const id = Number(new URL(route.request().url()).pathname.split('/')[2]);

    return route.fulfill({
      contentType: 'image/png',
      body: PEXELS_PHOTOS.find((photo) => photo.id === id)?.image,
    });
  });

  return requests;
};

test('inserts a Lorem Picsum photo by its URL, without uploading it', async ({ cms, page }) => {
  const { editor, cover, dialog } = await openSelectImageDialog(page, 'Lake');

  await selectOption(dialog.getByRole('option', { name: 'Lorem Picsum' }));

  const photos = dialog.getByRole('listbox', { name: 'Available Images' }).getByRole('option');

  // Three random pages of the ten are listed together
  await expect(photos).toHaveCount(6);

  // Pick a landscape photo, which is shown in the grid with its smaller size
  const src = /** @type {string} */ (
    await photos.locator('img[src$="0/480/320.webp"]').first().getAttribute('src')
  );

  const id = src.split('/')[4];

  await selectOption(photos.filter({ has: page.locator(`img[src="${src}"]`) }));
  await dialog.getByRole('button', { name: 'Insert' }).click();

  // Lorem Picsum is hotlinked, so the field refers to the larger photo on the service
  const url = `https://picsum.photos/id/${id}/1920/1280.webp`;

  await expect(cover.getByRole('textbox', { name: 'Cover' })).toHaveText(url);
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(async () => (await cms.readRepo())['content/posts/lake.md'])
    .toBe(`---\ntitle: Lake\ncover: ${url}\n---\n`);
  expect(Object.keys(await cms.readRepo())).toEqual(['content/posts/lake.md']);
});

test('searches Pexels with an API key, and uploads the photo with the entry', async ({
  cms,
  page,
}) => {
  const requests = await mockPexels(page);
  const { editor, cover, dialog } = await openSelectImageDialog(page, 'Farm');

  await selectOption(dialog.getByRole('option', { name: 'Pexels' }));

  // The service needs an API key, which is asked for first and used once it’s in the right format
  await dialog.getByRole('textbox', { name: /API Key/ }).fill(PEXELS_API_KEY);

  const list = dialog.getByRole('listbox', { name: 'Available Images' });

  // The photos are named after the description in their Pexels URL
  await expect(list.getByRole('option')).toHaveCount(2);
  await expect(list.getByRole('option', { name: 'red barn' })).toBeVisible();
  await dialog.getByRole('searchbox', { name: 'Search for Images' }).fill('green');
  await expect(list.getByRole('option')).toHaveCount(1);
  expect(requests.at(-1)?.searchParams.get('query')).toBe('green');
  await selectOption(list.getByRole('option', { name: 'green field' }));
  await dialog.getByRole('button', { name: 'Insert' }).click();

  // The credit to give the photographer is offered to copy
  const creditDialog = page.getByRole('alertdialog', { name: 'Photo Credit' });

  await expect(creditDialog.getByRole('textbox')).toHaveValue(
    '<a href="https://www.pexels.com/photo/green-field-102/">Photo by Ben Ito on Pexels</a>',
  );
  await creditDialog.getByRole('button', { name: 'Cancel' }).click();

  // Pexels isn’t hotlinked: the photo is downloaded and uploaded to the media folder on saving
  await expect(cover.getByRole('textbox', { name: 'Cover' })).toHaveText(
    '/images/pexels-ben-ito-102.jpg',
  );
  expect(Object.keys(await cms.readRepo())).toEqual([]);
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(async () => (await cms.readRepo())['content/posts/farm.md'])
    .toBe('---\ntitle: Farm\ncover: /images/pexels-ben-ito-102.jpg\n---\n');
  expect(await cms.readRepoFile('static/images/pexels-ben-ito-102.jpg')).toEqual(
    PEXELS_PHOTOS[1].image,
  );
});

test('searches Wikimedia Commons without an API key, crediting the license', async ({
  cms,
  page,
}) => {
  const requests = await mockCommons(page);
  const { editor, cover, dialog } = await openSelectImageDialog(page, 'Harvest');

  await selectOption(dialog.getByRole('option', { name: 'Wikimedia Commons' }));

  const list = dialog.getByRole('listbox', { name: 'Available Images' });

  await expect(list.getByRole('option')).toHaveCount(2);
  await dialog.getByRole('searchbox', { name: 'Search for Images' }).fill('meadow');
  await expect(list.getByRole('option')).toHaveCount(1);
  expect(requests.at(-1)?.searchParams.get('gsrsearch')).toMatch(/^meadow filetype:bitmap /);
  await selectOption(list.getByRole('option', { name: 'Meadow in summer' }));
  await dialog.getByRole('button', { name: 'Insert' }).click();

  const creditDialog = page.getByRole('alertdialog', { name: 'Photo Credit' });

  await expect(creditDialog.getByRole('textbox')).toHaveValue(
    'Photo by Cleo Roy via <a href="https://commons.wikimedia.org/wiki/File:Meadow.png">' +
      'Wikimedia Commons</a>, <a href="https://creativecommons.org/licenses/by/4.0">CC BY 4.0</a>',
  );
  await creditDialog.getByRole('button', { name: 'Cancel' }).click();

  // Commons discourages hotlinking: the thumbnail is uploaded to the media folder on saving
  await expect(cover.getByRole('textbox', { name: 'Cover' })).toHaveText('/images/Meadow.png');
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect
    .poll(async () => (await cms.readRepo())['content/posts/harvest.md'])
    .toBe('---\ntitle: Harvest\ncover: /images/Meadow.png\n---\n');
  expect(await cms.readRepoFile('static/images/Meadow.png')).toEqual(COMMONS_PHOTOS[1].image);
});

test.describe('photo credit next to the image', () => {
  test.use({
    config: {
      ...CONFIG,
      collections: [
        {
          ...CONFIG.collections[0],
          fields: [
            { name: 'title', label: 'Title' },
            {
              name: 'hero',
              label: 'Hero',
              widget: 'object',
              fields: [
                { name: 'image', label: 'Image', widget: 'image', required: false },
                { name: 'credit', label: 'Credit', required: false },
              ],
            },
            { name: 'body', label: 'Body', widget: 'markdown', required: false },
          ],
        },
      ],
    },
  });

  test('inserts the credit into the Credit field of the same object', async ({ cms, page }) => {
    await mockPexels(page);

    const { editor, dialog } = await openSelectImageDialog(page, 'Barn', 'Image');

    await selectOption(dialog.getByRole('option', { name: 'Pexels' }));
    await dialog.getByRole('textbox', { name: /API Key/ }).fill(PEXELS_API_KEY);
    await selectOption(
      dialog
        .getByRole('listbox', { name: 'Available Images' })
        .getByRole('option', { name: 'red barn' }),
    );
    await dialog.getByRole('button', { name: 'Insert' }).click();

    const credit =
      '<a href="https://www.pexels.com/photo/red-barn-101/">Photo by Ana Lima on Pexels</a>';

    // The Credit field next to the image is offered rather than the Body field
    await page
      .getByRole('alertdialog', { name: 'Photo Credit' })
      .getByRole('button', { name: 'Insert to \u2068Credit\u2069' })
      .click();
    await expect(editor.getByRole('textbox', { name: 'Credit' })).toHaveValue(credit);
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => (await cms.readRepo())['content/posts/barn.md'])
      .toBe(
        '---\ntitle: Barn\nhero:\n  image: /images/pexels-ana-lima-101.jpg\n' +
          `  credit: ${credit}\n---\n`,
      );
  });
});

test.describe('photo credit in a rich text field', () => {
  test.use({
    config: {
      ...CONFIG,
      collections: [
        {
          ...CONFIG.collections[0],
          fields: [
            { name: 'title', label: 'Title' },
            { name: 'body', label: 'Body', widget: 'markdown', required: false },
          ],
        },
      ],
    },
  });

  test('inserts an image with the Image button, then its credit into the same field', async ({
    cms,
    page,
  }) => {
    await mockPexels(page);
    await page.getByRole('button', { name: 'Create New Entry' }).first().click();

    const editor = getEditor(page);
    const body = editor.getByRole('group', { name: '“\u2068Body\u2069” Field' });

    await editor.getByRole('textbox', { name: 'Title' }).fill('Barn');
    await body.getByRole('textbox', { name: 'Body' }).fill('A barn.');
    await body.getByRole('button', { name: 'Image', exact: true }).click();

    const dialog = page.getByRole('dialog', { name: 'Select Image' });

    await selectOption(dialog.getByRole('option', { name: 'Pexels' }));
    await dialog.getByRole('textbox', { name: /API Key/ }).fill(PEXELS_API_KEY);
    await selectOption(
      dialog
        .getByRole('listbox', { name: 'Available Images' })
        .getByRole('option', { name: 'red barn' }),
    );
    await dialog.getByRole('button', { name: 'Insert' }).click();

    // The credit dialog follows the image, and the credit goes after it, without losing it
    await page
      .getByRole('alertdialog', { name: 'Photo Credit' })
      .getByRole('button', { name: 'Insert to \u2068Body\u2069' })
      .click();
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(async () => (await cms.readRepo())['content/posts/barn.md'])
      .toBe(
        '---\ntitle: Barn\n---\n\nA barn.![](/images/pexels-ana-lima-101.jpg)\n\n' +
          '[Photo by Ana Lima on Pexels](https://www.pexels.com/photo/red-barn-101/)\n',
      );
  });
});

test.describe('asset metadata', () => {
  test.use({
    config: { ...CONFIG, media_libraries: { default: { config: { metadata: true } } } },
  });

  test('keeps the credit and source of an imported photo in a metadata file', async ({
    cms,
    page,
  }) => {
    await mockPexels(page);

    const { editor, dialog } = await openSelectImageDialog(page, 'Barn');

    await selectOption(dialog.getByRole('option', { name: 'Pexels' }));
    await dialog.getByRole('textbox', { name: /API Key/ }).fill(PEXELS_API_KEY);
    await selectOption(
      dialog
        .getByRole('listbox', { name: 'Available Images' })
        .getByRole('option', { name: 'red barn' }),
    );
    await dialog.getByRole('button', { name: 'Insert' }).click();
    await page
      .getByRole('alertdialog', { name: 'Photo Credit' })
      .getByRole('button', { name: 'Cancel' })
      .click();
    await editor.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(
        async () =>
          (await cms.readRepo())['.sveltia/media/static/images/pexels-ana-lima-101.jpg.json'],
      )
      .toBeDefined();

    const text = /** @type {string} */ (
      (await cms.readRepo())['.sveltia/media/static/images/pexels-ana-lima-101.jpg.json']
    );

    expect(JSON.parse(text)).toEqual({
      credit:
        '<a href="https://www.pexels.com/photo/red-barn-101/">Photo by Ana Lima on Pexels</a>',
      source: { service: 'pexels', id: '101', url: 'https://www.pexels.com/photo/red-barn-101/' },
      license: { name: 'Pexels License', url: 'https://www.pexels.com/license/' },
    });
    expect(text.endsWith('}\n')).toBe(true);
    expect(await cms.readRepoFile('static/images/pexels-ana-lima-101.jpg')).toEqual(
      PEXELS_PHOTOS[0].image,
    );
  });
});
