// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { customComponentRegistry } from '$lib/services/api/registries';
import { allAssetFolders } from '$lib/services/assets/folders';
import { getAssetReferenceTexts, getContainerKeyPaths } from '$lib/services/assets/reference-text';
import { findAssetReferenceFields } from '$lib/services/assets/references';
import { allAssets } from '$lib/services/assets/state';
import { cmsConfigErrors } from '$lib/services/config';
import { allEntries, allEntryFolders } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { searchAssets } from '$lib/services/search/assets';
import { initTestConfig, setAssets, setEntries } from '$lib/test/config';
import { createMockAsset, createMockEntry } from '$lib/test/factories';

vi.mock('$lib/services/assets/references', async (importOriginal) => {
  const actual = /** @type {any} */ (await importOriginal());

  return { ...actual, findAssetReferenceFields: vi.fn(actual.findAssetReferenceFields) };
});

const PHOTO_FIELDS = [
  { name: 'image', widget: 'image' },
  { name: 'alt', widget: 'string' },
  { name: 'caption', widget: 'text' },
  { name: 'link', widget: 'string', type: 'url' },
  { name: 'rating', widget: 'number' },
  { name: 'note', widget: 'markdown' },
];

/**
 * Load a configuration with a `posts` collection.
 * @param {object} [options] Options.
 * @param {any[]} [options.fields] Fields added to the title.
 * @param {Record<string, any>} [options.collection] Collection options.
 * @param {Record<string, any>} [options.config] Site options.
 */
const load = async ({ fields = [], collection = {}, config = {} } = {}) => {
  await initTestConfig({
    media_folder: 'static/uploads',
    public_folder: '/uploads',
    ...config,
    collections: [
      /** @type {any} */ ({
        name: 'posts',
        folder: 'content/posts',
        fields: [
          { name: 'title' },
          { name: 'photos', widget: 'list', fields: PHOTO_FIELDS },
          ...fields,
        ],
        ...collection,
      }),
    ],
  });
  expect(cmsConfigErrors.current).toEqual([]);
  // Resolve the collection first, as the app does
  getCollection('posts');
};

/**
 * Create an entry and its assets, then get the text collected for each asset.
 * @param {Record<string, any>[]} contents Content of each entry.
 * @param {any[]} assets Assets.
 * @returns {Record<string, string[]>} Text fragments keyed by file name.
 */
const collect = (contents, assets) => {
  setAssets(assets);
  setEntries(
    contents.map((content, index) =>
      createMockEntry({ slug: `entry-${index}`, content: { _default: content } }),
    ),
  );

  return Object.fromEntries(
    [...getAssetReferenceTexts()].map(([path, { fragments }]) => [
      /** @type {string} */ (path.split('/').pop()),
      fragments,
    ]),
  );
};

const a = createMockAsset({ name: 'a.jpg' });
const b = createMockAsset({ name: 'b.jpg' });

describe('getContainerKeyPaths()', () => {
  const image = /** @type {any} */ ({ widget: 'image' });
  const source = /** @type {any} */ ({ widget: 'image', _imageProperty: 'src' });

  test('gets the object or list item holding the field', () => {
    expect(getContainerKeyPaths('cover', image)).toEqual(['']);
    expect(getContainerKeyPaths('photos.0.image', image)).toEqual(['photos.0']);
    expect(getContainerKeyPaths('images.1', image)).toEqual(['']);
    expect(getContainerKeyPaths('photos.0.images.1', image)).toEqual(['photos.0']);
  });

  test('also gets the one holding an image object', () => {
    expect(getContainerKeyPaths('cover.src', source)).toEqual(['cover', '']);
    expect(getContainerKeyPaths('photos.0.image.src', source)).toEqual([
      'photos.0.image',
      'photos.0',
    ]);
    expect(getContainerKeyPaths('gallery.0.src', source)).toEqual(['gallery.0', '']);
  });
});

