import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { assetMetadataFiles } from '$lib/services/assets/metadata';
import { createMockAssetFolder } from '$lib/test/factories';

import { createFileList, saveAssets, updateStores } from './create.js';

// Mock dependencies
vi.mock('$lib/services/assets/state', () => ({
  allAssets: { current: undefined },
  focusedAsset: { set: vi.fn() },
  overlaidAsset: { set: vi.fn() },
}));

vi.mock('$lib/services/assets/data', async (importOriginal) => ({
  .../** @type {Record<string, any>} */ (await importOriginal()),
  assetUpdatesToast: { set: vi.fn() },
}));

vi.mock('$lib/services/assets/kinds', () => ({
  getAssetKind: vi.fn(),
}));

vi.mock('$lib/services/assets/data/image-properties', async (importOriginal) => ({
  .../** @type {Record<string, any>} */ (await importOriginal()),
  collectImagePropertyChanges: vi.fn(async () => ({ changes: [], savingEntries: [] })),
}));

vi.mock('$lib/services/backends/save', () => ({
  saveChanges: vi.fn(),
}));

vi.mock('$lib/services/config', () => ({
  cmsConfig: { current: undefined },
}));

vi.mock('$lib/services/integrations/media-libraries/default', () => ({
  /**
   * Get default media library options for testing.
   * @returns {object} Default options with disabled filename slugification.
   */
  getDefaultMediaLibraryOptions: () => ({
    config: { multiple: false, slugify_filename: false },
  }),
}));

vi.mock('$lib/services/utils/file', async (importOriginal) => ({
  ...(await importOriginal()),
  createPath: vi.fn((/** @type {string[]} */ segments) => segments.filter(Boolean).join('/')),
}));

vi.mock('$lib/services/assets/file-name', () => ({
  formatFileName: vi.fn((fileName) => fileName),
}));

vi.mock('$lib/services/contents/collection/data', () => ({
  UPDATE_TOAST_DEFAULT_STATE: {
    saved: false,
    published: false,
    deleted: false,
    count: 0,
  },
}));

vi.mock('$lib/services/backends/git/shared/integration', async () => {
  const { isDeployingCommit } = await import('$lib/services/backends/git/shared/commits');
  const configured = { current: false };

  return {
    skipCIConfigured: configured,
    // Mirror the real helper so the tests can drive it through the configuration
    isPublishingCommit: vi.fn(
      (/** @type {any} */ options) => configured.current && isDeployingCommit(options),
    ),
  };
});

// Mock dependencies
vi.mock('$lib/services/assets', () => {
  const getAssetsByDirName = vi.fn().mockReturnValue([]);

  return {
    allAssets: {
      current: [],
    },
    focusedAsset: { current: undefined },
    overlaidAsset: { current: undefined },
    getAssetByInternalPath: vi.fn(),
    getAssetsByDirName,
    // Like the real one, the names of the assets, along with those of any other files and folders
    getTakenNamesInDir: vi.fn((/** @type {string} */ dirPath) =>
      (getAssetsByDirName(dirPath) ?? []).map((/** @type {any} */ a) => a.name.normalize()),
    ),
  };
});

vi.mock('$lib/services/assets/data', async (importOriginal) => ({
  .../** @type {Record<string, any>} */ (await importOriginal()),
  assetUpdatesToast: { current: undefined },
}));

vi.mock('$lib/services/assets/kinds', () => ({
  getAssetKind: vi.fn().mockReturnValue('image'),
}));

vi.mock('$lib/services/workflow/asset-review', () => ({
  isAssetReviewRequired: vi.fn(() => false),
}));

vi.mock('$lib/services/workflow/operations', () => ({
  saveAssetRequest: vi.fn(),
}));

vi.mock('$lib/services/backends/save', () => ({
  saveChanges: vi.fn(),
}));

vi.mock('$lib/services/config', () => ({
  cmsConfig: {
    current: { backend: { skip_ci: true } },
  },
}));

vi.mock('$lib/services/utils/file', async (importOriginal) => ({
  ...(await importOriginal()),
  createPath: vi.fn((/** @type {string[]} */ segments) => segments.filter(Boolean).join('/')),
}));

vi.mock('$lib/services/assets/file-name', () => ({
  formatFileName: vi.fn((fileName) => fileName),
}));

vi.mock('$lib/services/assets/subfolders', () => ({
  getUploadDirPath: vi.fn(({ folder, subfolderPath }) =>
    folder?.internalPath !== undefined
      ? [folder.internalPath, subfolderPath].filter(Boolean).join('/')
      : undefined,
  ),
}));

vi.mock('$lib/services/contents/collection/data', () => ({
  UPDATE_TOAST_DEFAULT_STATE: {
    saved: false,
    published: false,
    deleted: false,
    count: 0,
  },
}));

