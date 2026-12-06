// @vitest-environment happy-dom

import { afterEach, describe, expect, test } from 'vitest';

import {
  assetMetadataFiles,
  getAssetMetadata,
  getAssetMetadataPath,
} from '$lib/services/assets/metadata';
import {
  applyAssetMetadataChanges,
  applyMergedAssetMetadata,
  createMetadataMoveChanges,
  createMetadataWriteChanges,
  getAssetMetadataChanges,
  isSameMetadataText,
} from '$lib/services/assets/metadata-changes';

/**
 * @import { BaseAssetMetadataListItem, FileChange, WorkflowFile } from '$lib/types/private';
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

describe('isSameMetadataText()', () => {
  test('compares the metadata, not the formatting', () => {
    expect(isSameMetadataText(undefined, undefined)).toBe(true);
    expect(isSameMetadataText('{"a":1}', '{\n  "a": 1\n}\n')).toBe(true);
    expect(isSameMetadataText('{"a":1}', '{"a":2}')).toBe(false);
    expect(isSameMetadataText('{"a":1}', undefined)).toBe(false);
    expect(isSameMetadataText('{', '{}')).toBe(false);
  });
});

describe('createMetadataWriteChanges()', () => {
  const file = { path: '.sveltia/media/a.jpg.json', sha: 'abc', text: '{"a":1}' };

  test('creates, updates or deletes the file, or leaves it as it is', () => {
    expect(createMetadataWriteChanges(undefined, file.path, '{}')).toEqual([
      { action: 'create', path: file.path, data: '{}' },
    ]);
    expect(createMetadataWriteChanges(file, file.path, '{"a":2}')).toEqual([
      { action: 'update', path: file.path, previousSha: 'abc', data: '{"a":2}' },
    ]);
    expect(createMetadataWriteChanges(file, file.path, undefined)).toEqual([
      { action: 'delete', path: file.path, previousSha: 'abc' },
    ]);
    expect(createMetadataWriteChanges(undefined, file.path, undefined)).toEqual([]);
    // The same metadata, written by hand
    expect(createMetadataWriteChanges(file, file.path, '{\n  "a": 1\n}\n')).toEqual([]);
  });
});

describe('createMetadataMoveChanges()', () => {
  const file = { path: '.sveltia/media/a.jpg.json', sha: 'abc' };
  const leftover = { path: '.sveltia/media/b.jpg.json', sha: 'def', text: '{"b":1}' };
  const { path } = leftover;

  test('moves the file, or deletes it when no text is left', () => {
    expect(createMetadataMoveChanges({ file, leftover: undefined, path, text: '{}' })).toEqual([
      { action: 'move', previousPath: file.path, path, previousSha: 'abc', data: '{}' },
    ]);
    expect(createMetadataMoveChanges({ file, leftover: undefined, path, text: undefined })).toEqual(
      [{ action: 'delete', path: file.path, previousSha: 'abc' }],
    );
  });

  test('writes over a file left at the new path rather than moving onto it', () => {
    expect(createMetadataMoveChanges({ file, leftover, path, text: '{}' })).toEqual([
      { action: 'update', path, previousSha: 'def', data: '{}' },
      { action: 'delete', path: file.path, previousSha: 'abc' },
    ]);
    // The file left there holds the same metadata already
    expect(createMetadataMoveChanges({ file, leftover, path, text: '{\n  "b": 1\n}\n' })).toEqual([
      { action: 'delete', path: file.path, previousSha: 'abc' },
    ]);
    expect(createMetadataMoveChanges({ file, leftover, path, text: undefined })).toEqual([
      { action: 'delete', path, previousSha: 'def' },
      { action: 'delete', path: file.path, previousSha: 'abc' },
    ]);
  });

  test('writes the text at the new path for an asset without a file', () => {
    expect(
      createMetadataMoveChanges({ file: undefined, leftover: undefined, path, text: '{}' }),
    ).toEqual([{ action: 'create', path, data: '{}' }]);
    expect(createMetadataMoveChanges({ file: undefined, leftover, path, text: '{}' })).toEqual([
      { action: 'update', path, previousSha: 'def', data: '{}' },
    ]);
    expect(
      createMetadataMoveChanges({ file: undefined, leftover: undefined, path, text: undefined }),
    ).toEqual([]);
  });
});

describe('getAssetMetadataChanges()', () => {
  afterEach(() => {
    assetMetadataFiles.current = [];
  });

  test('moves and deletes the metadata files along with the assets', () => {
    assetMetadataFiles.current = [
      createFile('images/a.jpg', { credit: 'A' }),
      createFile('images/b.jpg', { credit: 'B' }),
      createFile('images/c.jpg', { credit: 'C' }),
    ];

    expect(
      getAssetMetadataChanges([
        { action: 'move', path: 'photos/a.jpg', previousPath: 'images/a.jpg', data: 'x' },
        { action: 'delete', path: 'images/b.jpg' },
        // Replaced: the metadata is kept
        { action: 'update', path: 'images/c.jpg', data: 'x' },
        // No metadata
        { action: 'delete', path: 'images/d.jpg' },
        { action: 'move', path: 'photos/e.jpg', previousPath: 'images/e.jpg', data: 'x' },
        // An entry
        { action: 'create', path: 'posts/a.md', data: 'x' },
      ]),
    ).toEqual([
      {
        action: 'move',
        path: '.sveltia/media/photos/a.jpg.json',
        previousPath: '.sveltia/media/images/a.jpg.json',
        previousSha: 'abc',
        data: '{"credit":"A"}',
      },
      { action: 'delete', path: '.sveltia/media/images/b.jpg.json', previousSha: 'abc' },
    ]);
  });

  test('deletes the metadata file left at the path of a new asset if asked', () => {
    assetMetadataFiles.current = [createFile('images/a.jpg', { credit: 'A' })];

    const changes = /** @type {FileChange[]} */ ([
      { action: 'create', path: 'images/a.jpg', data: 'x' },
      { action: 'create', path: 'images/b.jpg', data: 'x' },
    ]);

    expect(getAssetMetadataChanges(changes)).toEqual([]);
    expect(getAssetMetadataChanges(changes, { clearOrphans: true })).toEqual([
      { action: 'delete', path: '.sveltia/media/images/a.jpg.json', previousSha: 'abc' },
    ]);
  });

  test('writes over or deletes the metadata file left where an asset is moved', () => {
    assetMetadataFiles.current = [
      createFile('a.jpg', { credit: 'A' }),
      createFile('b.jpg', { credit: 'Left behind' }),
      createFile('d.jpg', { credit: 'Left behind' }),
      createFile('e.jpg', { credit: 'E' }),
      createFile('f.jpg', { credit: 'F' }),
    ];

    expect(
      getAssetMetadataChanges(
        [
          // Over a file left behind
          { action: 'move', path: 'b.jpg', previousPath: 'a.jpg', data: 'x' },
          // No metadata of its own
          { action: 'move', path: 'd.jpg', previousPath: 'c.jpg', data: 'x' },
          // To the path of an asset moved away at the same time
          { action: 'move', path: 'e.jpg', previousPath: 'f.jpg', data: 'x' },
          { action: 'move', path: 'g.jpg', previousPath: 'e.jpg', data: 'x' },
        ],
        { clearOrphans: true },
      ),
    ).toEqual([
      {
        action: 'update',
        path: '.sveltia/media/b.jpg.json',
        previousSha: 'abc',
        data: '{"credit":"A"}',
      },
      { action: 'delete', path: '.sveltia/media/a.jpg.json', previousSha: 'abc' },
      { action: 'delete', path: '.sveltia/media/d.jpg.json', previousSha: 'abc' },
      {
        action: 'move',
        path: '.sveltia/media/e.jpg.json',
        previousPath: '.sveltia/media/f.jpg.json',
        previousSha: 'abc',
        data: '{"credit":"F"}',
      },
      {
        action: 'move',
        path: '.sveltia/media/g.jpg.json',
        previousPath: '.sveltia/media/e.jpg.json',
        previousSha: 'abc',
        data: '{"credit":"E"}',
      },
    ]);

    // A file left behind is kept unless asked
    expect(
      getAssetMetadataChanges([
        { action: 'move', path: 'd.jpg', previousPath: 'c.jpg', data: 'x' },
      ]),
    ).toEqual([]);
  });

  test('leaves the metadata files the changes already touch to them', () => {
    assetMetadataFiles.current = [
      createFile('a.jpg', { credit: 'A' }),
      createFile('b.jpg', { credit: 'B' }),
    ];

    expect(
      getAssetMetadataChanges([
        { action: 'delete', path: 'a.jpg' },
        { action: 'update', path: '.sveltia/media/a.jpg.json', data: '{}' },
        { action: 'move', path: 'c.jpg', previousPath: 'b.jpg', data: 'x' },
        { action: 'create', path: '.sveltia/media/c.jpg.json', data: '{}' },
        // A change to a metadata file isn’t one to an asset
        { action: 'delete', path: '.sveltia/media/b.jpg.json' },
      ]),
    ).toEqual([]);
  });

  test('finds the metadata files where they are on the branch of a pull request', () => {
    assetMetadataFiles.current = [
      createFile('a.jpg', { credit: 'A' }),
      createFile('b.jpg', { credit: 'B' }),
    ];

    /** @type {WorkflowFile[]} */
    const branchFiles = [
      // Moved from `a.jpg` by an earlier save
      { path: '.sveltia/media/a.jpg.json', sha: 'abc', size: 0, deleted: true },
      { path: '.sveltia/media/c.jpg.json', sha: 'def', size: 0, text: '{}', deleted: false },
      // Added without its text
      { path: '.sveltia/media/d.jpg.json', sha: 'ghi', size: 0, deleted: false },
    ];

    expect(
      getAssetMetadataChanges(
        [
          { action: 'move', path: 'e.jpg', previousPath: 'c.jpg', data: 'x' },
          { action: 'delete', path: 'a.jpg' },
          { action: 'delete', path: 'b.jpg' },
          // A file whose text isn’t known stays behind
          { action: 'move', path: 'f.jpg', previousPath: 'd.jpg', data: 'x' },
        ],
        { branchFiles },
      ),
    ).toEqual([
      {
        action: 'move',
        path: '.sveltia/media/e.jpg.json',
        previousPath: '.sveltia/media/c.jpg.json',
        previousSha: 'def',
        data: '{}',
      },
      { action: 'delete', path: '.sveltia/media/b.jpg.json', previousSha: 'abc' },
    ]);
  });
});