describe('getAssetReferenceTexts()', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  });

  test('collects the text next to the asset in every entry using it', async () => {
    await load();

    expect(
      collect(
        [
          {
            title: 'One',
            'photos.0.image': '/uploads/a.jpg',
            'photos.0.alt': 'Helm  cushion',
            'photos.0.caption': 'Shock cord\nlacing',
            'photos.0.link': 'https://example.com/',
            'photos.0.rating': 5,
            'photos.0.note': '**Blue** [canvas](https://example.com/)',
            'photos.1.image': '/uploads/b.jpg',
            'photos.1.alt': '',
            'photos.1.note': '',
          },
          { title: 'Two', 'photos.0.image': '/uploads/a.jpg', 'photos.0.alt': 'Dodger' },
        ],
        [a, b, createMockAsset({ name: 'unused.jpg' })],
      ),
    ).toEqual({ 'a.jpg': ['Helm cushion', 'Shock cord lacing', 'Blue canvas', 'Dodger'] });
  });

  test('takes numbers, and leaves out the type of a list item', async () => {
    await load({
      fields: [
        {
          name: 'blocks',
          widget: 'list',
          types: [
            {
              name: 'hero',
              fields: [{ name: 'image', widget: 'image' }, { name: 'caption' }, { name: 'body' }],
            },
          ],
        },
      ],
    });

    expect(
      collect(
        [
          {
            title: 'One',
            'blocks.0.type': 'hero',
            'blocks.0.image': '/uploads/a.jpg',
            'blocks.0.caption': 2023,
            'blocks.0.body': null,
          },
        ],
        [a],
      ),
    ).toEqual({ 'a.jpg': ['2023'] });
  });

  test('only takes the title for a file at the top level', async () => {
    await load({
      fields: [
        { name: 'summary' },
        { name: 'cover', widget: 'image' },
        { name: 'body', widget: 'markdown' },
      ],
    });

    expect(
      collect(
        [
          { title: 'The Old Barn', summary: 'Hay', cover: '/uploads/a.jpg' },
          { title: 'Boat', summary: 'Sea', body: 'Text\n\n![](/uploads/b.jpg)' },
        ],
        [a, b],
      ),
    ).toEqual({ 'a.jpg': ['The Old Barn'], 'b.jpg': ['Boat'] });
  });

  test('takes the properties of an image object and the text around it', async () => {
    await load({
      fields: [
        { name: 'cover', widget: 'image', fields: ['src', 'alt', 'width'] },
        {
          name: 'items',
          widget: 'list',
          fields: [{ name: 'image', widget: 'image', fields: ['src', 'alt'] }, { name: 'caption' }],
        },
      ],
    });

    expect(
      collect(
        [
          {
            title: 'One',
            'cover.src': '/uploads/a.jpg',
            'cover.alt': 'Barn',
            'cover.width': 400,
            'items.0.image.src': '/uploads/b.jpg',
            'items.0.image.alt': 'Hull',
            'items.0.caption': 'Keel',
          },
        ],
        [a, b],
      ),
    ).toEqual({ 'a.jpg': ['Barn', 'One'], 'b.jpg': ['Hull', 'Keel'] });
  });

  test('includes the captions of a locale without its own file, not another file’s', async () => {
    await load({
      config: { i18n: { structure: 'multiple_files', locales: ['en', 'ja', 'fr', 'de'] } },
      collection: {
        i18n: true,
        fields: [
          { name: 'title', i18n: true },
          {
            name: 'photos',
            widget: 'list',
            i18n: true,
            fields: [
              { name: 'image', widget: 'image', i18n: true },
              { name: 'caption', i18n: true },
            ],
          },
        ],
      },
    });

    const entry = createMockEntry({
      slug: 'one',
      content: {
        en: { 'photos.0.image': '/uploads/a.jpg', 'photos.0.caption': 'Barn' },
        ja: { 'photos.0.caption': '納屋' },
        fr: { 'photos.0.image': '/uploads/b.jpg', 'photos.0.caption': 'Grange' },
        // Without the list at all
        de: { title: 'Scheune' },
      },
    });

    // Each locale has a file of its own
    Object.entries(entry.locales).forEach(([locale, localized]) => {
      localized.path = `content/posts/one.${locale}.md`;
    });

    setAssets([a, b]);
    setEntries([entry]);

    const texts = getAssetReferenceTexts();

    expect(texts.get(a.path)?.fragments).toEqual(['Barn', '納屋']);
    expect(texts.get(b.path)?.fragments).toEqual(['納屋', 'Grange']);
  });

  test('tells apart files with the same name in entry folders', async () => {
    await load({
      collection: { media_folder: '', public_folder: '', path: '{{slug}}/index' },
    });

    const folder = /** @type {any} */ (
      (await import('$lib/services/assets/folders')).allAssetFolders.current.find(
        ({ collectionName }) => collectionName === 'posts',
      )
    );

    const assets = ['entry-0', 'entry-1'].map((slug) =>
      createMockAsset({ name: 'p.jpg', folderPath: `content/posts/${slug}`, asset: { folder } }),
    );

    setAssets(assets);
    setEntries(
      ['Helm', 'Hull'].map((caption, index) => {
        const entry = createMockEntry({
          slug: `entry-${index}`,
          content: { _default: { 'photos.0.image': 'p.jpg', 'photos.0.caption': caption } },
        });

        entry.subPath = `entry-${index}/index`;
        entry.locales._default.path = `content/posts/entry-${index}/index.md`;

        return entry;
      }),
    );

    expect([...getAssetReferenceTexts()].map(([path, { text }]) => [path, text])).toEqual([
      ['content/posts/entry-0/p.jpg', 'Helm'],
      ['content/posts/entry-1/p.jpg', 'Hull'],
    ]);
  });

  test('is only collected again once the entries change, and is searched', async () => {
    await load();

    const asset = createMockAsset({ name: 'pxl_20260822.webp' });
    const content = { 'photos.0.image': '/uploads/pxl_20260822.webp' };

    collect([{ ...content, 'photos.0.alt': 'helm cushion' }], [asset]);

    const texts = getAssetReferenceTexts();

    expect(getAssetReferenceTexts()).toBe(texts);
    expect(searchAssets({ assets: [asset], terms: 'cushion helm' })).toEqual([asset]);
    expect(searchAssets({ assets: [asset], terms: 'pxl helm' })).toEqual([asset]);

    collect([{ ...content, 'photos.0.alt': 'shock cord' }], [asset]);

    expect(searchAssets({ assets: [asset], terms: 'helm' })).toEqual([]);
    expect(searchAssets({ assets: [asset], terms: 'shock cord' })).toEqual([asset]);
  });

  test('is empty without entries or assets', async () => {
    await load();

    expect(collect([], [a])).toEqual({});
    expect(collect([{ title: 'One' }], [])).toEqual({});
  });

  test('is empty if the entries can’t be read', async () => {
    await load();

    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    setAssets([a]);
    setEntries([/** @type {any} */ ({ id: 'broken', locales: null })]);

    expect(getAssetReferenceTexts().size).toBe(0);
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });
});

