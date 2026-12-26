// @vitest-environment happy-dom

import { sleep } from '@sveltia/utils/misc';
import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';

import { getAssetFoldersByPath } from '$lib/services/assets/folders';
import { assetMetadataFiles, getAssetMetadataPath } from '$lib/services/assets/metadata';
import { backendName } from '$lib/services/backends';
import { cmsConfigErrors } from '$lib/services/config';
import { getCollection } from '$lib/services/contents/collection';
import { getFileInfo } from '$lib/services/contents/fields/image/info';
import { readExifData } from '$lib/services/utils/media/image/exif';
import {
  allUnpublishedEntries,
  finishLoadingUnpublishedEntries,
  unpublishedEntriesLoaded,
} from '$lib/services/workflow';
import { initTestConfig, setAssets, setEntries } from '$lib/test/config';
import { createMockAsset, createMockEntry, createMockWorkflowEntry } from '$lib/test/factories';

import { collectImagePropertyChanges } from './image-properties';

vi.mock('$lib/services/contents/fields/image/info', async (importOriginal) => ({
  ...(await importOriginal()),
  getFileInfo: vi.fn(),
}));
vi.mock('$lib/services/utils/media/image/exif', () => ({ readExifData: vi.fn() }));

const FIELDS = ['src', 'alt', 'width', 'height', 'focus', 'created_date'];
const file = new File(['new'], 'a.png', { type: 'image/png' });

/** The left half of a 400×200 image is kept. */
const edit = {
  size: { width: 400, height: 200 },
  region: { x: -100, y: 0, width: 200, height: 200, angle: 0 },
};

const cover = {
  'cover.src': '/uploads/a.png',
  'cover.alt': 'Barn',
  'cover.width': 400,
  'cover.height': 200,
  'cover.focus.x': 20,
  'cover.focus.y': 30,
  'cover.created_date': '2020-01-01T00:00:00',
};

/** @type {any} */
let asset;

/**
 * Load a configuration with a `cover` field, and an entry.
 * @param {Record<string, any>} content Entry content.
 * @param {object} [options] Options.
 * @param {Record<string, any>} [options.field] Field options.
 * @param {Record<string, any>} [options.collection] Collection options.
 * @param {any[]} [options.collections] Other collections.
 * @param {Record<string, any>} [options.config] Other site options.
 * @returns {Promise<any>} Entry.
 */
const load = async (content, { field, collection, collections = [], config = {} } = {}) => {
  await initTestConfig({
    media_folder: 'static/uploads',
    public_folder: '/uploads',
    ...config,
    collections: [
      /** @type {any} */ ({
        name: 'posts',
        folder: 'content/posts',
        fields: [{ name: 'title' }, { name: 'cover', widget: 'image', fields: FIELDS, ...field }],
        ...collection,
      }),
      ...collections,
    ],
  });
  expect(cmsConfigErrors.current).toEqual([]);
  asset = createMockAsset({ name: 'a.png' });
  setAssets([asset]);

  // Resolve the collection first, as the app does
  getCollection('posts');

  const entry = createMockEntry({ slug: 'a', content: { _default: { title: 'A', ...content } } });

  setEntries([entry]);

  return entry;
};

/**
 * Get the new content of the only entry changed.
 * @param {Parameters<typeof collectImagePropertyChanges>[1]} [options] Options.
 * @returns {Promise<any>} Content, or `undefined` if no entry has changed.
 */
const getNewContent = async (options) => {
  const { changes, savingEntries } = await collectImagePropertyChanges([{ asset, file }], options);

  expect(changes).toHaveLength(savingEntries.length);
  expect(savingEntries.length).toBeLessThan(2);

  return /** @type {any} */ (savingEntries[0]?.locales)?._default.content;
};

