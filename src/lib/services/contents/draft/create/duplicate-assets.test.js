// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createMockAssetFolder } from '$lib/test/factories';

/**
 * @import { Asset, AssetFolderInfo } from '$lib/types/private';
 */

const {
  mockGetAssetByPath,
  mockGetAssetFoldersByPath,
  mockGetAssetBlob,
  mockGetOwnedEntryFolderPath,
  mockGetField,
  mockGetTypedKeyPath,
  mockGetAssetLibraryFolderMap,
  mockGetDefaultAssetFolder,
} = vi.hoisted(() => ({
  mockGetAssetByPath: vi.fn(),
  mockGetAssetFoldersByPath: vi.fn(),
  mockGetAssetBlob: vi.fn(),
  mockGetOwnedEntryFolderPath: vi.fn(),
  mockGetField: vi.fn(),
  mockGetTypedKeyPath: vi.fn(),
  mockGetAssetLibraryFolderMap: vi.fn(),
  mockGetDefaultAssetFolder: vi.fn(),
}));

vi.mock('$lib/services/assets', () => ({
  getAssetByPath: mockGetAssetByPath,
}));

vi.mock('$lib/services/assets/folders', () => ({
  getAssetFoldersByPath: mockGetAssetFoldersByPath,
}));

vi.mock('$lib/services/assets/info', () => ({
  getAssetBlob: mockGetAssetBlob,
  // The real helper wraps an SVG image; the URL is all that matters here
  createDisplayBlobURL: vi.fn(async (/** @type {Blob} */ blob) => URL.createObjectURL(blob)),
}));

vi.mock('$lib/services/assets/entry-folder', () => ({
  getOwnedEntryFolderPath: mockGetOwnedEntryFolderPath,
}));

vi.mock('$lib/services/contents/entry/fields', async (importOriginal) => ({
  getDraftFieldArgs: /** @type {typeof import('$lib/services/contents/entry/fields')} */ (
    await importOriginal()
  ).getDraftFieldArgs,
  getField: mockGetField,
  getTypedKeyPath: mockGetTypedKeyPath,
}));

vi.mock('$lib/services/contents/fields', () => ({
  MEDIA_FIELD_TYPES: ['file', 'image'],
  RICH_TEXT_FIELD_TYPES: ['richtext', 'markdown'],
}));

vi.mock('$lib/services/contents/fields/file/helpers', () => ({
  getFieldReferenceFolder: vi.fn((args) =>
    mockGetDefaultAssetFolder(mockGetAssetLibraryFolderMap(args)),
  ),
}));

const { copyEntryRelativeAssets } = await import('./duplicate-assets');

/** @type {AssetFolderInfo} */
const entryFolder = {
  collectionName: 'posts',
  internalPath: 'content/posts',
  internalSubPath: '',
  publicPath: '',
  entryRelative: true,
  hasTemplateTags: false,
};

/** @type {AssetFolderInfo} */
const globalFolder = createMockAssetFolder();

/**
 * Create a saved asset.
 * @param {string} path Asset path.
 * @returns {Asset} Asset.
 */
const createAsset = (path) =>
  /** @type {Asset} */ ({
    path,
    name: path.split('/').pop(),
    sha: path,
    size: 5,
    kind: 'image',
    folder: entryFolder,
  });

const entry = {
  id: 'post-1',
  slug: 'hello',
  locales: {
    en: { path: 'content/posts/hello/index.md', slug: 'hello', content: {} },
    ja: { path: 'content/posts/hello/index.ja.md', slug: 'hello', content: {} },
  },
};

/** @type {any} */
let draft;
/** @type {any} */
let currentValues;
let blobURLCount = 0;

/**
 * Get the created blob URLs, in the order of creation.
 * @returns {string[]} Blob URLs.
 */
const getCreatedBlobURLs = () =>
  vi.mocked(URL.createObjectURL).mock.results.map(({ value }) => value);

