// @vitest-environment happy-dom

import { afterEach, describe, expect, test } from 'vitest';

import {
  ASSET_METADATA_DIR,
  assetMetadataFiles,
  createAssetMetadata,
  getAssetMetadata,
  getAssetMetadataCopy,
  getAssetMetadataFile,
  getAssetMetadataPath,
  getAssetPathFromMetadataPath,
  getBranchAssetMetadataFile,
  getCreditDisplayHTML,
  getUsedAssetTags,
  isAssetMetadataPath,
  isInAssetMetadataDir,
  parseAssetMetadata,
  serializeAssetMetadata,
} from '$lib/services/assets/metadata';

/**
 * @import { BaseAssetMetadataListItem } from '$lib/types/private';
 */

/**
 * Create an asset metadata file list item.
 * @param {string} assetPath Path of the asset the file describes.
 * @param {any} data File content, stringified unless it’s a string.
 * @returns {BaseAssetMetadataListItem} File.
 */
const createFile = (assetPath, data) => {
  const path = getAssetMetadataPath(assetPath);

  return {
    path,
    name: /** @type {string} */ (path.split('/').pop()),
    sha: 'abc',
    size: 0,
    text: typeof data === 'string' ? data : JSON.stringify(data),
    type: 'assetMetadata',
  };
};

describe('paths', () => {
  test('mirrors the repository in the asset metadata folder', () => {
    expect(ASSET_METADATA_DIR).toBe('.sveltia/media');
    expect(getAssetMetadataPath('static/images/photo.jpg')).toBe(
      '.sveltia/media/static/images/photo.jpg.json',
    );
    expect(getAssetPathFromMetadataPath('.sveltia/media/static/images/photo.jpg.json')).toBe(
      'static/images/photo.jpg',
    );
    // A file at the root directory
    expect(getAssetPathFromMetadataPath(getAssetMetadataPath('photo.jpg'))).toBe('photo.jpg');
  });

  test('tells the asset metadata files apart from other files', () => {
    expect(isInAssetMetadataDir('.sveltia/media/static/photo.jpg.json')).toBe(true);
    expect(isInAssetMetadataDir('.sveltia/media/static/photo.jpg')).toBe(true);
    expect(isInAssetMetadataDir('.sveltia/config.json')).toBe(false);
    expect(isInAssetMetadataDir('static/.sveltia/media/photo.jpg.json')).toBe(false);
    expect(isInAssetMetadataDir('.sveltia/media-backup/photo.jpg.json')).toBe(false);

    expect(isAssetMetadataPath('.sveltia/media/static/photo.jpg.json')).toBe(true);
    expect(isAssetMetadataPath('.sveltia/media/photo.json')).toBe(true);
    // Not JSON, or no asset name before the extension
    expect(isAssetMetadataPath('.sveltia/media/static/photo.jpg')).toBe(false);
    expect(isAssetMetadataPath('.sveltia/media/.json')).toBe(false);
    expect(isAssetMetadataPath('.sveltia/media/static/.json')).toBe(false);
    expect(isAssetMetadataPath('.sveltia/config.json')).toBe(false);
  });
});