describe('collectImagePropertyChanges()', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    vi.mocked(getFileInfo).mockResolvedValue({ dimensions: { width: 200, height: 200 } });
    vi.mocked(readExifData).mockResolvedValue({ createdDate: undefined, coordinates: undefined });
  });

  test('updates the size and the focal point for an edited image', async () => {
    const entry = await load(cover);

    vi.mocked(readExifData).mockResolvedValue({
      createdDate: new Date(2021, 1, 2),
      coordinates: undefined,
    });

    expect(await getNewContent({ edit })).toEqual({
      ...cover,
      title: 'A',
      'cover.width': 200,
      'cover.focus.x': 40,
    });
    // The original is left alone until the change is saved
    expect(entry.locales._default.content['cover.width']).toBe(400);
  });

  test('updates the size and length of a replaced video', async () => {
    const content = {
      'cover.src': '/uploads/a.mp4',
      'cover.title': 'Barn',
      'cover.width': 640,
      'cover.duration': 5,
    };

    await load(content, {
      field: { widget: 'video', fields: ['src', 'title', 'width', 'duration'] },
    });
    asset = createMockAsset({ name: 'a.mp4' });
    setAssets([asset]);
    vi.mocked(getFileInfo).mockResolvedValue({
      dimensions: { width: 1920, height: 1080 },
      duration: 12,
    });

    expect(await getNewContent()).toEqual({
      ...content,
      title: 'A',
      'cover.width': 1920,
      'cover.duration': 12,
    });
    expect(getFileInfo).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'video');
  });

  test('removes a focal point that has been cropped out', async () => {
    const { 'cover.focus.x': _x, 'cover.focus.y': _y, ...rest } = cover;

    await load({ ...cover, 'cover.focus.x': 90 });
    expect(await getNewContent({ edit })).toEqual({
      ...rest,
      title: 'A',
      'cover.width': 200,
      'cover.focus': null,
    });
  });

  test('only updates what has been saved, and what has changed', async () => {
    await load({ 'cover.src': '/uploads/a.png', 'cover.width': 400, 'cover.focus': null });
    expect(await getNewContent({ edit })).toEqual({
      title: 'A',
      'cover.src': '/uploads/a.png',
      'cover.width': 200,
      'cover.focus': null,
    });

    await load({ 'cover.src': '/uploads/a.png', 'cover.width': 200 });
    expect(await getNewContent({ edit })).toBeUndefined();

    // Moved from nowhere to nowhere
    await load({ ...cover, 'cover.focus.x': 20, 'cover.width': 200 });
    expect(
      await getNewContent({
        edit: { ...edit, region: { x: 0, y: 0, width: 400, height: 200, angle: 0 } },
      }),
    ).toBeUndefined();
  });

  test('leaves the size if the new file can’t be measured', async () => {
    vi.mocked(getFileInfo).mockResolvedValue({});
    await load(cover);
    expect(await getNewContent()).toBeUndefined();
  });

  test('updates the date for another file', async () => {
    vi.mocked(getFileInfo).mockResolvedValue({ dimensions: { width: 400, height: 200 } });
    vi.mocked(readExifData).mockResolvedValue({
      createdDate: new Date(2021, 1, 2, 3, 4, 5),
      coordinates: undefined,
    });
    await load(cover);
    expect(await getNewContent()).toEqual({
      ...cover,
      title: 'A',
      'cover.created_date': '2021-02-02T03:04:05',
    });
  });

  test('updates the coordinates for another file', async () => {
    const field = { fields: ['src', 'latitude', 'longitude'] };

    const content = {
      'cover.src': '/uploads/a.png',
      'cover.latitude': 45.5,
      'cover.longitude': -73.6,
    };

    const coordinates = { latitude: 0, longitude: 139.7 };

    vi.mocked(readExifData).mockResolvedValue({ createdDate: undefined, coordinates });
    await load(content, { field });
    expect(await getNewContent()).toEqual({
      ...content,
      title: 'A',
      'cover.latitude': 0,
      'cover.longitude': 139.7,
    });
    // Still the same photo
    expect(await getNewContent({ edit })).toBeUndefined();

    vi.mocked(readExifData).mockResolvedValue({ createdDate: undefined, coordinates: undefined });
    expect(await getNewContent()).toBeUndefined();
    expect(await getNewContent({ clearMetadata: true })).toEqual({
      ...content,
      title: 'A',
      'cover.latitude': null,
      'cover.longitude': null,
    });
  });

  test('clears what came from the metadata being deleted', async () => {
    const path = getAssetMetadataPath('static/uploads/a.png');

    assetMetadataFiles.current = [
      {
        path,
        name: 'a.png.json',
        sha: 'meta',
        size: 1,
        text: JSON.stringify({ focus: { x: 20, y: 30 } }),
        type: 'assetMetadata',
      },
    ];
    onTestFinished(() => {
      assetMetadataFiles.current = [];
    });

    await load(cover);
    expect(await getNewContent({ clearMetadata: true })).toMatchObject({
      'cover.alt': 'Barn',
      'cover.focus': null,
      'cover.created_date': '',
    });

    // Set by the user in the entry
    await load({ ...cover, 'cover.focus.y': 31 });
    expect(await getNewContent({ clearMetadata: true })).toMatchObject({ 'cover.focus.y': 31 });
  });

  test('updates each image in a list', async () => {
    await load(
      {
        'cover.0.src': '/uploads/b.png',
        'cover.0.width': 400,
        'cover.1.src': '/uploads/a.png',
        'cover.1.width': 400,
      },
      { field: { multiple: true } },
    );
    expect(await getNewContent({ edit })).toMatchObject({
      'cover.0.width': 400,
      'cover.1.width': 200,
    });
  });

  test('updates an entry belonging to two collections once', async () => {
    await load(cover, {
      collections: [
        {
          name: 'all',
          folder: 'content/posts',
          fields: [{ name: 'title' }, { name: 'cover', widget: 'image', fields: FIELDS }],
        },
      ],
    });
    expect(await getNewContent({ edit })).toMatchObject({ 'cover.focus.x': 40 });
  });

  test('skips a read-only entry, and an image without other properties', async () => {
    await load(cover, { collection: { readonly: true } });
    expect(await getNewContent({ edit })).toBeUndefined();

    await load({ cover: '/uploads/a.png' }, { field: { fields: undefined } });
    expect(await getNewContent({ edit })).toBeUndefined();
    expect(getFileInfo).not.toHaveBeenCalled();
  });

  test('finds the entries using an image overwritten through a parent folder', async () => {
    await load(
      { ...cover, 'cover.src': '/photos/a.png' },
      { collection: { media_folder: '/static/uploads/posts', public_folder: '/photos' } },
    );

    const name = 'a.png';
    const folderPath = 'static/uploads/posts';
    const [folder] = getAssetFoldersByPath(`${folderPath}/${name}`);
    const uploaded = { ...createMockAsset({ name, folderPath }), folder: asset.folder };

    setAssets([{ ...uploaded, folder }]);

    const { savingEntries } = await collectImagePropertyChanges([{ asset: uploaded, file }]);

    expect(savingEntries[0].locales._default.content['cover.width']).toBe(200);
  });

  test('updates an entry using several of the images', async () => {
    await load(
      {
        'cover.0.src': '/uploads/b.png',
        'cover.0.width': 400,
        'cover.1.src': '/uploads/a.png',
        'cover.1.width': 400,
      },
      { field: { multiple: true } },
    );

    const anotherAsset = createMockAsset({ name: 'b.png' });
    const anotherFile = new File(['b'], 'b.png', { type: 'image/png' });

    setAssets([asset, anotherAsset]);
    vi.mocked(getFileInfo).mockImplementation(async (image) => ({
      dimensions: { width: image.file === file ? 100 : 300, height: 100 },
    }));

    const { savingEntries } = await collectImagePropertyChanges([
      { asset, file },
      { asset: anotherAsset, file: anotherFile },
    ]);

    expect(savingEntries).toHaveLength(1);
    expect(savingEntries[0].locales._default.content).toMatchObject({
      'cover.0.width': 300,
      'cover.1.width': 100,
    });
  });

  test('leaves an entry saved in the same commit alone', async () => {
    const entry = await load(cover);

    expect(await getNewContent({ edit, savingEntries: [entry] })).toBeUndefined();
    expect(getFileInfo).not.toHaveBeenCalled();
  });

  test('skips an entry being edited in a pull request', async () => {
    await load(cover);
    onTestFinished(() => {
      allUnpublishedEntries.current = [];
    });

    // Another entry, which has never been published
    allUnpublishedEntries.current = [createMockWorkflowEntry({ slug: 'new' })];
    expect(await getNewContent({ edit })).toMatchObject({ 'cover.width': 200 });

    allUnpublishedEntries.current = [createMockWorkflowEntry({ slug: 'a' })];
    expect(await getNewContent({ edit })).toBeUndefined();
  });

  test('skips an entry changed in the pull request of another entry', async () => {
    const entry = await load(cover);

    onTestFinished(() => {
      allUnpublishedEntries.current = [];
    });
    allUnpublishedEntries.current = [
      createMockWorkflowEntry({
        slug: 'new',
        workflow: { companions: [{ collectionName: 'posts', entry: { ...entry }, edited: true }] },
      }),
    ];
    expect(await getNewContent({ edit })).toBeUndefined();
  });

  test('waits for the pull requests to be loaded', async () => {
    await load(cover, {
      config: {
        backend: { name: 'github', repo: 'owner/repo' },
        publish_mode: 'editorial_workflow',
      },
    });
    backendName.current = 'github';
    onTestFinished(() => {
      backendName.current = undefined;
      allUnpublishedEntries.current = [];
      unpublishedEntriesLoaded.current = false;
    });

    let done = false;

    const promise = getNewContent({ edit }).then((content) => {
      done = true;

      return content;
    });

    await sleep(50);
    expect(done).toBe(false);

    allUnpublishedEntries.current = [createMockWorkflowEntry({ slug: 'a' })];
    finishLoadingUnpublishedEntries();
    expect(await promise).toBeUndefined();
  });

  test('only measures the images in use', async () => {
    await load(cover);

    const { savingEntries } = await collectImagePropertyChanges([
      { asset: createMockAsset({ name: 'b.png' }), file },
      { asset, file },
    ]);

    expect(savingEntries).toHaveLength(1);
    expect(getFileInfo).toHaveBeenCalledOnce();
    expect(await collectImagePropertyChanges([])).toEqual({ changes: [], savingEntries: [] });
  });
});

