// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getCollection } from '$lib/services/contents/collection';
import { getImageDimensions } from '$lib/services/contents/fields/image/info';
import { readExifData } from '$lib/services/utils/media/image/exif';
import { initTestConfig, setAssets } from '$lib/test/config';
import { createMockAsset, createMockEntry } from '$lib/test/factories';

import { updateImagesInSavingEntry, updateReplacedImages } from './image-properties';

vi.mock('$lib/services/contents/fields/image/info', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  getImageDimensions: vi.fn(),
}));
vi.mock('$lib/services/utils/media/image/exif', () => ({ readExifData: vi.fn() }));

const fields = ['src', 'alt', 'width'];
const file = new File(['new'], 'a.png', { type: 'image/png' });
const BLOB_URL = 'blob:http://localhost/1';

/**
 * Update an entry being saved with a new file for `a.png`.
 * @param {Record<string, any>} values Values in the draft.
 * @param {object} [options] Options.
 * @param {string} [options.action] Action of the asset change.
 * @param {Record<string, any>} [options.locales] Other locales of the entry.
 * @returns {Promise<{ savingEntry: any, result: any }>} Entry before and after the update.
 */
const update = async (values, { action = 'update', locales = {} } = {}) => {
  const asset = createMockAsset({ name: 'a.png' });

  setAssets([asset]);

  const savingEntry = createMockEntry({
    slug: 'a',
    content: {
      _default: Object.fromEntries(
        Object.entries(values).map(([key, value]) => [
          key,
          typeof value === 'string' ? value.replaceAll(BLOB_URL, '/uploads/a.png') : value,
        ]),
      ),
    },
  });

  Object.assign(savingEntry.locales, locales);

  const result = await updateReplacedImages({
    draft: /** @type {any} */ ({ collectionName: 'posts' }),
    draftValues: { _default: values },
    savingEntry,
    changes: /** @type {any} */ ([{ action, path: asset.path, data: file }]),
    savingAssets: [asset],
  });

  return { savingEntry, result };
};

describe('updateReplacedImages()', () => {
  beforeEach(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    vi.mocked(getImageDimensions).mockResolvedValue({ width: 80, height: 40 });
    vi.mocked(readExifData).mockResolvedValue({ createdDate: undefined, coordinates: undefined });

    const collection = {
      folder: 'content/posts',
      fields: [
        { name: 'cover', widget: 'image', fields },
        { name: 'banner', widget: 'image', fields },
        { name: 'body', widget: 'markdown', image_fields: fields },
      ],
    };

    await initTestConfig({
      media_folder: 'static/uploads',
      public_folder: '/uploads',
      // The entry belongs to both
      collections: /** @type {any} */ ([
        { name: 'posts', ...collection },
        { name: 'drafts', ...structuredClone(collection) },
      ]),
    });
    getCollection('posts');
    getCollection('drafts');
  });

  test('updates the other fields using the image, but not the one the file is for', async () => {
    const { savingEntry, result } = await update({
      'cover.src': BLOB_URL,
      'cover.alt': 'A',
      // Changed by the user
      'cover.width': 60,
      'banner.src': '/uploads/a.png',
      'banner.alt': 'B',
      'banner.width': 32,
    });

    expect(result.locales._default.content).toMatchObject({
      'cover.src': '/uploads/a.png',
      'cover.width': 60,
      'banner.alt': 'B',
      'banner.width': 80,
    });
    expect(savingEntry.locales._default.content).toHaveProperty(['banner.width'], 32);
  });

  test('updates the other images in a body', async () => {
    const { result } = await update({
      body: [
        `<img src="${BLOB_URL}" alt="" width="60" />`,
        '<img src="/uploads/a.png" alt="" width="32" />',
      ].join('\n\n'),
    });

    expect(result.locales._default.content.body).toBe(
      [
        '<img src="/uploads/a.png" alt="" width="60" />',
        '<img src="/uploads/a.png" alt="" width="80" />',
      ].join('\n\n'),
    );
  });

  test('keeps a locale turned off, which has no content', async () => {
    const fr = { path: 'content/posts/a.fr.md' };

    const { result } = await update(
      { 'banner.src': '/uploads/a.png', 'banner.width': 32 },
      { locales: { fr } },
    );

    expect(result.locales.fr).toEqual(fr);
    expect(result.locales._default.content['banner.width']).toBe(80);
  });

  test('gives the same entry if there’s nothing to update', async () => {
    const values = { 'banner.src': '/uploads/a.png', 'banner.width': 32 };
    const created = await update(values, { action: 'create' });

    expect(created.result).toBe(created.savingEntry);
    expect(getImageDimensions).not.toHaveBeenCalled();

    const single = await update({ 'cover.src': BLOB_URL, 'cover.width': 60 });

    expect(single.result).toBe(single.savingEntry);
  });

  test('updates the image replaced in another entry of the same commit', async () => {
    const asset = createMockAsset({ name: 'a.png' });

    setAssets([asset]);

    const content = { 'banner.src': '/uploads/a.png', 'banner.width': 32 };
    const savingEntry = createMockEntry({ slug: 'a', content: { _default: content } });
    const replacements = [{ asset, file }];

    const result = await updateReplacedImages({
      draft: /** @type {any} */ ({ collectionName: 'posts' }),
      draftValues: { _default: content },
      savingEntry,
      changes: [],
      savingAssets: [],
      otherReplacements: replacements,
    });

    expect(result.locales._default.content['banner.width']).toBe(80);

    const args = { replacements, entry: savingEntry };
    const other = await updateImagesInSavingEntry({ ...args, collectionName: 'posts' });

    expect(other.locales._default.content['banner.width']).toBe(80);
    // Not an entry of the collection
    expect(await updateImagesInSavingEntry({ ...args, collectionName: 'pages' })).toBe(savingEntry);
  });
});