describe('parseAssetMetadata()', () => {
  test('reads the credit, source and alternative text', () => {
    const credit = 'Photo by <a href="https://unsplash.com/@jane">Jane</a> on Unsplash';

    expect(
      parseAssetMetadata(
        JSON.stringify({
          version: 1,
          credit,
          source: { service: 'unsplash', id: 'abc', url: 'https://unsplash.com/photos/abc' },
          alt: { en: 'A cow', ja: '牛' },
          custom: 'kept in the file, but not read',
        }),
      ),
    ).toEqual({
      credit,
      source: { service: 'unsplash', id: 'abc', url: 'https://unsplash.com/photos/abc' },
      alt: { en: 'A cow', ja: '牛' },
    });
  });

  test('reads the description and license', () => {
    expect(
      parseAssetMetadata(
        JSON.stringify({
          description: { en: 'A red barn on a hill', ja: '', de: 1 },
          license: { name: ' Pexels License ', url: 'https://www.pexels.com/license/' },
        }),
      ),
    ).toEqual({
      description: { en: 'A red barn on a hill' },
      license: { name: 'Pexels License', url: 'https://www.pexels.com/license/' },
    });
    // A license without a name, or with a link that isn’t a web page
    expect(parseAssetMetadata(JSON.stringify({ license: { url: 'https://example.com/' } }))).toBe(
      undefined,
    );
    expect(
      parseAssetMetadata(JSON.stringify({ license: { name: 'CC0', url: 'ftp://example.com/' } })),
    ).toEqual({ license: { name: 'CC0' } });
    // A link is trimmed, and one with a space in it is left out
    expect(
      parseAssetMetadata(
        JSON.stringify({ license: { name: 'CC0', url: ' https://example.com/cc0 ' } }),
      ),
    ).toEqual({ license: { name: 'CC0', url: 'https://example.com/cc0' } });
    expect(
      parseAssetMetadata(
        JSON.stringify({ license: { name: 'CC0', url: 'https://example.com/c c0' } }),
      ),
    ).toEqual({ license: { name: 'CC0' } });
    expect(parseAssetMetadata(JSON.stringify({ license: 'CC0', description: 'x' }))).toBe(
      undefined,
    );
  });

  test('reads the values of the custom properties', () => {
    expect(
      parseAssetMetadata(
        JSON.stringify({
          fields: {
            location: 'Hokkaido',
            year: 2024,
            featured: false,
            caption: { en: 'A barn', ja: '' },
            empty: ' ',
            list: ['a'],
            nested: { en: 1 },
          },
        }),
      ),
    ).toEqual({
      fields: { location: 'Hokkaido', year: 2024, featured: false, caption: { en: 'A barn' } },
    });
    expect(parseAssetMetadata(JSON.stringify({ fields: ['a'] }))).toBe(undefined);
  });

  test('reads the focal point, leaving out one that isn’t within the image', () => {
    expect(parseAssetMetadata(JSON.stringify({ focus: { x: 30.5, y: 70 } }))).toEqual({
      focus: { x: 30.5, y: 70 },
    });
    expect(parseAssetMetadata(JSON.stringify({ focus: { x: 0, y: 100 } }))).toEqual({
      focus: { x: 0, y: 100 },
    });

    [
      { x: 101, y: 50 },
      { x: -1, y: 50 },
      { x: '30', y: 70 },
      { x: 30 },
      '30% 70%',
      [30, 70],
    ].forEach((focus) => {
      expect(parseAssetMetadata(JSON.stringify({ focus }))).toBe(undefined);
    });
  });

  test('reads the tags, leaving out the duplicates and the values that aren’t text', () => {
    expect(
      parseAssetMetadata(JSON.stringify({ tags: [' barn ', 'farm', 'barn', '', 3, null] })),
    ).toEqual({ tags: ['barn', 'farm'] });
    expect(parseAssetMetadata(JSON.stringify({ tags: 'barn' }))).toBe(undefined);
    expect(parseAssetMetadata(JSON.stringify({ tags: [] }))).toBe(undefined);
  });

  test('sanitizes the credit to text and links', () => {
    expect(
      parseAssetMetadata(
        JSON.stringify({
          credit:
            '<b>Photo</b> by <a href="https://example.com/" onclick="alert(1)">Jane</a>' +
            '<script>alert(1)</script><img src="x" onerror="alert(1)">',
        }),
      ),
    ).toEqual({ credit: 'Photo by <a href="https://example.com/">Jane</a>' });

    // Nothing is left once sanitized
    expect(parseAssetMetadata(JSON.stringify({ credit: '<script>alert(1)</script>' }))).toBe(
      undefined,
    );
  });

  test('leaves out the properties of an unexpected type', () => {
    expect(
      parseAssetMetadata(
        JSON.stringify({
          credit: 1,
          source: { service: 'pexels', id: 2, url: 'ftp://example.com/photo' },
          alt: { en: 'A cow', ja: '', de: 3 },
        }),
      ),
    ).toEqual({ source: { service: 'pexels' }, alt: { en: 'A cow' } });

    expect(
      parseAssetMetadata(
        JSON.stringify({ credit: ' ', source: { id: 'abc' }, alt: ['A cow'], version: 1 }),
      ),
    ).toBe(undefined);

    expect(parseAssetMetadata(JSON.stringify({ source: 'unsplash', alt: { en: ' ' } }))).toBe(
      undefined,
    );

    // A URL that can’t be parsed
    expect(
      parseAssetMetadata(JSON.stringify({ source: { service: 'pexels', url: 'https://' } })),
    ).toEqual({ source: { service: 'pexels' } });
  });

  test('ignores a file that isn’t a JSON object', () => {
    expect(parseAssetMetadata(undefined)).toBe(undefined);
    expect(parseAssetMetadata('')).toBe(undefined);
    expect(parseAssetMetadata('{ credit: ')).toBe(undefined);
    expect(parseAssetMetadata('["Photo by Jane"]')).toBe(undefined);
    expect(parseAssetMetadata('null')).toBe(undefined);
  });
});