describe('applyAssetMetadataChanges()', () => {
  afterEach(() => {
    assetMetadataFiles.current = [];
  });

  test('updates the metadata files with the committed changes', () => {
    const files = [
      createFile('a.jpg', { credit: 'A' }),
      createFile('b.jpg', { credit: 'B' }),
      createFile('c.jpg', { credit: 'C' }),
    ];

    assetMetadataFiles.current = files;

    applyAssetMetadataChanges(
      [
        { action: 'update', path: 'posts/a.md', data: 'x' },
        {
          action: 'move',
          path: '.sveltia/media/d.jpg.json',
          previousPath: '.sveltia/media/a.jpg.json',
          data: '{"credit":"A"}',
        },
        { action: 'delete', path: '.sveltia/media/b.jpg.json' },
        { action: 'update', path: '.sveltia/media/c.jpg.json', data: '{"credit":"Ç"}' },
        // Not a metadata file
        { action: 'create', path: '.sveltia/media/e.txt', data: 'x' },
      ],
      { '.sveltia/media/d.jpg.json': { sha: 'new' } },
    );

    expect(assetMetadataFiles.current).toEqual([
      {
        ...files[2],
        sha: '',
        size: 15,
        text: '{"credit":"Ç"}',
      },
      { ...createFile('d.jpg', { credit: 'A' }), sha: 'new', size: 14 },
    ]);
    expect(getAssetMetadata({ path: 'd.jpg' })).toEqual({ credit: 'A' });
    expect(getAssetMetadata({ path: 'a.jpg' })).toBe(undefined);
  });

  test('leaves the metadata files alone if the changes don’t touch them', () => {
    const files = [createFile('a.jpg', { credit: 'A' })];

    assetMetadataFiles.current = files;
    applyAssetMetadataChanges([{ action: 'delete', path: 'a.md' }], {});
    expect(assetMetadataFiles.current).toBe(files);
  });
});