describe('collectImagePropertyChanges() with a body', () => {
  const imageFields = ['src', 'alt', 'width', 'height', 'focus', 'created_date'];

  /**
   * Load an entry with the given body, and get the body updated for an edited image.
   * @param {string} body Body.
   * @param {Record<string, any>} [field] Field options.
   * @returns {Promise<string | undefined>} New body, or `undefined` if the entry hasn’t changed.
   */
  const getNewBody = async (body, field = { widget: 'markdown', image_fields: imageFields }) => {
    vi.mocked(getFileInfo).mockResolvedValue({ dimensions: { width: 200, height: 200 } });
    vi.mocked(readExifData).mockResolvedValue({ createdDate: undefined, coordinates: undefined });
    await load({ cover: body }, { field: { fields: undefined, ...field } });

    return (await getNewContent({ edit }))?.cover;
  };

  const tag =
    '<img src="/uploads/a.png" alt="A &amp; B" width="400" height="200" style="object-position: 20% 30%" />';

  test('updates the images in HTML, leaving everything else', async () => {
    const others = [
      '![A](/uploads/a.png)',
      '<img src="/uploads/b.png" alt="" width="400" />',
      '<img src="/uploads/a.png" alt="" width="400" loading="lazy">',
      '<img src="/uploads/a.png" alt="" />',
      `\`${tag}\``,
    ].join('\n\n');

    expect(await getNewBody(`${tag}\n\n${others}`)).toBe(
      `${tag.replace('400', '200').replace('20%', '40%')}\n\n${others}`,
    );
  });

  test('updates an image with an attribute without a value', async () => {
    expect(await getNewBody('<img src="/uploads/a.png" width="400" alt>')).toBe(
      '<img src="/uploads/a.png" alt="" width="200">',
    );
  });

  test('updates an image in the HTML format', async () => {
    expect(
      await getNewBody(`<p>${tag}</p>`, {
        widget: 'richtext',
        format: 'html',
        image_fields: imageFields,
      }),
    ).toBe(`<p>${tag.replace('400', '200').replace('20%', '40%')}</p>`);
  });

  test('updates the coordinates of an image replaced, even if they’re zero', async () => {
    const image = '<img src="/uploads/a.png" alt="" data-latitude="0" data-longitude="-73.6" />';

    await load(
      { cover: image },
      {
        field: {
          widget: 'markdown',
          fields: undefined,
          image_fields: ['src', 'alt', 'latitude', 'longitude'],
        },
      },
    );
    vi.mocked(readExifData).mockResolvedValue({
      createdDate: undefined,
      coordinates: { latitude: 45.5, longitude: 0 },
    });
    expect((await getNewContent())?.cover).toBe(
      '<img src="/uploads/a.png" alt="" data-latitude="45.5" data-longitude="0" />',
    );

    vi.mocked(readExifData).mockResolvedValue({ createdDate: undefined, coordinates: undefined });
    expect((await getNewContent({ clearMetadata: true }))?.cover).toBe(
      '<img src="/uploads/a.png" alt="" />',
    );
  });

  test('leaves a body without any such image, or without the option', async () => {
    expect(await getNewBody('![A](/uploads/a.png)')).toBeUndefined();
    expect(await getNewBody(tag, { widget: 'markdown' })).toBeUndefined();
  });
});