describe('getAssetReferenceTexts() cache', () => {
  /**
   * Create an entry with a captioned photo.
   * @param {number} index Entry number.
   * @param {string} [alt] Alternative text.
   * @returns {any} Entry.
   */
  const createEntry = (index, alt = `alt-${index}`) =>
    createMockEntry({
      slug: `entry-${index}`,
      content: { _default: { 'photos.0.image': '/uploads/a.jpg', 'photos.0.alt': alt } },
    });

  /**
   * Get the texts, along with the entries scanned for them.
   * @returns {{ fragments: string[] | undefined, scanned: any[] }} Result.
   */
  const scan = () => {
    vi.mocked(findAssetReferenceFields).mockClear();

    const fragments = getAssetReferenceTexts().get(a.path)?.fragments;

    return {
      fragments,
      scanned: vi
        .mocked(findAssetReferenceFields)
        .mock.calls.flatMap(([, options]) => options?.entries ?? []),
    };
  };

  /**
   * Replace the entry list with a copy of itself, so the texts are collected again.
   */
  const touch = () => {
    setEntries([...allEntries.current]);
  };

  /** @type {any[]} */
  let entries;

  beforeEach(async () => {
    await load();
    entries = [createEntry(0), createEntry(1)];
    setAssets([a, b]);
    setEntries(entries);
    scan();
  });

  test('scans a replaced or added entry only', () => {
    const edited = createEntry(1, 'edited');
    const added = createEntry(2);

    setEntries([entries[0], edited]);
    expect(scan()).toEqual({ fragments: ['alt-0', 'edited'], scanned: [edited] });

    setEntries([entries[0], edited, added]);
    expect(scan()).toEqual({ fragments: ['alt-0', 'edited', 'alt-2'], scanned: [added] });
  });

  test('drops the text of a removed entry without scanning', () => {
    setEntries([entries[1]]);
    expect(scan()).toEqual({ fragments: ['alt-1'], scanned: [] });
  });

  test('follows the order of the entries without scanning', () => {
    setEntries([entries[1], entries[0]]);
    expect(scan()).toEqual({ fragments: ['alt-1', 'alt-0'], scanned: [] });
  });

  test('doesn’t scan when a save replaces the asset list with the same files', () => {
    setAssets([...allAssets.current]);
    touch();
    expect(scan().scanned).toEqual([]);

    // Commit metadata alone doesn’t change what an entry refers to
    setAssets([{ ...a, commitDate: new Date() }, b]);
    expect(scan().scanned).toEqual([]);
  });

  test.each([
    ['an added asset', () => [a, b, createMockAsset({ name: 'c.jpg' })]],
    ['a removed asset', () => [a]],
    ['a moved asset', () => [a, { ...b, path: 'static/uploads/d.jpg' }]],
    ['an asset in another folder', () => [a, { ...b, folder: { ...b.folder } }]],
    ['an added workflow asset', () => [a, b, { ...b, path: 'x.jpg', workflow: {} }]],
  ])('scans every entry again with %s', (_name, getAssets) => {
    setAssets(/** @type {any[]} */ (getAssets()));
    touch();
    expect(scan().scanned).toEqual(entries);
  });

  test('scans every entry again with another configuration', async () => {
    // The photos are no longer fields, so nothing refers to the file
    await load({ collection: { fields: [{ name: 'title' }] } });
    touch();
    expect(scan()).toEqual({ fragments: undefined, scanned: entries });
  });

  test('scans every entry again with other asset or entry folders', () => {
    allAssetFolders.current = [...allAssetFolders.current];
    touch();
    expect(scan().scanned).toEqual(entries);

    allEntryFolders.current = [...allEntryFolders.current];
    touch();
    expect(scan().scanned).toEqual(entries);
  });

  test('scans every entry again once a custom editor component is registered', () => {
    customComponentRegistry.set('test-component', /** @type {any} */ ({}));
    touch();
    expect(scan().scanned).toEqual(entries);
    customComponentRegistry.delete('test-component');
  });

  test('scans every entry each time with a date tag in a folder path', () => {
    allAssetFolders.current = [
      ...allAssetFolders.current,
      /** @type {any} */ ({
        collectionName: 'other',
        internalPath: 'static/{{year}}',
        publicPath: '/{{year}}',
        entryRelative: false,
        hasTemplateTags: true,
      }),
    ];
    touch();
    expect(scan().scanned).toEqual(entries);
    touch();
    expect(scan().scanned).toEqual(entries);
  });

  test('scans an entry again if scanning it has failed', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const added = createEntry(2);

    vi.mocked(findAssetReferenceFields).mockImplementationOnce(() => {
      throw new Error('Broken');
    });
    setEntries([...entries, added]);
    expect(scan().fragments).toBeUndefined();
    error.mockRestore();

    touch();
    expect(scan()).toEqual({ fragments: ['alt-0', 'alt-1', 'alt-2'], scanned: [added] });
  });
});