beforeEach(() => {
  blobURLCount = 0;

  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
    blobURLCount += 1;

    return `blob:${blobURLCount}`;
  });

  draft = {
    originalEntry: entry,
    collection: { name: 'posts', _type: 'entry' },
    collectionName: 'posts',
    fileName: undefined,
    isIndexFile: false,
    defaultLocale: 'en',
  };

  currentValues = {
    en: { title: 'Hello', image: 'photo.jpg', body: 'Text' },
    ja: { title: 'こんにちは', image: 'photo.jpg', body: 'テキスト' },
  };

  mockGetOwnedEntryFolderPath.mockReturnValue('content/posts/hello');

  mockGetField.mockImplementation(({ keyPath }) => {
    if (keyPath.endsWith('image') || keyPath.startsWith('images.')) {
      return { name: 'image', widget: 'image' };
    }

    if (keyPath === 'attachment') {
      return { name: 'attachment', widget: 'file' };
    }

    if (keyPath === 'body') {
      return { name: 'body', widget: 'markdown' };
    }

    if (keyPath === 'html') {
      return { name: 'html', widget: 'richtext', format: 'html' };
    }

    if (keyPath === 'title') {
      return { name: 'title', widget: 'string' };
    }

    return undefined;
  });

  mockGetTypedKeyPath.mockImplementation(({ keyPath }) => keyPath.replace(/\.\d+/g, '.*'));
  mockGetAssetLibraryFolderMap.mockReturnValue({});
  mockGetDefaultAssetFolder.mockReturnValue(entryFolder);

  mockGetAssetByPath.mockImplementation(({ value }) => {
    const path = `content/posts/hello/${value.replace(/^\.\//, '')}`;

    return value.startsWith('/') || value.startsWith('http') ? undefined : createAsset(path);
  });

  mockGetAssetFoldersByPath.mockReturnValue([entryFolder]);

  mockGetAssetBlob.mockImplementation(
    async (/** @type {Asset} */ { name }) => new Blob([name], { type: 'image/jpeg' }),
  );
});

