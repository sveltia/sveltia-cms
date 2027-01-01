import { createPNG } from '../../fixtures/files.js';
import { getBlobSHA } from '../../fixtures/git.js';
import { expect, GITHUB_CONFIG, test } from '../../fixtures/test.js';
import { getColor } from '../../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 * @import { MockGitHub } from '../../fixtures/github.js';
 * @import { CMS } from '../../fixtures/test.js';
 */

test.use({
  config: {
    ...GITHUB_CONFIG,
    media_libraries: { default: { config: { thumbnail: '/thumbnails/{{sha}}.png' } } },
  },
});

/**
 * The file in the repository is red, and the site’s thumbnail of it blue, to tell which is shown.
 */
const ORIGINAL = createPNG({ color: [255, 0, 0] });
const THUMBNAIL = createPNG({ color: [0, 0, 255] });
const SHA = getBlobSHA(ORIGINAL);

/**
 * Open the Asset Library, answering the thumbnail requests, and record the requests for the
 * thumbnail and for the original file.
 * @param {object} args Arguments.
 * @param {Page} args.page Page.
 * @param {MockGitHub} args.github GitHub mock.
 * @param {CMS} args.cms CMS.
 * @param {boolean} args.hasThumbnail Whether the site has the thumbnail.
 * @returns {Promise<{ thumbnails: string[], originals: string[], image: Locator }>} Requested URLs,
 * and the image of the asset in the list.
 */
const openAssets = async ({ page, github, cms, hasThumbnail }) => {
  /** @type {string[]} */
  const thumbnails = [];
  /** @type {string[]} */
  const originals = [];

  github.commit({ 'static/images/red.png': ORIGINAL });

  await page.route('**/thumbnails/*', (route) => {
    thumbnails.push(new URL(route.request().url()).pathname);

    return hasThumbnail
      ? route.fulfill({ contentType: 'image/png', body: THUMBNAIL })
      : route.fulfill({ status: 404, contentType: 'text/html', body: 'Not found' });
  });

  page.on('request', (request) => {
    if (request.url().endsWith(`/git/blobs/${SHA}`)) {
      originals.push(request.url());
    }
  });

  await cms.open();
  await page.getByRole('radio', { name: 'Assets' }).click();

  const image = page
    .getByRole('grid', { name: 'Assets' })
    .getByRole('row', { name: 'red.png' })
    .locator('img');

  return { thumbnails, originals, image };
};

test('shows the site’s thumbnail without downloading the original', async ({
  page,
  github,
  cms,
}) => {
  const { thumbnails, originals, image } = await openAssets({
    page,
    github,
    cms,
    hasThumbnail: true,
  });

  await expect.poll(() => getColor(image)).toEqual([0, 0, 255]);
  expect(thumbnails).toEqual([`/thumbnails/${SHA}.png`]);
  expect(originals).toEqual([]);
});

test('generates a thumbnail when the site has none', async ({ page, github, cms }) => {
  const { thumbnails, originals, image } = await openAssets({
    page,
    github,
    cms,
    hasThumbnail: false,
  });

  await expect.poll(() => getColor(image)).toEqual([255, 0, 0]);
  expect(thumbnails).toEqual([`/thumbnails/${SHA}.png`]);
  expect(originals).toHaveLength(1);
});
