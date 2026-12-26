import { describe, expect, test, vi } from 'vitest';

import { classifyPath, getActiveFilePaths } from '$lib/services/workflow/verify';

/**
 * Collection folders the mocked file list knows about, by path prefix.
 */
const ENTRY_FOLDERS = {
  'content/posts/': 'posts',
  'content/pages/': 'pages',
  'content/authors/': 'authors',
  'content/tags/': 'tags',
};

vi.mock('$lib/services/backends/process', () => ({
  /**
   * Classify files the way the real file list does, against a fixed set of folders.
   * @param {{ path: string, name: string }[]} files Files.
   * @returns {any} File list.
   */
  createFileList: (files) => {
    const [{ path, name }] = files;

    const collectionName = Object.entries(ENTRY_FOLDERS).find(([prefix]) =>
      path.startsWith(prefix),
    )?.[1];

    return {
      entryFiles:
        collectionName && !name.startsWith('.') ? [{ path, folder: { collectionName } }] : [],
      assetFiles: !collectionName && path.startsWith('static/') ? [{ path }] : [],
    };
  },
}));
vi.mock('$lib/services/workflow/publishable-assets', () => ({
  /**
   * Check whether the given file suits a File field.
   * @param {any} _field Field config.
   * @param {string} path File path.
   * @returns {boolean} Result.
   */
  isSuitableAsset: (_field, path) => path.endsWith('.png'),
}));

describe('workflow/verify', () => {
  describe('classifyPath', () => {
    test('tells entry files, assets and asset metadata files apart', () => {
      expect(classifyPath('content/posts/hello.md')).toEqual({
        type: 'entry',
        collectionName: 'posts',
      });
      expect(classifyPath('static/photo.png')).toEqual({ type: 'asset' });
      expect(classifyPath('.sveltia/media/static/photo.png.json')).toEqual({
        type: 'assetMetadata',
      });
      expect(classifyPath('scripts/build.js')).toBeUndefined();
    });
  });

  describe('getActiveFilePaths', () => {
    test('lists the assets added or changed that aren’t ordinary files', () => {
      const files = [
        'static/logo.svg',
        'static/photo.png',
        'content/posts/hello.md',
        'scripts/build.js',
      ].map((path) => ({ path }));

      expect(
        getActiveFilePaths(
          /** @type {any[]} */ ([...files, { path: 'static/old.html', deleted: true }]),
        ),
      ).toEqual(['static/logo.svg']);
    });
  });
});