describe('createAssetMetadata()', () => {
  test('creates the metadata of an imported stock photo', () => {
    const credit = 'Photo by <a href="https://unsplash.com/@jane">Jane</a> on Unsplash';

    expect(
      createAssetMetadata({
        credit: `${credit}<script>alert(1)</script>`,
        source: { service: 'unsplash', id: 'abc', url: 'https://unsplash.com/photos/abc' },
      }),
    ).toEqual({
      credit,
      source: { service: 'unsplash', id: 'abc', url: 'https://unsplash.com/photos/abc' },
    });

    expect(
      createAssetMetadata({
        source: { service: 'pexels', id: '1' },
        license: { name: 'Pexels License', url: 'https://www.pexels.com/license/' },
      }),
    ).toEqual({
      source: { service: 'pexels', id: '1' },
      license: { name: 'Pexels License', url: 'https://www.pexels.com/license/' },
    });

    expect(createAssetMetadata({ source: { service: 'picsum', id: '1' } })).toEqual({
      source: { service: 'picsum', id: '1' },
    });
    expect(createAssetMetadata({})).toBe(undefined);
  });
});

describe('serializeAssetMetadata()', () => {
  test('writes the metadata as indented JSON ending with a newline', () => {
    const metadata = { credit: 'Photo by Jane', source: { service: 'pexels', id: '1' } };
    const text = serializeAssetMetadata(metadata);

    expect(text).toBe(
      '{\n  "credit": "Photo by Jane",\n  "source": {\n    "service": "pexels",\n    "id": "1"\n  }\n}\n',
    );
    expect(parseAssetMetadata(text)).toEqual(metadata);
  });
});

describe('getAssetMetadata()', () => {
  afterEach(() => {
    assetMetadataFiles.current = [];
  });

  test('gets the metadata of an asset by its path', () => {
    assetMetadataFiles.current = [
      createFile('static/images/a.jpg', { credit: 'Photo by Jane' }),
      createFile('static/images/b.jpg', '{'),
    ];

    expect(getAssetMetadata({ path: 'static/images/a.jpg' })).toEqual({ credit: 'Photo by Jane' });
    // A file that can’t be read
    expect(getAssetMetadata({ path: 'static/images/b.jpg' })).toBe(undefined);
    // No file
    expect(getAssetMetadata({ path: 'static/images/c.jpg' })).toBe(undefined);
  });

  test('reads the files again once they’re replaced', () => {
    assetMetadataFiles.current = [createFile('a.jpg', { credit: 'Photo by Jane' })];
    expect(getAssetMetadata({ path: 'a.jpg' })?.credit).toBe('Photo by Jane');

    assetMetadataFiles.current = [createFile('a.jpg', { credit: 'Photo by Joe' })];
    expect(getAssetMetadata({ path: 'a.jpg' })?.credit).toBe('Photo by Joe');
  });

  test('keeps the metadata of an unchanged file when the files are replaced', () => {
    assetMetadataFiles.current = [
      createFile('a.jpg', { credit: 'Photo by Jane' }),
      createFile('b.jpg', { credit: 'Photo by Joe' }),
    ];

    const a = getAssetMetadata({ path: 'a.jpg' });
    const b = getAssetMetadata({ path: 'b.jpg' });

    // New file objects, as a backend gives on the next load, with one file changed
    assetMetadataFiles.current = [
      createFile('a.jpg', { credit: 'Photo by Jane' }),
      createFile('b.jpg', { credit: 'Photo by Ann' }),
    ];

    expect(getAssetMetadata({ path: 'a.jpg' })).toBe(a);
    expect(getAssetMetadata({ path: 'b.jpg' })).not.toBe(b);
    expect(getAssetMetadata({ path: 'b.jpg' })?.credit).toBe('Photo by Ann');
  });

  test('parses a file again once it’s removed and added back', () => {
    assetMetadataFiles.current = [createFile('a.jpg', { credit: 'Photo by Jane' })];

    const a = getAssetMetadata({ path: 'a.jpg' });

    assetMetadataFiles.current = [];
    expect(getAssetMetadata({ path: 'a.jpg' })).toBe(undefined);

    assetMetadataFiles.current = [createFile('a.jpg', { credit: 'Photo by Jane' })];
    expect(getAssetMetadata({ path: 'a.jpg' })).toEqual(a);
    expect(getAssetMetadata({ path: 'a.jpg' })).not.toBe(a);
  });
});