describe('copyEntryRelativeAssets()', () => {
  test('creates the blob URL for display, keeping the original file for the upload', async () => {
    const { createDisplayBlobURL } = await import('$lib/services/assets/info');
    const files = await copyEntryRelativeAssets({ draft, currentValues });
    const [[blobURL, { file }]] = Object.entries(files);

    // The copy can be an SVG image from the repository, which must not run script on the CMS
    // origin if its URL is opened in a new tab
    expect(createDisplayBlobURL).toHaveBeenCalledExactlyOnceWith(file);
    expect(currentValues.en.image).toBe(blobURL);
  });

  test('copies an image referenced from the entry and replaces the value with a blob URL', async () => {
    const files = await copyEntryRelativeAssets({ draft, currentValues });
    const [blobURL] = getCreatedBlobURLs();

    expect(blobURL).toBe('blob:1');
    expect(Object.keys(files)).toEqual([blobURL]);

    const { file, folder, replace } = files[blobURL];

    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe('photo.jpg');
    expect(file.type).toBe('image/jpeg');
    expect(await file.text()).toBe('photo.jpg');
    expect(folder).toBe(entryFolder);
    expect(replace).toBe(false);

    // The asset is referenced from both locales but copied once
    expect(mockGetAssetBlob).toHaveBeenCalledTimes(1);
    expect(currentValues.en.image).toBe(blobURL);
    expect(currentValues.ja.image).toBe(blobURL);
    // Other values are untouched
    expect(currentValues.en.title).toBe('Hello');
    expect(currentValues.en.body).toBe('Text');
  });

  test('copies the metadata of an asset along with it, such as the credit', async () => {
    const { assetMetadataFiles } = await import('$lib/services/assets/metadata');
    const metadataPath = '.sveltia/media/content/posts/hello/photo.jpg.json';

    /**
     * Create a metadata file.
     * @param {Record<string, any>} data Metadata.
     * @returns {any} File.
     */
    const createFile = (data) => ({
      path: metadataPath,
      name: 'photo.jpg.json',
      sha: 'abc',
      size: 0,
      text: JSON.stringify(data),
      type: 'assetMetadata',
    });

    assetMetadataFiles.current = [createFile({ credit: 'Photo by Jane' })];

    try {
      let files = await copyEntryRelativeAssets({ draft, currentValues });

      expect(Object.values(files)[0].metadata).toEqual({ credit: 'Photo by Jane' });

      // That of an unpublished entry, found on its pull request branch
      /**
       * Make the source entry an unpublished one with the given files on its branch.
       * @param {any[]} branchFiles Files.
       */
      const setBranchFiles = (branchFiles) => {
        draft.originalEntry = { ...entry, workflow: { pullRequest: { files: branchFiles } } };
        currentValues = { en: { image: 'photo.jpg' } };
      };

      setBranchFiles([
        { ...createFile({ credit: 'Photo by Ana' }), deleted: false },
        { path: 'content/posts/hello/index.md', sha: 'def', deleted: false },
      ]);
      files = await copyEntryRelativeAssets({ draft, currentValues });
      expect(Object.values(files)[0].metadata).toEqual({ credit: 'Photo by Ana' });

      // Removed by the pull request, or without its text
      setBranchFiles([{ path: metadataPath, sha: 'abc', deleted: true }]);
      files = await copyEntryRelativeAssets({ draft, currentValues });
      expect(Object.values(files)[0]).not.toHaveProperty('metadata');

      setBranchFiles([{ path: metadataPath, sha: 'other', deleted: false }]);
      files = await copyEntryRelativeAssets({ draft, currentValues });
      expect(Object.values(files)[0]).not.toHaveProperty('metadata');

      // Without its text, but the same as the published file
      setBranchFiles([{ path: metadataPath, sha: 'abc', deleted: false }]);
      files = await copyEntryRelativeAssets({ draft, currentValues });
      expect(Object.values(files)[0].metadata).toEqual({ credit: 'Photo by Jane' });

      // Not changed by the pull request
      setBranchFiles([]);
      files = await copyEntryRelativeAssets({ draft, currentValues });
      expect(Object.values(files)[0].metadata).toEqual({ credit: 'Photo by Jane' });
    } finally {
      assetMetadataFiles.current = [];
    }
  });

  test('looks each locale’s asset up relative to that locale’s entry file', async () => {
    currentValues = { en: { image: 'photo.jpg' }, ja: { image: 'photo.jpg' } };

    await copyEntryRelativeAssets({ draft, currentValues });

    expect(mockGetAssetByPath).toHaveBeenCalledWith(
      expect.objectContaining({ value: 'photo.jpg', locale: 'en' }),
    );
    expect(mockGetAssetByPath).toHaveBeenCalledWith(
      expect.objectContaining({ value: 'photo.jpg', locale: 'ja' }),
    );
  });

  test('looks the asset up with the field’s typed key path', async () => {
    currentValues = { en: { 'images.0.src': 'a.jpg' } };

    mockGetField.mockReturnValue({ name: 'src', widget: 'image' });
    mockGetTypedKeyPath.mockReturnValue('images.*.src');

    await copyEntryRelativeAssets({ draft, currentValues });

    expect(mockGetTypedKeyPath).toHaveBeenCalledWith({
      collectionName: 'posts',
      fileName: undefined,
      valueMap: currentValues.en,
      keyPath: 'images.0.src',
      isIndexFile: false,
    });
    expect(mockGetAssetLibraryFolderMap).toHaveBeenCalledWith({
      collectionName: 'posts',
      fileName: undefined,
      typedKeyPath: 'images.*.src',
      isIndexFile: false,
    });
    expect(mockGetAssetByPath).toHaveBeenCalledWith({
      value: 'a.jpg',
      entry,
      collectionName: 'posts',
      fileName: undefined,
      typedKeyPath: 'images.*.src',
      locale: 'en',
    });
  });

  test('copies the images embedded in a Markdown body', async () => {
    currentValues = {
      en: {
        body: [
          'Intro',
          '![First](./one.png)',
          '![Second](two.png "Title")',
          '![First again](./one.png)',
          '![Remote](https://example.com/three.png)',
        ].join('\n\n'),
      },
    };

    const files = await copyEntryRelativeAssets({ draft, currentValues });
    const blobURLs = getCreatedBlobURLs();

    expect(blobURLs).toHaveLength(2);
    expect(Object.keys(files)).toEqual(blobURLs);
    expect(files[blobURLs[0]].file.name).toBe('one.png');
    expect(files[blobURLs[1]].file.name).toBe('two.png');
    expect(currentValues.en.body).toBe(
      [
        'Intro',
        `![First](${blobURLs[0]})`,
        `![Second](${blobURLs[1]} "Title")`,
        `![First again](${blobURLs[0]})`,
        '![Remote](https://example.com/three.png)',
      ].join('\n\n'),
    );
  });

  test('replaces only the image source whose name is contained in another', async () => {
    currentValues = {
      en: {
        body: [
          '![Hero](hero-image.png)',
          '![Plain](image.png)',
          'See image.png for details.',
          '![Plain again](image.png "image.png")',
        ].join('\n\n'),
      },
    };

    // `image.png` is copied before `hero-image.png`, which contains its name
    mockGetAssetBlob.mockImplementation(async (/** @type {Asset} */ { name }) => {
      if (name === 'hero-image.png') {
        await new Promise((resolve) => {
          setTimeout(resolve, 10);
        });
      }

      return new Blob([name], { type: 'image/png' });
    });

    const files = await copyEntryRelativeAssets({ draft, currentValues });
    const blobURLs = Object.keys(files);
    const heroBlobURL = blobURLs.find((url) => files[url].file.name === 'hero-image.png');
    const plainBlobURL = blobURLs.find((url) => files[url].file.name === 'image.png');

    expect(blobURLs).toHaveLength(2);
    expect(currentValues.en.body).toBe(
      [
        `![Hero](${heroBlobURL})`,
        `![Plain](${plainBlobURL})`,
        // Text outside an image is left alone
        'See image.png for details.',
        `![Plain again](${plainBlobURL} "image.png")`,
      ].join('\n\n'),
    );
  });

  test('copies the images embedded in an HTML body', async () => {
    currentValues = {
      en: {
        html: [
          '<p>Intro</p>',
          '<p><img src="./one.png" alt="First"></p>',
          '<!-- <img src="two.png"> -->',
          '<p><a href="./one.png">Link</a><img src="./one.png" alt="First again"></p>',
          '<p><img src="https://example.com/three.png"></p>',
        ].join(''),
      },
    };

    const files = await copyEntryRelativeAssets({ draft, currentValues });
    const [blobURL] = getCreatedBlobURLs();

    // The image in the comment isn’t copied
    expect(Object.keys(files)).toEqual([blobURL]);
    expect(files[blobURL].file.name).toBe('one.png');
    expect(currentValues.en.html).toBe(
      [
        '<p>Intro</p>',
        `<p><img src="${blobURL}" alt="First"></p>`,
        '<!-- <img src="two.png"> -->',
        // A link to the same file is left alone
        `<p><a href="./one.png">Link</a><img src="${blobURL}" alt="First again"></p>`,
        '<p><img src="https://example.com/three.png"></p>',
      ].join(''),
    );
  });

  test('copies the other media embedded in an HTML or Markdown body', async () => {
    currentValues = {
      en: {
        html: [
          '<picture><source srcset="./one.png 2x, https://example.com/a.png 3x"></picture>',
          '<video src="./one.png" poster="./one.png"><source src="./one.png"></video>',
          '<audio src="./one.png"></audio>',
        ].join(''),
        body: '![a](./one.png)\n\n<img src="./one.png" alt="Raw">',
      },
    };

    const files = await copyEntryRelativeAssets({ draft, currentValues });
    const [blobURL] = Object.keys(files);

    // The file is copied once, however many references to it there are
    expect(Object.keys(files)).toEqual([blobURL]);
    expect(files[blobURL].file.name).toBe('one.png');
    expect(currentValues.en.html).toBe(
      [
        `<picture><source srcset="${blobURL} 2x, https://example.com/a.png 3x"></picture>`,
        `<video src="${blobURL}" poster="${blobURL}"><source src="${blobURL}"></video>`,
        `<audio src="${blobURL}"></audio>`,
      ].join(''),
    );
    expect(currentValues.en.body).toBe(`![a](${blobURL})\n\n<img src="${blobURL}" alt="Raw">`);
  });

  test('leaves an HTML body without an entry-relative image as is', async () => {
    const html = "<p class='a'>Text<br/><img src='/images/a.png'></p>";

    currentValues = { en: { html } };

    const files = await copyEntryRelativeAssets({ draft, currentValues });

    expect(files).toEqual({});
    // Not even serialized again
    expect(currentValues.en.html).toBe(html);
  });

  test('copies a file referenced from a File field', async () => {
    currentValues = { en: { attachment: 'doc.pdf' } };

    mockGetAssetBlob.mockResolvedValue(new Blob(['pdf'], { type: 'application/pdf' }));

    const files = await copyEntryRelativeAssets({ draft, currentValues });
    const [blobURL] = getCreatedBlobURLs();

    expect(files[blobURL].file.name).toBe('doc.pdf');
    expect(files[blobURL].file.type).toBe('application/pdf');
    expect(currentValues.en.attachment).toBe(blobURL);
  });

  test('does nothing for a new entry', async () => {
    draft.originalEntry = undefined;

    await expect(copyEntryRelativeAssets({ draft, currentValues })).resolves.toEqual({});
    expect(mockGetField).not.toHaveBeenCalled();
    expect(currentValues.en.image).toBe('photo.jpg');
  });

  test('falls back to any locale to find the entry file path', async () => {
    draft.defaultLocale = 'fr';

    await copyEntryRelativeAssets({ draft, currentValues });

    expect(mockGetOwnedEntryFolderPath).toHaveBeenCalledWith(
      draft.collection,
      'content/posts/hello/index.md',
    );
    expect(currentValues.en.image).toBe('blob:1');
  });

  test('leaves assets in a folder shared with the collection alone', async () => {
    // The entry is a file next to its assets, e.g. `content/posts/hello.md`
    mockGetOwnedEntryFolderPath.mockReturnValue(undefined);

    await expect(copyEntryRelativeAssets({ draft, currentValues })).resolves.toEqual({});
    expect(mockGetAssetByPath).not.toHaveBeenCalled();
    expect(currentValues.en.image).toBe('photo.jpg');
  });

  test('copies assets in a folder named after the entry with a template tag', async () => {
    // Hexo’s Post Asset Folder convention: `media_folder: '{{slug}}'`
    mockGetOwnedEntryFolderPath.mockReturnValue(undefined);
    mockGetDefaultAssetFolder.mockReturnValue({
      ...entryFolder,
      internalSubPath: '{{slug}}',
      hasTemplateTags: true,
    });

    const files = await copyEntryRelativeAssets({ draft, currentValues });

    expect(Object.keys(files)).toEqual(['blob:1']);
    expect(currentValues.en.image).toBe('blob:1');
  });

  test('leaves assets in a folder that is not entry-relative alone', async () => {
    mockGetDefaultAssetFolder.mockReturnValue(globalFolder);

    await expect(copyEntryRelativeAssets({ draft, currentValues })).resolves.toEqual({});
    expect(mockGetAssetByPath).not.toHaveBeenCalled();
    expect(currentValues.en.image).toBe('photo.jpg');
  });

  test('leaves the values alone when only an external media library is configured', async () => {
    // Without an internal `media_folder`, no folder is enabled in the library folder map
    mockGetDefaultAssetFolder.mockReturnValue(undefined);
    currentValues = {
      en: { image: 'https://res.cloudinary.com/demo/image/upload/photo.jpg', body: 'Text' },
    };

    await expect(copyEntryRelativeAssets({ draft, currentValues })).resolves.toEqual({});
    expect(mockGetAssetByPath).not.toHaveBeenCalled();
    expect(currentValues.en.image).toBe('https://res.cloudinary.com/demo/image/upload/photo.jpg');
  });

  test('leaves a value that does not resolve to an asset alone', async () => {
    currentValues = { en: { image: 'https://example.com/photo.jpg' } };

    await expect(copyEntryRelativeAssets({ draft, currentValues })).resolves.toEqual({});
    expect(mockGetAssetBlob).not.toHaveBeenCalled();
    expect(currentValues.en.image).toBe('https://example.com/photo.jpg');
  });

  test('leaves an asset stored outside the entry’s own folders alone', async () => {
    // The value resolves to an asset in the global folder, picked from the asset library
    mockGetAssetFoldersByPath.mockReturnValue([globalFolder]);

    await expect(copyEntryRelativeAssets({ draft, currentValues })).resolves.toEqual({});
    expect(mockGetAssetBlob).not.toHaveBeenCalled();
    expect(currentValues.en.image).toBe('photo.jpg');
  });

  test('leaves an asset that belongs to another collection alone', async () => {
    mockGetAssetFoldersByPath.mockReturnValue([{ ...entryFolder, collectionName: 'pages' }]);

    await expect(copyEntryRelativeAssets({ draft, currentValues })).resolves.toEqual({});
    expect(mockGetAssetBlob).not.toHaveBeenCalled();
  });

  test('matches the collection file of a file collection', async () => {
    draft.fileName = 'about';
    mockGetAssetFoldersByPath.mockReturnValue([{ ...entryFolder, fileName: 'about' }]);

    await copyEntryRelativeAssets({ draft, currentValues });

    expect(mockGetAssetByPath).toHaveBeenCalledWith(expect.objectContaining({ fileName: 'about' }));
    expect(currentValues.en.image).toBe('blob:1');
  });

  test('hands an SVG image to the display URL helper, keeping the original for the upload', async () => {
    const { createDisplayBlobURL } = await import('$lib/services/assets/info');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';

    currentValues = {
      en: { body: '![Diagram](diagram.svg)\n\n[View full size](diagram.svg)' },
    };

    mockGetAssetBlob.mockResolvedValue(new Blob([svg], { type: 'image/svg+xml' }));

    const files = await copyEntryRelativeAssets({ draft, currentValues });
    const { file } = files['blob:1'];

    // Only the image is pointed at the blob URL. The link keeps its relative path, which never
    // leads to a blob URL that could be opened in a new tab
    expect(currentValues.en.body).toBe('![Diagram](blob:1)\n\n[View full size](diagram.svg)');
    // The helper makes the URL point to a wrapper that can’t run script, see `getDisplayBlob()`
    expect(createDisplayBlobURL).toHaveBeenCalledExactlyOnceWith(file);
    // The original file is still the one to be saved
    expect(file.type).toBe('image/svg+xml');
    expect(await file.text()).toBe(svg);
  });

  test('leaves the reference as is if the asset cannot be downloaded', async () => {
    mockGetAssetBlob.mockRejectedValue(new Error('Failed to retrieve blob'));

    await expect(copyEntryRelativeAssets({ draft, currentValues })).resolves.toEqual({});
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(currentValues.en.image).toBe('photo.jpg');
    expect(currentValues.ja.image).toBe('photo.jpg');
  });

  test('skips values that are not strings or empty', async () => {
    currentValues = { en: { image: '', images: ['a.jpg'], count: 1, flag: true, none: null } };

    await expect(copyEntryRelativeAssets({ draft, currentValues })).resolves.toEqual({});
    expect(mockGetField).not.toHaveBeenCalled();
  });

  test('skips fields that cannot reference an asset', async () => {
    currentValues = { en: { title: 'photo.jpg', unknown: 'photo.jpg' } };

    await expect(copyEntryRelativeAssets({ draft, currentValues })).resolves.toEqual({});
    expect(mockGetTypedKeyPath).not.toHaveBeenCalled();
    expect(currentValues.en.title).toBe('photo.jpg');
    expect(currentValues.en.unknown).toBe('photo.jpg');
  });
});