describe('applyMergedAssetMetadata()', () => {
  afterEach(() => {
    assetMetadataFiles.current = [];
  });

  test('updates the metadata files with the changes of a merged pull request', () => {
    const files = [
      createFile('a.jpg', { credit: 'A' }),
      createFile('b.jpg', { credit: 'B' }),
      { ...createFile('c.jpg', { credit: 'C' }), sha: 'sha-c' },
      createFile('i.jpg', { credit: 'I' }),
    ];

    assetMetadataFiles.current = files;

    applyMergedAssetMetadata(
      [
        { path: 'posts/a.md', status: 'modified' },
        { path: '.sveltia/media/a.jpg.json', status: 'removed' },
        {
          path: '.sveltia/media/d.jpg.json',
          status: 'renamed',
          previousPath: '.sveltia/media/b.jpg.json',
        },
        // Moved, as an addition and a removal
        { path: '.sveltia/media/c.jpg.json', status: 'removed' },
        { path: '.sveltia/media/e.jpg.json', status: 'added' },
        // Text unknown
        { path: '.sveltia/media/f.jpg.json', status: 'added' },
        // Not listed among the files of the pull request
        { path: '.sveltia/media/g.jpg.json', status: 'added' },
        // Not a metadata file
        { path: '.sveltia/media/h.txt', status: 'added' },
        // Moved out of the metadata folder
        { path: 'i.json', status: 'renamed', previousPath: '.sveltia/media/i.jpg.json' },
      ],
      [
        {
          path: '.sveltia/media/d.jpg.json',
          sha: 'sha-d',
          size: 0,
          text: '{"credit":"B"}',
          deleted: false,
        },
        { path: '.sveltia/media/e.jpg.json', sha: 'sha-c', size: 0, deleted: false },
        { path: '.sveltia/media/f.jpg.json', sha: 'sha-f', size: 0, deleted: false },
        { path: '.sveltia/media/h.txt', sha: 'sha-h', size: 0, text: 'x', deleted: false },
      ],
    );

    expect(assetMetadataFiles.current.map(({ path, sha }) => [path, sha])).toEqual([
      ['.sveltia/media/d.jpg.json', 'sha-d'],
      ['.sveltia/media/e.jpg.json', 'sha-c'],
    ]);
    expect(getAssetMetadata({ path: 'e.jpg' })).toEqual({ credit: 'C' });
  });

  test('leaves the metadata files alone if the pull request doesn’t touch them', () => {
    const files = [createFile('a.jpg', { credit: 'A' })];

    assetMetadataFiles.current = files;
    applyMergedAssetMetadata([{ path: 'a.md', status: 'removed' }], []);
    expect(assetMetadataFiles.current).toBe(files);
  });
});