describe('getAssetMetadataFile()', () => {
  afterEach(() => {
    assetMetadataFiles.current = [];
  });

  test('gets the metadata file of an asset', () => {
    const file = createFile('a.jpg', { credit: 'A' });

    assetMetadataFiles.current = [file];

    expect(getAssetMetadataFile('a.jpg')).toBe(file);
    expect(getAssetMetadataFile('b.jpg')).toBe(undefined);
  });
});

describe('getBranchAssetMetadataFile()', () => {
  afterEach(() => {
    assetMetadataFiles.current = [];
  });

  test('takes the file on the branch, or the one on the configured branch', () => {
    const published = createFile('a.jpg', { credit: 'A' });
    const path = '.sveltia/media/a.jpg.json';

    assetMetadataFiles.current = [published];

    expect(getBranchAssetMetadataFile('a.jpg')).toBe(published);
    expect(getBranchAssetMetadataFile('a.jpg', [])).toBe(published);
    expect(getBranchAssetMetadataFile('b.jpg')).toBe(undefined);

    const branchFile = { path, sha: 'new', size: 0, text: '{}', deleted: false };

    expect(getBranchAssetMetadataFile('a.jpg', [branchFile])).toBe(branchFile);
    expect(getBranchAssetMetadataFile('a.jpg', new Map([[path, branchFile]]))).toBe(branchFile);
    // Deleted by the pull request
    expect(getBranchAssetMetadataFile('a.jpg', [{ ...branchFile, deleted: true }])).toBe(undefined);
    // Without its text, which is that of the file with the same Git object ID
    expect(
      getBranchAssetMetadataFile('a.jpg', [{ path, sha: 'abc', size: 0, deleted: false }]),
    ).toEqual({ path, sha: 'abc', size: 0, deleted: false, text: published.text });
    expect(
      getBranchAssetMetadataFile('a.jpg', [{ path, sha: 'other', size: 0, deleted: false }])?.text,
    ).toBe(undefined);
  });

  test('takes a file the pull request has renamed as gone from its old path', () => {
    assetMetadataFiles.current = [createFile('a.jpg', { credit: 'A' })];

    const renamed = {
      path: '.sveltia/media/b.jpg.json',
      previousPath: '.sveltia/media/a.jpg.json',
      sha: 'abc',
      size: 0,
      deleted: false,
      renamed: true,
    };

    expect(getBranchAssetMetadataFile('a.jpg', [renamed])).toBe(undefined);
    expect(getBranchAssetMetadataFile('a.jpg', new Map([[renamed.path, renamed]]))).toBe(undefined);
    expect(getBranchAssetMetadataFile('b.jpg', [renamed])?.path).toBe(renamed.path);
  });
});

describe('getAssetMetadataCopy()', () => {
  afterEach(() => {
    assetMetadataFiles.current = [];
  });

  test('gets a copy of the cached metadata', () => {
    assetMetadataFiles.current = [createFile('a.jpg', { credit: 'A' })];

    const copy = getAssetMetadataCopy({ path: 'a.jpg' });

    expect(copy).toEqual({ credit: 'A' });
    expect(copy).not.toBe(getAssetMetadata({ path: 'a.jpg' }));
    expect(getAssetMetadataCopy({ path: 'b.jpg' })).toBe(undefined);
  });
});

describe('getCreditDisplayHTML()', () => {
  test('opens the links in a new tab', () => {
    expect(
      getCreditDisplayHTML(
        'Photo by <a href="https://example.com/" onclick="x()">Jane</a><script>x()</script>',
      ),
    ).toBe(
      'Photo by <a href="https://example.com/" target="_blank" rel="noopener noreferrer">Jane</a>',
    );
  });
});

describe('getUsedAssetTags()', () => {
  afterEach(() => {
    assetMetadataFiles.current = [];
  });

  test('gets the tags given to any asset, sorted', () => {
    assetMetadataFiles.current = [
      createFile('a.jpg', { tags: ['sea', 'barn'] }),
      createFile('b.jpg', { tags: ['barn', 'farm'] }),
      createFile('c.jpg', { credit: 'Photo by Jane' }),
    ];

    expect(getUsedAssetTags()).toEqual(['barn', 'farm', 'sea']);
  });
});