describe('assets/data/create', () => {
  beforeEach(async () => {
    vi.clearAllMocks();

    const { getAssetsByDirName } = await import('$lib/services/assets');

    vi.mocked(getAssetsByDirName).mockReturnValue([]);
  });

  describe('createFileList', () => {
    it('should create file list for new uploads', () => {
      const mockFile = new File(['content'], 'test.jpg', { type: 'image/jpeg' });

      const uploadingAssets = {
        files: [mockFile],
        folder: createMockAssetFolder({
          collectionName: 'assets',
          internalPath: '/images',
          publicPath: '/images',
        }),
        originalAssets: undefined,
      };

      const result = createFileList(uploadingAssets);

      expect(result).toEqual([
        {
          action: 'create',
          name: 'test.jpg',
          path: '/images/test.jpg',
          file: mockFile,
        },
      ]);
    });

    it('should save the files to the subfolder being browsed', async () => {
      const { getAssetsByDirName } = await import('$lib/services/assets');
      const mockFile = new File(['content'], 'test.jpg', { type: 'image/jpeg' });

      const result = createFileList({
        files: [mockFile],
        folder: createMockAssetFolder({ internalPath: 'images', publicPath: '/images' }),
        subfolderPath: '2024/summer',
      });

      expect(getAssetsByDirName).toHaveBeenCalledWith('images/2024/summer');
      expect(result[0].path).toBe('images/2024/summer/test.jpg');
    });

    it('should save the files to a root media folder without a leading slash', async () => {
      const { getAssetsByDirName } = await import('$lib/services/assets');
      const mockFile = new File(['content'], 'test.jpg', { type: 'image/jpeg' });

      const result = createFileList({
        files: [mockFile],
        folder: createMockAssetFolder({ internalPath: '', publicPath: '/' }),
      });

      expect(getAssetsByDirName).toHaveBeenCalledWith('');
      expect(result[0].path).toBe('test.jpg');
    });

    it('should not take the name of another file or a folder in the folder', async () => {
      const { getTakenNamesInDir } = await import('$lib/services/assets');
      const { formatFileName } = await import('$lib/services/assets/file-name');
      const mockFile = new File(['content'], 'index.md', { type: 'text/markdown' });

      vi.mocked(getTakenNamesInDir).mockReturnValueOnce(['index.md', 'images']);

      createFileList({
        files: [mockFile],
        folder: createMockAssetFolder({ internalPath: 'content/posts/hello', publicPath: '' }),
      });

      expect(getTakenNamesInDir).toHaveBeenCalledWith('content/posts/hello');
      expect(formatFileName).toHaveBeenCalledWith('index.md', {
        slugificationEnabled: false,
        assetNamesInSameFolder: ['index.md', 'images'],
        foldedNamesInSameFolder: new Set(['index.md', 'images']),
      });
    });

    it('should call getAssetsByDirName when folder has internalPath', async () => {
      const { getAssetsByDirName } = await import('$lib/services/assets');
      const mockFile = new File(['content'], 'test.jpg', { type: 'image/jpeg' });

      const uploadingAssets = {
        files: [mockFile],
        folder: createMockAssetFolder({
          collectionName: 'assets',
          internalPath: '/images',
          publicPath: '/images',
        }),
        originalAssets: undefined,
      };

      // Mock getAssetsByDirName to return some existing assets with full Asset structure
      vi.mocked(getAssetsByDirName).mockReturnValue([
        {
          name: 'existing.jpg',
          path: '/images/existing.jpg',
          sha: 'abc123',
          size: 1024,
          kind: 'image',
          folder: createMockAssetFolder({
            collectionName: 'assets',
            internalPath: '/images',
            publicPath: '/images',
          }),
        },
        {
          name: 'another.jpg',
          path: '/images/another.jpg',
          sha: 'def456',
          size: 2048,
          kind: 'image',
          folder: createMockAssetFolder({
            collectionName: 'assets',
            internalPath: '/images',
            publicPath: '/images',
          }),
        },
      ]);

      const result = createFileList(uploadingAssets);

      expect(getAssetsByDirName).toHaveBeenCalledWith('/images');
      expect(result).toHaveLength(1);
      expect(result[0].name).toBe('test.jpg');
    });

    it('should create file list for asset updates when file name matches', () => {
      const mockFile = new File(['content'], 'original.jpg', { type: 'image/jpeg' });

      const uploadingAssets = {
        files: [mockFile],
        folder: createMockAssetFolder({
          collectionName: 'assets',
          internalPath: '/images',
          publicPath: '/images',
        }),
        originalAssets: [
          {
            name: 'original.jpg',
            path: '/images/original.jpg',
            sha: 'abc123',
            size: 1024,
            kind: /** @type {import('$lib/types/private').AssetKind} */ ('image'),
            folder: createMockAssetFolder({
              collectionName: 'assets',
              internalPath: '/images',
              publicPath: '/images',
            }),
          },
        ],
      };

      const result = createFileList(uploadingAssets);

      expect(result).toEqual([
        {
          action: 'update',
          name: 'original.jpg',
          path: '/images/original.jpg',
          previousSha: 'abc123',
          file: mockFile,
        },
      ]);
    });

    it('should give a replacement file the original asset’s name', () => {
      const mockFile = new File(['content'], 'new-photo.jpg', { type: 'image/jpeg' });

      const uploadingAssets = {
        files: [mockFile],
        folder: createMockAssetFolder({
          collectionName: 'assets',
          internalPath: '/images',
          publicPath: '/images',
        }),
        originalAssets: [
          {
            name: 'original.jpg',
            path: '/images/original.jpg',
            sha: 'abc123',
            size: 1024,
            kind: /** @type {import('$lib/types/private').AssetKind} */ ('image'),
            folder: createMockAssetFolder({
              collectionName: 'assets',
              internalPath: '/images',
              publicPath: '/images',
            }),
          },
        ],
      };

      const result = createFileList(uploadingAssets);

      expect(result).toEqual([
        {
          action: 'update',
          name: 'original.jpg',
          path: '/images/original.jpg',
          previousSha: 'abc123',
          file: mockFile,
        },
      ]);
    });

    it('should overwrite a same-named asset when replaceDuplicates is enabled', async () => {
      const { getAssetsByDirName } = await import('$lib/services/assets');

      vi.mocked(getAssetsByDirName).mockReturnValue([
        {
          name: 'existing.jpg',
          path: '/images/existing.jpg',
          sha: 'abc123',
          size: 1024,
          kind: 'image',
          folder: createMockAssetFolder({
            collectionName: 'assets',
            internalPath: '/images',
            publicPath: '/images',
          }),
        },
      ]);

      const mockFile = new File(['content'], 'existing.jpg', { type: 'image/jpeg' });

      const uploadingAssets = {
        files: [mockFile],
        folder: createMockAssetFolder({
          collectionName: 'assets',
          internalPath: '/images',
          publicPath: '/images',
        }),
        replaceDuplicates: true,
      };

      const result = createFileList(uploadingAssets);

      expect(result).toEqual([
        {
          action: 'update',
          name: 'existing.jpg',
          path: '/images/existing.jpg',
          previousSha: 'abc123',
          file: mockFile,
        },
      ]);
    });

    it('should overwrite the first of the assets whose names only differ in case', async () => {
      const { getAssetsByDirName } = await import('$lib/services/assets');

      /** @type {any} */
      const folder = createMockAssetFolder({
        collectionName: 'assets',
        internalPath: '/images',
        publicPath: '/images',
      });

      // A case-sensitive repository can hold both
      vi.mocked(getAssetsByDirName).mockReturnValue(
        ['Ocean.png', 'ocean.png'].map((name) => ({
          name,
          path: `/images/${name}`,
          sha: name,
          size: 1,
          kind: 'image',
          folder,
        })),
      );

      const result = createFileList({
        files: [new File(['new'], 'OCEAN.png', { type: 'image/png' })],
        folder,
        replaceDuplicates: true,
      });

      expect(result[0]).toMatchObject({
        action: 'update',
        name: 'Ocean.png',
        path: '/images/Ocean.png',
      });
    });

    it('should only overwrite a same-named asset with the first of the same-named files', async () => {
      const { getAssetsByDirName } = await import('$lib/services/assets');
      const { formatFileName } = await import('$lib/services/assets/file-name');

      /** @type {any} */
      const folder = createMockAssetFolder({
        collectionName: 'assets',
        internalPath: '/images',
        publicPath: '/images',
      });

      vi.mocked(getAssetsByDirName).mockReturnValue([
        {
          name: 'ocean.png',
          path: '/images/ocean.png',
          sha: 'abc',
          size: 1,
          kind: 'image',
          folder,
        },
      ]);
      // Same as the actual implementation: add a suffix to a name that’s taken
      vi.mocked(formatFileName).mockImplementation((name, { assetNamesInSameFolder = [] } = {}) =>
        assetNamesInSameFolder.some((n) => n.toLowerCase() === name.toLowerCase())
          ? name.replace('.', '-1.')
          : name,
      );

      // Two different files with the same name, e.g. from two subfolders of a dropped folder
      const firstFile = new File(['first'], 'ocean.png', { type: 'image/png' });
      const secondFile = new File(['second'], 'Ocean.png', { type: 'image/png' });

      const result = createFileList({
        files: [firstFile, secondFile],
        folder,
        replaceDuplicates: true,
      });

      expect(result).toEqual([
        {
          action: 'update',
          name: 'ocean.png',
          path: '/images/ocean.png',
          previousSha: 'abc',
          file: firstFile,
        },
        { action: 'create', name: 'Ocean-1.png', path: '/images/Ocean-1.png', file: secondFile },
      ]);

      vi.mocked(formatFileName).mockImplementation((fileName) => fileName);
    });

    it('should keep a same-named asset when replaceDuplicates is disabled', async () => {
      const { getAssetsByDirName } = await import('$lib/services/assets');
      const { formatFileName } = await import('$lib/services/assets/file-name');

      vi.mocked(getAssetsByDirName).mockReturnValue([
        {
          name: 'existing.jpg',
          path: '/images/existing.jpg',
          sha: 'abc123',
          size: 1024,
          kind: 'image',
          folder: createMockAssetFolder({
            collectionName: 'assets',
            internalPath: '/images',
            publicPath: '/images',
          }),
        },
      ]);

      const mockFile = new File(['content'], 'existing.jpg', { type: 'image/jpeg' });

      const uploadingAssets = {
        files: [mockFile],
        folder: createMockAssetFolder({
          collectionName: 'assets',
          internalPath: '/images',
          publicPath: '/images',
        }),
      };

      const result = createFileList(uploadingAssets);

      // The unique name is `formatFileName`’s job, which is stubbed here to return the name as is
      expect(formatFileName).toHaveBeenCalledWith('existing.jpg', {
        slugificationEnabled: false,
        assetNamesInSameFolder: ['existing.jpg'],
        foldedNamesInSameFolder: new Set(['existing.jpg']),
      });
      expect(result[0].action).toBe('create');
    });

    it('should match original assets case-insensitively', () => {
      const mockFile = new File(['content'], 'Photo.JPG', { type: 'image/jpeg' });

      const uploadingAssets = {
        files: [mockFile],
        folder: createMockAssetFolder({
          collectionName: 'assets',
          internalPath: '/images',
          publicPath: '/images',
        }),
        originalAssets: [
          {
            name: 'photo.jpg',
            path: '/images/photo.jpg',
            sha: 'abc123',
            size: 1024,
            kind: /** @type {import('$lib/types/private').AssetKind} */ ('image'),
            folder: createMockAssetFolder({
              collectionName: 'assets',
              internalPath: '/images',
              publicPath: '/images',
            }),
          },
        ],
      };

      const result = createFileList(uploadingAssets);

      expect(result).toEqual([
        {
          action: 'update',
          name: 'photo.jpg',
          path: '/images/photo.jpg',
          previousSha: 'abc123',
          file: mockFile,
        },
      ]);
    });

    it('should handle multiple files with mixed matching against originalAssets', async () => {
      const { getAssetsByDirName } = await import('$lib/services/assets');

      vi.mocked(getAssetsByDirName).mockReturnValue([
        {
          name: 'existing.jpg',
          path: '/images/existing.jpg',
          sha: 'abc123',
          size: 1024,
          kind: 'image',
          folder: createMockAssetFolder({
            collectionName: 'assets',
            internalPath: '/images',
            publicPath: '/images',
          }),
        },
      ]);

      const file1 = new File(['content1'], 'existing.jpg', { type: 'image/jpeg' });
      const file2 = new File(['content2'], 'new.jpg', { type: 'image/jpeg' });

      const uploadingAssets = {
        files: [file1, file2],
        folder: createMockAssetFolder({
          collectionName: 'assets',
          internalPath: '/images',
          publicPath: '/images',
        }),
        originalAssets: [
          {
            name: 'existing.jpg',
            path: '/images/existing.jpg',
            sha: 'abc123',
            size: 1024,
            kind: /** @type {import('$lib/types/private').AssetKind} */ ('image'),
            folder: createMockAssetFolder({
              collectionName: 'assets',
              internalPath: '/images',
              publicPath: '/images',
            }),
          },
        ],
      };

      const result = createFileList(uploadingAssets);

      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({
        action: 'update',
        name: 'existing.jpg',
        path: '/images/existing.jpg',
        previousSha: 'abc123',
        file: file1,
      });
      expect(result[1]).toEqual({
        action: 'create',
        name: 'new.jpg',
        path: '/images/new.jpg',
        file: file2,
      });
    });

    it('should handle multiple files', () => {
      const mockFile1 = new File(['content1'], 'test1.jpg', { type: 'image/jpeg' });
      const mockFile2 = new File(['content2'], 'test2.jpg', { type: 'image/jpeg' });

      const uploadingAssets = {
        files: [mockFile1, mockFile2],
        folder: createMockAssetFolder({
          collectionName: 'assets',
          internalPath: '/images',
          publicPath: '/images',
        }),
        originalAssets: undefined,
      };

      const result = createFileList(uploadingAssets);

      expect(result).toHaveLength(2);
      expect(result[0].name).toBe('test1.jpg');
      expect(result[1].name).toBe('test2.jpg');
    });

    it('should not add duplicate file name to assetNamesInSameFolder', async () => {
      const { getAssetsByDirName } = await import('$lib/services/assets');

      // Pre-populate the folder with the file name we're about to upload
      vi.mocked(getAssetsByDirName).mockReturnValue([
        {
          name: 'test.jpg',
          path: '/images/test.jpg',
          sha: 'abc123',
          size: 1024,
          kind: 'image',
          folder: createMockAssetFolder({
            collectionName: 'assets',
            internalPath: '/images',
            publicPath: '/images',
          }),
        },
      ]);

      const mockFile = new File(['content'], 'test.jpg', { type: 'image/jpeg' });

      const uploadingAssets = {
        files: [mockFile],
        folder: createMockAssetFolder({
          collectionName: 'assets',
          internalPath: '/images',
          publicPath: '/images',
        }),
        originalAssets: undefined,
      };

      const result = createFileList(uploadingAssets);

      // The file name already exists in the folder, so the array should not grow
      expect(result).toHaveLength(1);
      expect(result[0].name).toBe('test.jpg');
    });
  });

  describe('createFileList - edge cases', () => {
    it('should handle folder with undefined internalPath', () => {
      const mockFile = new File(['content'], 'test.jpg', { type: 'image/jpeg' });

      const uploadingAssets = {
        files: [mockFile],
        folder: createMockAssetFolder({
          collectionName: 'assets',
          internalPath: undefined,
          publicPath: '/images',
        }),
        originalAssets: undefined,
      };

      const result = createFileList(uploadingAssets);

      expect(result).toHaveLength(1);
      // When internalPath is undefined, there’s no directory to save the file to
      expect(result[0].action).toBe('create');
      expect(result[0].name).toBe('test.jpg');
      expect(result[0].file).toBe(mockFile);
    });

    it('should handle no folder', () => {
      const mockFile = new File(['content'], 'test.jpg', { type: 'image/jpeg' });

      const uploadingAssets = {
        files: [mockFile],
        folder: undefined,
        originalAssets: undefined,
      };

      const result = createFileList(uploadingAssets);

      expect(result).toHaveLength(1);
      expect(result[0].action).toBe('create');
      expect(result[0].name).toBe('test.jpg');
      expect(result[0].file).toBe(mockFile);
    });
  });

  describe('updateStores', () => {
    it('should update toast with save count', async () => {
      const { assetUpdatesToast } = await import('$lib/services/assets/data');
      const { skipCIConfigured } = await import('$lib/services/backends/git/shared/integration');

      /** @type {any} */ (skipCIConfigured).current = false;

      updateStores({ count: 3, options: { commitType: 'uploadMedia' } });

      expect(assetUpdatesToast.current).toEqual({
        saved: true,
        submitted: false,
        published: false,
        deleted: false,
        count: 3,
      });
    });

    it('should set published to true when skipCIConfigured is true and skipCI is disabled', async () => {
      const { assetUpdatesToast } = await import('$lib/services/assets/data');
      const { skipCIConfigured } = await import('$lib/services/backends/git/shared/integration');
      const { cmsConfig } = await import('$lib/services/config');

      /** @type {any} */ (skipCIConfigured).current = true;
      /** @type {any} */ (cmsConfig).current = { backend: { skip_ci: false } };

      updateStores({ count: 1, options: { commitType: 'uploadMedia' } });

      expect(assetUpdatesToast.current).toEqual(
        expect.objectContaining({ saved: true, published: true, count: 1 }),
      );
    });

    it('should set published to false when skipCI is enabled', async () => {
      const { assetUpdatesToast } = await import('$lib/services/assets/data');
      const { skipCIConfigured } = await import('$lib/services/backends/git/shared/integration');
      const { cmsConfig } = await import('$lib/services/config');

      /** @type {any} */ (skipCIConfigured).current = true;
      /** @type {any} */ (cmsConfig).current = { backend: { skip_ci: true } };

      updateStores({ count: 1, options: { commitType: 'uploadMedia' } });

      expect(assetUpdatesToast.current).toEqual(
        expect.objectContaining({ saved: true, published: false, count: 1 }),
      );
    });

    it('should follow the commit’s own skipCI option over the configuration', async () => {
      const { assetUpdatesToast } = await import('$lib/services/assets/data');
      const { skipCIConfigured } = await import('$lib/services/backends/git/shared/integration');
      const { cmsConfig } = await import('$lib/services/config');

      /** @type {any} */ (skipCIConfigured).current = true;
      /** @type {any} */ (cmsConfig).current = { backend: { skip_ci: false } };

      updateStores({ count: 1, options: { commitType: 'uploadMedia', skipCI: true } });

      expect(assetUpdatesToast.current).toEqual(expect.objectContaining({ published: false }));

      /** @type {any} */ (cmsConfig).current = { backend: { skip_ci: true } };

      updateStores({ count: 1, options: { commitType: 'uploadMedia', skipCI: false } });

      expect(assetUpdatesToast.current).toEqual(expect.objectContaining({ published: true }));
    });

    it('should update focusedAsset when it exists', async () => {
      const { getAssetByInternalPath } = await import('$lib/services/assets');
      const { focusedAsset } = await import('$lib/services/assets/state');

      const oldAsset = {
        path: '/images/old.jpg',
        name: 'old.jpg',
        kind: 'image',
        size: 1024,
      };

      const newAsset = {
        path: '/images/old.jpg',
        name: 'old.jpg',
        kind: 'image',
        size: 2048,
      };

      focusedAsset.current = /** @type {any} */ (oldAsset);
      vi.mocked(getAssetByInternalPath).mockReturnValue(/** @type {any} */ (newAsset));

      updateStores({ count: 1, options: { commitType: 'uploadMedia' } });

      expect(getAssetByInternalPath).toHaveBeenCalledWith('/images/old.jpg');
      expect(focusedAsset.current).toEqual(newAsset);
    });

    it('should update overlaidAsset when it exists', async () => {
      const { getAssetByInternalPath } = await import('$lib/services/assets');
      const { overlaidAsset } = await import('$lib/services/assets/state');

      const oldAsset = {
        path: '/images/old.jpg',
        name: 'old.jpg',
        kind: 'image',
        size: 1024,
      };

      const newAsset = {
        path: '/images/old.jpg',
        name: 'old.jpg',
        kind: 'image',
        size: 2048,
      };

      overlaidAsset.current = /** @type {any} */ (oldAsset);
      vi.mocked(getAssetByInternalPath).mockReturnValue(/** @type {any} */ (newAsset));

      updateStores({ count: 1, options: { commitType: 'uploadMedia' } });

      expect(getAssetByInternalPath).toHaveBeenCalledWith('/images/old.jpg');
      expect(overlaidAsset.current).toEqual(newAsset);
    });

    it('should update both focusedAsset and overlaidAsset when they exist', async () => {
      const { getAssetByInternalPath } = await import('$lib/services/assets');
      const { focusedAsset, overlaidAsset } = await import('$lib/services/assets/state');

      const oldFocused = {
        path: '/images/focused.jpg',
        name: 'focused.jpg',
      };

      const oldOverlaid = {
        path: '/images/overlaid.jpg',
        name: 'overlaid.jpg',
      };

      const newFocused = {
        path: '/images/focused.jpg',
        name: 'focused.jpg',
        updated: true,
      };

      const newOverlaid = {
        path: '/images/overlaid.jpg',
        name: 'overlaid.jpg',
        updated: true,
      };

      focusedAsset.current = /** @type {any} */ (oldFocused);
      overlaidAsset.current = /** @type {any} */ (oldOverlaid);
      vi.mocked(getAssetByInternalPath).mockImplementation(
        (path) => /** @type {any} */ (path === '/images/focused.jpg' ? newFocused : newOverlaid),
      );

      updateStores({ count: 2, options: { commitType: 'uploadMedia' } });

      expect(getAssetByInternalPath).toHaveBeenCalledWith('/images/focused.jpg');
      expect(getAssetByInternalPath).toHaveBeenCalledWith('/images/overlaid.jpg');
      expect(focusedAsset.current).toEqual(newFocused);
      expect(overlaidAsset.current).toEqual(newOverlaid);
    });
  });

  describe('saveAssets', () => {
    describe('under review', () => {
      const folder = createMockAssetFolder({ internalPath: 'images', publicPath: '/images' });
      const file = new File(['content'], 'new.jpg', { type: 'image/jpeg' });

      beforeEach(async () => {
        const { isAssetReviewRequired } = await import('$lib/services/workflow/asset-review');

        vi.mocked(isAssetReviewRequired).mockReturnValue(true);
      });

      afterEach(async () => {
        const { isAssetReviewRequired } = await import('$lib/services/workflow/asset-review');

        vi.mocked(isAssetReviewRequired).mockReturnValue(false);
      });

      it('should save the files to a pull request instead of the configured branch', async () => {
        const { saveChanges } = await import('$lib/services/backends/save');
        const { saveAssetRequest } = await import('$lib/services/workflow/operations');
        const { isAssetReviewRequired } = await import('$lib/services/workflow/asset-review');
        const { assetUpdatesToast } = await import('$lib/services/assets/data');

        await saveAssets({ files: [file], folder }, { commitType: 'uploadMedia' });

        expect(isAssetReviewRequired).toHaveBeenCalledWith(folder);
        expect(saveChanges).not.toHaveBeenCalled();

        expect(saveAssetRequest).toHaveBeenCalledWith({
          changes: [
            { action: 'create', path: 'images/new.jpg', previousSha: undefined, data: file },
          ],
          savingAssets: [expect.objectContaining({ path: 'images/new.jpg' })],
          options: { commitType: 'uploadMedia' },
        });

        expect(assetUpdatesToast.current).toMatchObject({
          saved: false,
          submitted: true,
          published: false,
          count: 1,
        });
      });

      it('should refuse to overwrite a file whose deletion is waiting for review', async () => {
        const { assetRequests } = await import('$lib/services/workflow/asset-branch');
        const { saveAssetRequest } = await import('$lib/services/workflow/operations');

        assetRequests.current = /** @type {any[]} */ ([
          { branch: 'cms/=assets/bbbb2222', files: [{ path: 'images/new.jpg', deleted: true }] },
        ]);

        await expect(
          saveAssets({ files: [file], folder }, { commitType: 'uploadMedia' }),
        ).rejects.toThrow('changes waiting for review');

        assetRequests.current = [];

        expect(saveAssetRequest).not.toHaveBeenCalled();
      });

      it('should refuse a replacement that rewrites entries rather than commit them unreviewed', async () => {
        const { saveChanges } = await import('$lib/services/backends/save');
        const { saveAssetRequest } = await import('$lib/services/workflow/operations');

        const { collectImagePropertyChanges } =
          await import('$lib/services/assets/data/image-properties');

        vi.mocked(collectImagePropertyChanges).mockResolvedValueOnce({
          changes: [{ action: 'update', path: 'content/post.md', data: 'text' }],
          savingEntries: [],
        });

        await expect(
          saveAssets({ files: [file], folder }, { commitType: 'uploadMedia' }),
        ).rejects.toThrow('cannot be reviewed from the Asset Library yet');

        expect(saveChanges).not.toHaveBeenCalled();
        expect(saveAssetRequest).not.toHaveBeenCalled();
      });
    });

    it('should refuse to upload to a folder the CMS is served from', async () => {
      const { saveChanges } = await import('$lib/services/backends/save');

      await expect(
        saveAssets(
          /** @type {any} */ ({
            files: [new File([''], 'index.html')],
            folder: { internalPath: 'static', entryRelative: false, hasTemplateTags: false },
            subfolderPath: 'admin',
          }),
          { commitType: 'uploadMedia' },
        ),
      ).rejects.toThrow('Cannot change a file in a folder the CMS is served from');
      expect(saveChanges).not.toHaveBeenCalled();
    });

    it('should save assets and update stores', async () => {
      const mockFile = new File(['content'], 'test.jpg', { type: 'image/jpeg' });

      const uploadingAssets = {
        files: [mockFile],
        folder: createMockAssetFolder({
          collectionName: 'assets',
          internalPath: '/images',
          publicPath: '/images',
        }),
        originalAssets: undefined,
      };

      const { saveChanges } = await import('$lib/services/backends/save');
      const { getAssetKind } = await import('$lib/services/assets/kinds');

      vi.mocked(saveChanges).mockResolvedValue({
        commit: { sha: 'abc123', files: {} },
        savedEntries: [],
        savedAssets: [],
      });
      vi.mocked(getAssetKind).mockReturnValue('image');

      await saveAssets(uploadingAssets, { commitType: 'create' });

      expect(saveChanges).toHaveBeenCalledWith({
        changes: [
          {
            action: 'create',
            path: '/images/test.jpg',
            data: mockFile,
          },
        ],
        savingAssets: [
          {
            name: 'test.jpg',
            path: '/images/test.jpg',
            size: mockFile.size,
            kind: 'image',
            folder: createMockAssetFolder({
              collectionName: 'assets',
              internalPath: '/images',
              publicPath: '/images',
            }),
          },
        ],
        options: { commitType: 'create' },
      });
    });

    it('should delete the metadata of a replaced asset if asked', async () => {
      const folder = createMockAssetFolder({ internalPath: 'images', publicPath: '/images' });
      const mockFile = new File(['content'], 'b.jpg', { type: 'image/jpeg' });
      const { saveChanges } = await import('$lib/services/backends/save');

      const original = /** @type {any} */ ({
        name: 'a.jpg',
        path: 'images/a.jpg',
        sha: 'a',
        folder,
      });

      assetMetadataFiles.current = [
        {
          path: '.sveltia/media/images/a.jpg.json',
          name: 'a.jpg.json',
          sha: 'meta',
          size: 0,
          text: '{}',
          type: 'assetMetadata',
        },
      ];

      // Kept by default
      await saveAssets(
        { files: [mockFile], folder, originalAssets: [original] },
        { commitType: 'uploadMedia' },
      );
      expect(vi.mocked(saveChanges).mock.lastCall?.[0].changes).toEqual([
        { action: 'update', path: 'images/a.jpg', previousSha: 'a', data: mockFile },
      ]);

      await saveAssets(
        { files: [mockFile], folder, originalAssets: [original], clearMetadata: true },
        { commitType: 'uploadMedia' },
      );
      expect(vi.mocked(saveChanges).mock.lastCall?.[0].changes).toEqual([
        { action: 'update', path: 'images/a.jpg', previousSha: 'a', data: mockFile },
        { action: 'delete', path: '.sveltia/media/images/a.jpg.json', previousSha: 'meta' },
      ]);

      // Or changed along with the file
      const metadataChange = /** @type {any} */ ({
        action: 'update',
        path: '.sveltia/media/images/a.jpg.json',
      });

      await saveAssets(
        {
          files: [mockFile],
          folder,
          originalAssets: [original],
          metadataChanges: [metadataChange],
        },
        { commitType: 'uploadMedia' },
      );
      expect(vi.mocked(saveChanges).mock.lastCall?.[0].changes).toEqual([
        { action: 'update', path: 'images/a.jpg', previousSha: 'a', data: mockFile },
        metadataChange,
      ]);

      // A new file has no metadata to delete, nor an asset without any
      assetMetadataFiles.current = [];
      await saveAssets(
        { files: [mockFile], folder, originalAssets: [original], clearMetadata: true },
        { commitType: 'uploadMedia' },
      );
      expect(vi.mocked(saveChanges).mock.lastCall?.[0].changes).toHaveLength(1);
      await saveAssets(
        { files: [mockFile], folder, clearMetadata: true },
        { commitType: 'uploadMedia' },
      );
      expect(vi.mocked(saveChanges).mock.lastCall?.[0].changes).toHaveLength(1);
    });

    it('should save the entries using a replaced image along with it', async () => {
      const { saveChanges } = await import('$lib/services/backends/save');
      const { getAssetKind } = await import('$lib/services/assets/kinds');

      const { collectImagePropertyChanges } =
        await import('$lib/services/assets/data/image-properties');

      const folder = createMockAssetFolder({ internalPath: 'images', publicPath: '/images' });
      const newImage = new File(['a'], 'new.jpg', { type: 'image/jpeg' });
      const image = new File(['b'], 'b.jpg', { type: 'image/jpeg' });
      const text = new File(['c'], 'c.txt', { type: 'text/plain' });
      const entry = /** @type {any} */ ({ id: '1' });
      const entryChange = /** @type {any} */ ({ action: 'update', path: 'posts/a.md', data: '' });
      const imageEdit = /** @type {any} */ ({ size: {}, region: {} });

      const originalAssets = /** @type {any[]} */ ([
        undefined,
        { name: 'a.jpg', path: 'images/a.jpg', sha: 'a', folder },
        { name: 'c.txt', path: 'images/c.txt', sha: 'c', folder },
      ]);

      vi.mocked(getAssetKind).mockImplementation((name) =>
        name.endsWith('.jpg') ? 'image' : 'other',
      );
      vi.mocked(collectImagePropertyChanges).mockResolvedValueOnce({
        changes: [entryChange],
        savingEntries: [entry],
      });

      await saveAssets(
        { files: [newImage, image, text], folder, originalAssets, imageEdit },
        { commitType: 'uploadMedia' },
      );

      expect(collectImagePropertyChanges).toHaveBeenCalledExactlyOnceWith(
        [{ asset: expect.objectContaining({ path: 'images/a.jpg' }), file: image }],
        { edit: imageEdit, clearMetadata: undefined },
      );

      const { changes, savingEntries } = vi.mocked(saveChanges).mock.lastCall?.[0] ?? {};

      expect(changes).toHaveLength(4);
      expect(changes?.at(-1)).toBe(entryChange);
      expect(savingEntries).toEqual([entry]);
    });

    it('should handle empty file list', async () => {
      const uploadingAssets = {
        files: [],
        folder: createMockAssetFolder({
          collectionName: 'assets',
          internalPath: '/images',
          publicPath: '/images',
        }),
        originalAssets: undefined,
      };

      const { saveChanges } = await import('$lib/services/backends/save');

      vi.mocked(saveChanges).mockResolvedValue({
        commit: { sha: 'def456', files: {} },
        savedEntries: [],
        savedAssets: [],
      });

      await saveAssets(uploadingAssets, { commitType: 'create' });

      expect(saveChanges).toHaveBeenCalledWith({
        changes: [],
        savingAssets: [],
        options: { commitType: 'create' },
      });
    });
  });
});
