import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getAssetFoldersByPath } from '$lib/services/assets/folders';
import { isIndexFile } from '$lib/services/contents/file/process';
import { getEntryFoldersByPath } from '$lib/services/contents/folders';
import { createMockAssetFolder } from '$lib/test/factories';

import { createFileList, describeFileList } from './process.js';

/**
 * @import {
 * AssetFolderInfo,
 * BaseFileListItemProps,
 * EntryFolderInfo,
 * } from '$lib/types/private.js'
 */

// Mock the external dependencies
vi.mock('$lib/services/assets/folders', () => ({
  getAssetFoldersByPath: vi.fn(),
}));

vi.mock('$lib/services/backends/git/shared/config', () => ({
  GIT_CONFIG_FILE_REGEX: /^\.git(attributes|keep)$/,
}));

vi.mock('$lib/services/contents/folders', () => ({
  getEntryFoldersByPath: vi.fn(),
}));

vi.mock('$lib/services/contents/file/process', () => ({
  isIndexFile: vi.fn(),
}));

describe('Backend Process', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('createFileList', () => {
    test('should return empty lists for empty input', () => {
      const result = createFileList([]);

      expect(result).toEqual({
        entryFiles: [],
        assetFiles: [],
        configFiles: [],
        assetMetadataFiles: [],
        entryTemplateFiles: [],
        allFiles: [],
        count: 0,
      });
    });

    test('should filter out hidden files that are not Git config files', () => {
      const files = [
        { path: '.hidden-file', name: '.hidden-file', size: 100, sha: 'hash1' },
        { path: '.secret', name: '.secret', size: 50, sha: 'hash2' },
      ];

      vi.mocked(getEntryFoldersByPath).mockReturnValue([]);
      vi.mocked(getAssetFoldersByPath).mockReturnValue([]);

      const result = createFileList(files);

      expect(result.allFiles).toHaveLength(0);
      expect(result.count).toBe(0);
    });

    test('should list the asset metadata files, and nothing else in their folder', () => {
      const files = [
        {
          path: '.sveltia/media/static/images/a.jpg.json',
          name: 'a.jpg.json',
          size: 20,
          sha: 'hash1',
        },
        { path: '.sveltia/media/static/images/b.jpg', name: 'b.jpg', size: 10, sha: 'hash2' },
        { path: '.sveltia/media/.json', name: '.json', size: 2, sha: 'hash3' },
        { path: '.sveltia/config.json', name: 'config.json', size: 2, sha: 'hash4' },
      ];

      // Even if an entry or asset folder would take them
      vi.mocked(getEntryFoldersByPath).mockImplementation((path) =>
        path.endsWith('.json') ? [/** @type {EntryFolderInfo} */ ({})] : [],
      );
      vi.mocked(getAssetFoldersByPath).mockReturnValue([
        createMockAssetFolder({ collectionName: undefined, internalPath: '', publicPath: '/' }),
      ]);

      const result = createFileList(files);

      expect(result.assetMetadataFiles).toEqual([{ ...files[0], type: 'assetMetadata' }]);
      expect(result.assetFiles).toEqual([]);
      // A file outside the asset metadata folder is listed as usual
      expect(result.entryFiles).toEqual([
        expect.objectContaining({ path: '.sveltia/config.json', type: 'entry' }),
      ]);
      expect(result.allFiles).toHaveLength(2);
      expect(vi.mocked(getEntryFoldersByPath)).toHaveBeenCalledTimes(1);
    });

    test('should list the entry template files, and nothing else in their folder', () => {
      const files = [
        { path: '.sveltia/templates/posts/rfc.json', name: 'rfc.json', size: 20, sha: 'hash1' },
        { path: '.sveltia/templates/posts/image.png', name: 'image.png', size: 10, sha: 'hash2' },
        { path: '.sveltia/templates/posts/.gitkeep', name: '.gitkeep', size: 0, sha: 'hash3' },
        { path: '.sveltia/templates/README.md', name: 'README.md', size: 2, sha: 'hash4' },
      ];

      // Even if an entry or asset folder at the repository root would take them
      vi.mocked(getEntryFoldersByPath).mockReturnValue([/** @type {EntryFolderInfo} */ ({})]);
      vi.mocked(getAssetFoldersByPath).mockReturnValue([
        createMockAssetFolder({ collectionName: undefined, internalPath: '', publicPath: '/' }),
      ]);

      const result = createFileList(files);

      expect(result.entryTemplateFiles).toEqual([{ ...files[0], type: 'entryTemplate' }]);
      expect(result.allFiles).toEqual(result.entryTemplateFiles);
      expect(result.count).toBe(1);
      expect(vi.mocked(getEntryFoldersByPath)).not.toHaveBeenCalled();
    });

    test('should include Git config files', () => {
      const files = [
        { path: '.gitattributes', name: '.gitattributes', size: 100, sha: 'hash1' },
        { path: '.gitkeep', name: '.gitkeep', size: 0, sha: 'hash2' },
        { path: '.gitignore', name: '.gitignore', size: 50, sha: 'hash3' }, // Should be filtered out
      ];

      vi.mocked(getEntryFoldersByPath).mockReturnValue([]);
      vi.mocked(getAssetFoldersByPath).mockReturnValue([]);

      const result = createFileList(files);

      expect(result.configFiles).toHaveLength(2);
      expect(result.configFiles[0]).toMatchObject({
        path: '.gitattributes',
        name: '.gitattributes',
        type: 'config',
      });
      expect(result.configFiles[1]).toMatchObject({
        path: '.gitkeep',
        name: '.gitkeep',
        type: 'config',
      });
      expect(result.allFiles).toHaveLength(2);
      expect(result.count).toBe(2);
    });

    test('should categorize entry files correctly', () => {
      /** @type {BaseFileListItemProps[]} */
      const files = [
        { path: 'posts/hello.md', name: 'hello.md', size: 500, sha: 'hash1' },
        { path: 'pages/about.md', name: 'about.md', size: 300, sha: 'hash2' },
      ];

      /** @type {EntryFolderInfo} */
      const mockEntryFolder = {
        collectionName: 'posts',
        folderPath: 'posts',
      };

      vi.mocked(getEntryFoldersByPath).mockImplementation((path) => {
        if (path.startsWith('posts/')) return [mockEntryFolder];

        return [];
      });
      vi.mocked(getAssetFoldersByPath).mockReturnValue([]);

      const result = createFileList(files);

      expect(result.entryFiles).toHaveLength(1);
      expect(result.entryFiles[0]).toMatchObject({
        path: 'posts/hello.md',
        name: 'hello.md',
        type: 'entry',
        folder: mockEntryFolder,
      });
      expect(result.assetFiles).toHaveLength(0);
      expect(result.allFiles).toHaveLength(1);
    });

    test('should categorize asset files correctly', () => {
      /** @type {BaseFileListItemProps[]} */
      const files = [
        { path: 'images/photo.jpg', name: 'photo.jpg', size: 2000, sha: 'hash1' },
        { path: 'assets/logo.png', name: 'logo.png', size: 1500, sha: 'hash2' },
      ];

      /** @type {AssetFolderInfo} */
      const mockAssetFolder = createMockAssetFolder({
        internalPath: 'images',
        publicPath: '/images',
      });

      vi.mocked(getEntryFoldersByPath).mockReturnValue([]);
      vi.mocked(getAssetFoldersByPath).mockImplementation((path) => {
        if (path.startsWith('images/')) return [mockAssetFolder];

        return [];
      });
      vi.mocked(isIndexFile).mockReturnValue(false);

      const result = createFileList(files);

      expect(result.assetFiles).toHaveLength(1);
      expect(result.assetFiles[0]).toMatchObject({
        path: 'images/photo.jpg',
        name: 'photo.jpg',
        type: 'asset',
        folder: mockAssetFolder,
      });
      expect(result.entryFiles).toHaveLength(0);
      expect(result.allFiles).toHaveLength(1);
    });

    test('should exclude files already listed as entries from assets', () => {
      /** @type {BaseFileListItemProps[]} */
      const files = [{ path: 'content/post.md', name: 'post.md', size: 500, sha: 'hash1' }];

      /** @type {EntryFolderInfo} */
      const mockEntryFolder = {
        collectionName: 'content',
        folderPath: 'content',
      };

      /** @type {AssetFolderInfo} */
      const mockAssetFolder = createMockAssetFolder({
        internalPath: 'content',
        publicPath: '/content',
      });

      vi.mocked(getEntryFoldersByPath).mockReturnValue([mockEntryFolder]);
      vi.mocked(getAssetFoldersByPath).mockReturnValue([mockAssetFolder]);
      vi.mocked(isIndexFile).mockReturnValue(false);

      const result = createFileList(files);

      expect(result.entryFiles).toHaveLength(1);
      expect(result.assetFiles).toHaveLength(0); // Should be excluded
      expect(result.allFiles).toHaveLength(1);
    });

    test('should exclude Hugo index files from assets', () => {
      /** @type {BaseFileListItemProps[]} */
      const files = [{ path: 'content/_index.md', name: '_index.md', size: 200, sha: 'hash1' }];

      /** @type {AssetFolderInfo} */
      const mockAssetFolder = createMockAssetFolder({
        internalPath: 'content',
        publicPath: '/content',
      });

      vi.mocked(getEntryFoldersByPath).mockReturnValue([]);
      vi.mocked(getAssetFoldersByPath).mockReturnValue([mockAssetFolder]);
      vi.mocked(isIndexFile).mockReturnValue(true); // Mock as Hugo index file

      const result = createFileList(files);

      expect(result.assetFiles).toHaveLength(0); // Should be excluded
      expect(result.entryFiles).toHaveLength(0);
      expect(result.allFiles).toHaveLength(0);
    });

    test('should handle mixed file types correctly', () => {
      /** @type {BaseFileListItemProps[]} */
      const files = [
        { path: 'posts/hello.md', name: 'hello.md', size: 500, sha: 'hash1' },
        { path: 'images/photo.jpg', name: 'photo.jpg', size: 2000, sha: 'hash2' },
        { path: '.gitattributes', name: '.gitattributes', size: 100, sha: 'hash3' },
        { path: '.hidden', name: '.hidden', size: 50, sha: 'hash4' },
      ];

      /** @type {EntryFolderInfo} */
      const mockEntryFolder = {
        collectionName: 'posts',
        folderPath: 'posts',
      };

      /** @type {AssetFolderInfo} */
      const mockAssetFolder = createMockAssetFolder({
        internalPath: 'images',
        publicPath: '/images',
      });

      vi.mocked(getEntryFoldersByPath).mockImplementation((path) => {
        if (path.startsWith('posts/')) return [mockEntryFolder];

        return [];
      });
      vi.mocked(getAssetFoldersByPath).mockImplementation((path) => {
        if (path.startsWith('images/')) return [mockAssetFolder];

        return [];
      });
      vi.mocked(isIndexFile).mockReturnValue(false);

      const result = createFileList(files);

      expect(result.entryFiles).toHaveLength(1);
      expect(result.assetFiles).toHaveLength(1);
      expect(result.configFiles).toHaveLength(1);
      expect(result.allFiles).toHaveLength(3);
      expect(result.count).toBe(3);

      // Verify the order: entries, assets, config files
      expect(result.allFiles[0].type).toBe('entry');
      expect(result.allFiles[1].type).toBe('asset');
      expect(result.allFiles[2].type).toBe('config');
    });

    test('should preserve all file properties', () => {
      /** @type {BaseFileListItemProps[]} */
      const files = [
        {
          path: 'posts/hello.md',
          name: 'hello.md',
          size: 500,
          sha: 'abc123',
        },
      ];

      /** @type {EntryFolderInfo} */
      const mockEntryFolder = {
        collectionName: 'posts',
        folderPath: 'posts',
      };

      vi.mocked(getEntryFoldersByPath).mockReturnValue([mockEntryFolder]);
      vi.mocked(getAssetFoldersByPath).mockReturnValue([]);

      const result = createFileList(files);

      expect(result.entryFiles[0]).toMatchObject({
        path: 'posts/hello.md',
        name: 'hello.md',
        size: 500,
        sha: 'abc123',
        type: 'entry',
        folder: mockEntryFolder,
      });
    });

    test('should not list a file as an asset when it is already an entry', () => {
      // An entry-relative media folder makes the same path match both folder types
      const files = [
        { path: 'posts/hello.md', name: 'hello.md', size: 500, sha: 'abc123' },
        { path: 'posts/hello.jpg', name: 'hello.jpg', size: 200, sha: 'def456' },
      ];

      /** @type {any} */
      const mockEntryFolder = { collectionName: 'posts', folderPath: 'posts' };
      /** @type {any} */
      const mockAssetFolder = { collectionName: 'posts', internalPath: 'posts' };

      vi.mocked(getEntryFoldersByPath).mockImplementation((path) =>
        path.endsWith('.md') ? [mockEntryFolder] : [],
      );
      vi.mocked(getAssetFoldersByPath).mockReturnValue([mockAssetFolder]);

      const result = createFileList(files);

      expect(result.entryFiles.map(({ path }) => path)).toEqual(['posts/hello.md']);
      expect(result.assetFiles.map(({ path }) => path)).toEqual(['posts/hello.jpg']);
    });

    test('should exclude a duplicated path that was already listed as an entry', () => {
      // The same path appearing twice must not be added as an asset on the second pass
      const files = [
        { path: 'posts/hello.md', name: 'hello.md', size: 500, sha: 'abc123' },
        { path: 'posts/hello.md', name: 'hello.md', size: 500, sha: 'abc123' },
      ];

      /** @type {any} */
      const mockEntryFolder = { collectionName: 'posts', folderPath: 'posts' };
      /** @type {any} */
      const mockAssetFolder = { collectionName: 'posts', internalPath: 'posts' };

      vi.mocked(getEntryFoldersByPath).mockReturnValue([mockEntryFolder]);
      vi.mocked(getAssetFoldersByPath).mockReturnValue([mockAssetFolder]);

      const result = createFileList(files);

      expect(result.assetFiles).toEqual([]);
    });
  });

  describe('describeFileList', () => {
    test('should count the files of each type', () => {
      /** @type {any} */
      const fileList = {
        entryFiles: [{}, {}, {}],
        assetFiles: [{}, {}],
        configFiles: [{}],
        assetMetadataFiles: [{}, {}, {}, {}],
        entryTemplateFiles: [{}, {}, {}, {}, {}],
      };

      expect(describeFileList(fileList)).toBe(
        '3 entry files, 2 asset files, 1 config files, 4 asset metadata files, ' +
          '5 entry template files',
      );
    });
  });
});
