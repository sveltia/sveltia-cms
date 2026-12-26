import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Mock dependencies
import { assetRequests } from '$lib/services/workflow/asset-branch';
import { createMockAssetFolder } from '$lib/test/factories';

import {
  findSameUnsavedAsset,
  getAssetLibraryFolderMap,
  getDefaultAssetFolder,
  getFieldAssetFolder,
  getFieldReferenceFolder,
  getFileDisplayPath,
  getOutsideEntryFolderPath,
  getResolvedFolderPaths,
  getResolvedFolderPublicPath,
  getTargetFolderPath,
  getUnsavedFileDisplayPath,
  getUnsavedFileName,
  isAssetInSelectedFolder,
  isAssetSavedElsewhere,
  listAssets,
  resolveUnsavedAssetPaths,
} from './helpers';

vi.mock('@sveltia/utils/crypto');
vi.mock('@sveltia/utils/file');
vi.mock('$lib/services/assets/entry-relative', () => ({
  fillInternalPathTemplate: vi.fn(),
}));

vi.mock('$lib/services/assets/state', () => ({
  allAssets: { current: /** @type {import('$lib/types/private').Asset[]} */ ([]) },
}));
vi.mock('$lib/services/assets/folders', () => ({
  allAssetFolders: {
    current: /** @type {import('$lib/types/private').AssetFolderInfo[]} */ ([]),
  },
  globalAssetFolder: { current: undefined },
  getAssetFolder: vi.fn(),
}));

vi.mock('$lib/services/assets/name', () => ({
  getPendingFileName: vi.fn(() => 'filled.png'),
}));
vi.mock('$lib/services/contents/collection', () => ({ getCollection: vi.fn() }));
vi.mock('$lib/services/contents/draft/slugs', () => ({
  getSlugs: vi.fn(),
}));
vi.mock('$lib/services/contents/draft/save/assets', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  getAssetFolderPaths: vi.fn(),
}));

const { getAssetFolder } = await import('$lib/services/assets/folders');
const { allAssetFolders, globalAssetFolder } = await import('$lib/services/assets/folders');
const { getHash } = await import('@sveltia/utils/crypto');
const { getPathInfo, isValidFileType } = await import('@sveltia/utils/file');
const { fillInternalPathTemplate } = await import('$lib/services/assets/entry-relative');
const { allAssets } = await import('$lib/services/assets/state');
const { getSlugs } = await import('$lib/services/contents/draft/slugs');
const { getPendingFileName } = await import('$lib/services/assets/name');
const { getAssetFolderPaths } = await import('$lib/services/contents/draft/save/assets');

const { getPathInfo: getActualPathInfo, isValidFileType: isActualValidFileType } =
  /** @type {any} */ (await vi.importActual('@sveltia/utils/file'));

describe('contents/fields/file/helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    allAssetFolders.current = [];
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('getAssetLibraryFolderMap', () => {
    describe('with minimal parameters', () => {
      it('should return folder map with only collection name', () => {
        const mockCollectionFolder = createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content/posts/media',
          publicPath: '/media',
        });

        vi.mocked(getAssetFolder).mockReturnValue(mockCollectionFolder);

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
        });

        expect(result).toHaveProperty('field');
        expect(result).toHaveProperty('entry');
        expect(result).toHaveProperty('file');
        expect(result).toHaveProperty('collection');
        expect(result).toHaveProperty('global');
      });
    });

    describe('field folder', () => {
      it('should enable field folder when getAssetFolder returns a folder', () => {
        const mockFieldFolder = {
          collectionName: 'posts',
          internalPath: 'content/posts/images/banner',
          publicPath: '/images/banner',
          entryRelative: true,
          hasTemplateTags: false,
        };

        vi.mocked(getAssetFolder).mockImplementation((args) => {
          if ('typedKeyPath' in args && 'isIndexFile' in args) {
            return mockFieldFolder;
          }

          return undefined;
        });

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
          fileName: 'post-1.md',
          typedKeyPath: 'fields.banner',
          isIndexFile: false,
        });

        expect(result.field.enabled).toBe(true);
        expect(result.field.folder).toEqual(mockFieldFolder);
      });

      it('should pass componentName to getAssetFolder for field folders', () => {
        vi.mocked(getAssetFolder).mockReturnValue(undefined);

        getAssetLibraryFolderMap({
          collectionName: 'posts',
          fileName: 'post-1.md',
          componentName: 'custom-editor',
          typedKeyPath: 'fields.banner',
          isIndexFile: false,
        });

        expect(vi.mocked(getAssetFolder)).toHaveBeenNthCalledWith(1, {
          collectionName: 'posts',
          fileName: 'post-1.md',
          componentName: 'custom-editor',
          typedKeyPath: 'fields.banner',
          isIndexFile: false,
        });
      });

      it('should disable field folder when getAssetFolder returns undefined', () => {
        vi.mocked(getAssetFolder).mockReturnValue(undefined);

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
          typedKeyPath: 'fields.banner',
        });

        expect(result.field.enabled).toBe(false);
        expect(result.field.folder).toBeUndefined();
      });
    });

    describe('file folder', () => {
      it('should enable file folder when fileName is provided and folder exists', () => {
        const mockFileFolder = {
          collectionName: 'posts',
          fileName: 'post-1.md',
          internalPath: 'content/posts/post-1/media',
          publicPath: '/post-1/media',
          entryRelative: false,
          hasTemplateTags: false,
        };

        vi.mocked(getAssetFolder).mockImplementation((args) => {
          if (args.fileName && !('typedKeyPath' in args)) {
            return mockFileFolder;
          }

          return undefined;
        });

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
          fileName: 'post-1.md',
        });

        expect(result.file.enabled).toBe(true);
        expect(result.file.folder).toEqual(mockFileFolder);
      });

      it('should disable file folder when entry-relative', () => {
        const mockFileFolder = {
          collectionName: 'posts',
          fileName: 'post-1.md',
          internalPath: 'content/posts/post-1/media',
          publicPath: '/post-1/media',
          entryRelative: true,
          hasTemplateTags: false,
        };

        vi.mocked(getAssetFolder).mockImplementation((args) => {
          if (args.fileName && !('typedKeyPath' in args)) {
            return mockFileFolder;
          }

          return undefined;
        });

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
          fileName: 'post-1.md',
        });

        expect(result.file.enabled).toBe(false);
        expect(result.file.folder).toEqual(mockFileFolder);
      });

      it('should disable file folder when has template tags', () => {
        const mockFileFolder = {
          collectionName: 'posts',
          fileName: 'post-1.md',
          internalPath: 'content/posts/{{slug}}/media',
          publicPath: '/{{slug}}/media',
          entryRelative: false,
          hasTemplateTags: true,
        };

        vi.mocked(getAssetFolder).mockImplementation((args) => {
          if (args.fileName && !('typedKeyPath' in args)) {
            return mockFileFolder;
          }

          return undefined;
        });

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
          fileName: 'post-1.md',
        });

        expect(result.file.enabled).toBe(false);
        expect(result.file.folder).toEqual(mockFileFolder);
      });

      it('should disable file folder when fileName is not provided', () => {
        const mockCollectionFolder = createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content/posts/media',
          publicPath: '/media',
        });

        vi.mocked(getAssetFolder).mockReturnValue(mockCollectionFolder);

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
        });

        expect(result.file.enabled).toBe(false);
        expect(result.file.folder).toBeUndefined();
      });
    });

    describe('entry folder', () => {
      it('should enable entry folder when fileAssetFolder exists and is entry-relative', () => {
        const mockFileFolder = {
          collectionName: 'posts',
          fileName: 'post-1.md',
          internalPath: './media',
          publicPath: '/media',
          entryRelative: true,
          hasTemplateTags: false,
        };

        vi.mocked(getAssetFolder).mockImplementation((args) => {
          if (args.fileName && !('typedKeyPath' in args)) {
            return mockFileFolder;
          }

          return undefined;
        });

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
          fileName: 'post-1.md',
        });

        expect(result.entry.enabled).toBe(true);
        expect(result.entry.folder).toEqual(mockFileFolder);
      });

      it('should enable entry folder with template tags when there is no global folder', () => {
        const mockFileFolder = {
          collectionName: 'posts',
          fileName: 'post-1.md',
          internalPath: 'content/posts/{{slug}}/media',
          publicPath: '/{{slug}}/media',
          entryRelative: false,
          hasTemplateTags: true,
        };

        vi.mocked(getAssetFolder).mockImplementation((args) => {
          if (args.fileName && !('typedKeyPath' in args)) {
            return mockFileFolder;
          }

          return undefined;
        });

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
          fileName: 'post-1.md',
        });

        expect(result.entry.enabled).toBe(true);
        expect(result.entry.folder).toEqual(mockFileFolder);
      });

      describe('with a global folder', () => {
        const templateFolder = createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'static/uploads/{{year}}/{{month}}',
          publicPath: '/uploads/{{year}}/{{month}}',
          hasTemplateTags: true,
        });

        beforeEach(() => {
          vi.mocked(getAssetFolder).mockImplementation((args) =>
            !('typedKeyPath' in args) && !args.fileName ? templateFolder : undefined,
          );
        });

        afterEach(() => {
          /** @type {any} */ (globalAssetFolder).current = undefined;
        });

        it('should not enable entry folder with template tags below the global folder', () => {
          /** @type {any} */ (globalAssetFolder).current = createMockAssetFolder({
            internalPath: 'static/uploads',
          });

          const result = getAssetLibraryFolderMap({ collectionName: 'posts' });

          expect(result.entry.enabled).toBe(false);
          expect(result.global.enabled).toBe(true);
          // The folder is still where new files go
          expect(getDefaultAssetFolder(result)).toBe(templateFolder);
        });

        it('should not enable entry folder with template tags when the global folder is the root', () => {
          /** @type {any} */ (globalAssetFolder).current = createMockAssetFolder({
            internalPath: '',
          });

          expect(getAssetLibraryFolderMap({ collectionName: 'posts' }).entry.enabled).toBe(false);
        });

        it('should enable entry folder with template tags outside the global folder', () => {
          /** @type {any} */ (globalAssetFolder).current = createMockAssetFolder({
            internalPath: 'static/images',
          });

          expect(getAssetLibraryFolderMap({ collectionName: 'posts' }).entry.enabled).toBe(true);
        });
      });

      it('should use collectionAssetFolder as entry folder when fileAssetFolder is undefined', () => {
        const mockCollectionFolder = createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content/posts/media',
          publicPath: '/media',
        });

        vi.mocked(getAssetFolder).mockReturnValue(mockCollectionFolder);

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
        });

        expect(result.entry.folder).toEqual(mockCollectionFolder);
      });

      it('should disable entry folder when entry folder exists but is not entry-relative and has no template tags', () => {
        const mockCollectionFolder = createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content/posts/media',
          publicPath: '/media',
        });

        vi.mocked(getAssetFolder).mockReturnValue(mockCollectionFolder);

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
        });

        expect(result.entry.enabled).toBe(false);
      });

      it('should disable entry folder when entry folder is undefined', () => {
        vi.mocked(getAssetFolder).mockReturnValue(undefined);

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
        });

        expect(result.entry.enabled).toBe(false);
        expect(result.entry.folder).toBeUndefined();
      });
    });

    describe('collection folder', () => {
      it('should enable collection folder when it exists and is not entry-relative and has no template tags', () => {
        const mockCollectionFolder = createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content/posts/media',
          publicPath: '/media',
        });

        vi.mocked(getAssetFolder).mockReturnValue(mockCollectionFolder);

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
        });

        expect(result.collection.enabled).toBe(true);
        expect(result.collection.folder).toEqual(mockCollectionFolder);
      });

      it('should disable collection folder when it is entry-relative', () => {
        const mockCollectionFolder = {
          collectionName: 'posts',
          internalPath: './media',
          publicPath: '/media',
          entryRelative: true,
          hasTemplateTags: false,
        };

        vi.mocked(getAssetFolder).mockReturnValue(mockCollectionFolder);

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
        });

        expect(result.collection.enabled).toBe(false);
      });

      it('should disable collection folder when it has template tags', () => {
        const mockCollectionFolder = {
          collectionName: 'posts',
          internalPath: 'content/posts/{{slug}}/media',
          publicPath: '/{{slug}}/media',
          entryRelative: false,
          hasTemplateTags: true,
        };

        vi.mocked(getAssetFolder).mockReturnValue(mockCollectionFolder);

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
        });

        expect(result.collection.enabled).toBe(false);
      });

      it('should disable collection folder when it is undefined', () => {
        vi.mocked(getAssetFolder).mockReturnValue(undefined);

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
        });

        expect(result.collection.enabled).toBe(false);
        expect(result.collection.folder).toBeUndefined();
      });
    });

    describe('global folder', () => {
      it('should disable global folder when it is undefined', () => {
        vi.mocked(getAssetFolder).mockReturnValue(undefined);

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
        });

        expect(result.global.enabled).toBe(false);
        expect(result.global.folder).toBeUndefined();
      });
    });

    describe('with all parameters', () => {
      it('should handle all parameters correctly', () => {
        const mockFieldFolder = {
          collectionName: 'posts',
          internalPath: 'content/posts/images/banner',
          publicPath: '/images/banner',
          entryRelative: true,
          hasTemplateTags: false,
        };

        const mockFileFolder = {
          collectionName: 'posts',
          fileName: 'post-1.md',
          internalPath: './post-1/media',
          publicPath: '/post-1/media',
          entryRelative: true,
          hasTemplateTags: false,
        };

        const mockCollectionFolder = createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content/posts/media',
          publicPath: '/media',
        });

        vi.mocked(getAssetFolder).mockImplementation((args) => {
          if ('typedKeyPath' in args && 'isIndexFile' in args) {
            return mockFieldFolder;
          }

          if (args.fileName && !('typedKeyPath' in args)) {
            return mockFileFolder;
          }

          return mockCollectionFolder;
        });

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
          fileName: 'post-1.md',
          typedKeyPath: 'fields.banner',
          isIndexFile: false,
        });

        expect(result.field).toEqual({
          folder: mockFieldFolder,
          enabled: true,
        });
        expect(result.file).toEqual({
          folder: mockFileFolder,
          enabled: false,
        });
        expect(result.entry).toEqual({
          folder: mockFileFolder,
          enabled: true,
        });
        expect(result.collection).toEqual({
          folder: mockCollectionFolder,
          enabled: true,
        });
      });
    });

    describe('with index file', () => {
      it('should pass isIndexFile parameter to getAssetFolder for field folder', () => {
        vi.mocked(getAssetFolder).mockReturnValue(undefined);

        getAssetLibraryFolderMap({
          collectionName: 'posts',
          fileName: '_index.md',
          typedKeyPath: 'fields.thumbnail',
          isIndexFile: true,
        });

        expect(vi.mocked(getAssetFolder)).toHaveBeenCalledWith({
          collectionName: 'posts',
          fileName: '_index.md',
          typedKeyPath: 'fields.thumbnail',
          isIndexFile: true,
        });
      });
    });

    describe('asset collection folders', () => {
      it('should add asset collection folders to the map', () => {
        const mockCollectionFolder = createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content/posts/media',
          publicPath: '/media',
        });

        const mockAssetCollection1 = {
          collectionName: 'assets:icons',
          isAssetCollection: true,
          internalPath: 'static/icons',
          publicPath: '/icons',
          entryRelative: false,
          hasTemplateTags: false,
        };

        const mockAssetCollection2 = {
          collectionName: 'assets:images',
          isAssetCollection: true,
          internalPath: 'static/images',
          publicPath: '/images',
          entryRelative: false,
          hasTemplateTags: false,
        };

        vi.mocked(getAssetFolder).mockReturnValue(mockCollectionFolder);
        allAssetFolders.current = [mockAssetCollection1, mockAssetCollection2];

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
        });

        expect(result['assets:icons']).toEqual({
          folder: mockAssetCollection1,
          enabled: true,
        });
        expect(result['assets:images']).toEqual({
          folder: mockAssetCollection2,
          enabled: true,
        });
      });

      it('should not add asset collection folders without collectionName', () => {
        const mockCollectionFolder = createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content/posts/media',
          publicPath: '/media',
        });

        const mockAssetCollectionWithoutName = {
          collectionName: undefined,
          isAssetCollection: true,
          internalPath: 'static/assets',
          publicPath: '/assets',
          entryRelative: false,
          hasTemplateTags: false,
        };

        vi.mocked(getAssetFolder).mockReturnValue(mockCollectionFolder);
        allAssetFolders.current = [mockAssetCollectionWithoutName];

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
        });

        // Should not have any dynamic asset collection properties (only the standard ones)
        expect(Object.keys(result).sort()).toEqual(
          ['collection', 'entry', 'field', 'file', 'global'].sort(),
        );
      });

      it('should not add folders where isAssetCollection is false', () => {
        const mockCollectionFolder = createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content/posts/media',
          publicPath: '/media',
        });

        const mockRegularFolder = {
          collectionName: 'regular',
          isAssetCollection: false,
          internalPath: 'static/regular',
          publicPath: '/regular',
          entryRelative: false,
          hasTemplateTags: false,
        };

        vi.mocked(getAssetFolder).mockReturnValue(mockCollectionFolder);
        allAssetFolders.current = [mockRegularFolder];

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
        });

        // Should not have 'regular' key
        expect(result.regular).toBeUndefined();
      });

      it('should handle mixed asset collections and regular folders', () => {
        const mockCollectionFolder = createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content/posts/media',
          publicPath: '/media',
        });

        const mockAssetCollection = {
          collectionName: 'assets:icons',
          isAssetCollection: true,
          internalPath: 'static/icons',
          publicPath: '/icons',
          entryRelative: false,
          hasTemplateTags: false,
        };

        const mockRegularFolder = {
          collectionName: 'regular',
          isAssetCollection: false,
          internalPath: 'static/regular',
          publicPath: '/regular',
          entryRelative: false,
          hasTemplateTags: false,
        };

        vi.mocked(getAssetFolder).mockReturnValue(mockCollectionFolder);
        allAssetFolders.current = [mockAssetCollection, mockRegularFolder];

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
        });

        // Should have asset collection but not the regular folder
        expect(result['assets:icons']).toBeDefined();
        expect(result.regular).toBeUndefined();
      });
    });

    describe('folders option', () => {
      const fieldFolder = createMockAssetFolder({
        collectionName: 'posts',
        internalPath: 'public/files',
        publicPath: '/files',
      });

      const templateFolder = createMockAssetFolder({
        collectionName: 'posts',
        internalPath: 'static/uploads/{{year}}/{{month}}',
        publicPath: '/uploads/{{year}}/{{month}}',
        hasTemplateTags: true,
      });

      const iconsFolder = createMockAssetFolder({
        collectionName: 'assets:icons',
        isAssetCollection: true,
        internalPath: 'static/icons',
        publicPath: '/icons',
      });

      /**
       * Create a File field configuration offering the given folders.
       * @param {any} folders `folders` option.
       * @returns {any} Field configuration.
       */
      const createField = (folders) => ({
        name: 'file',
        widget: 'file',
        media_libraries: { default: { config: { folders } } },
      });

      beforeEach(() => {
        /** @type {any} */ (globalAssetFolder).current = createMockAssetFolder({
          internalPath: 'static/uploads',
        });
        allAssetFolders.current = [iconsFolder];
      });

      afterEach(() => {
        /** @type {any} */ (globalAssetFolder).current = undefined;
      });

      it('should offer every folder without the option', () => {
        vi.mocked(getAssetFolder).mockReturnValue(undefined);

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
          fieldConfig: { name: 'file', widget: 'file' },
        });

        expect(Object.keys(result)).toEqual([
          'field',
          'entry',
          'file',
          'collection',
          'global',
          'assets:icons',
        ]);
      });

      it('should only offer the listed folders, in the usual order', () => {
        vi.mocked(getAssetFolder).mockImplementation((args) =>
          'typedKeyPath' in args ? fieldFolder : undefined,
        );

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
          typedKeyPath: 'file',
          isIndexFile: false,
          fieldConfig: createField(['assets:icons', 'field']),
        });

        expect(Object.keys(result)).toEqual(['field', 'assets:icons']);
        expect(result.field).toEqual({ folder: fieldFolder, enabled: true });
        expect(getDefaultAssetFolder(result)).toBe(fieldFolder);
      });

      it('should upload files to the first folder offered', () => {
        vi.mocked(getAssetFolder).mockImplementation((args) =>
          'typedKeyPath' in args ? fieldFolder : undefined,
        );

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
          typedKeyPath: 'file',
          isIndexFile: false,
          fieldConfig: createField(['global', 'assets:icons']),
        });

        expect(Object.keys(result)).toEqual(['global', 'assets:icons']);
        expect(getDefaultAssetFolder(result)).toBe(globalAssetFolder.current);
      });

      it('should ignore non-string items', () => {
        vi.mocked(getAssetFolder).mockReturnValue(undefined);

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
          fieldConfig: createField([1, null, 'global']),
        });

        expect(Object.keys(result)).toEqual(['global']);
      });

      it('should offer no folder with an empty list', () => {
        vi.mocked(getAssetFolder).mockReturnValue(undefined);

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
          fieldConfig: createField([]),
        });

        expect(result).toEqual({});
        expect(getDefaultAssetFolder(result)).toBeUndefined();
      });

      it('should ignore a list that is not an array', () => {
        vi.mocked(getAssetFolder).mockReturnValue(undefined);

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
          fieldConfig: createField('global'),
        });

        expect(Object.keys(result)).toContain('field');
      });

      it('should ignore the option when the default library is disabled', () => {
        vi.mocked(getAssetFolder).mockReturnValue(undefined);

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
          fieldConfig: /** @type {any} */ ({
            name: 'file',
            widget: 'file',
            media_libraries: { default: false },
          }),
        });

        expect(Object.keys(result)).toContain('global');
      });

      it('should browse an entry folder with template tags on its own without Global Assets', () => {
        vi.mocked(getAssetFolder).mockImplementation((args) =>
          !('typedKeyPath' in args) && !args.fileName ? templateFolder : undefined,
        );

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
          fieldConfig: createField(['entry']),
        });

        expect(Object.keys(result)).toEqual(['entry']);
        expect(result.entry.enabled).toBe(true);
        expect(getDefaultAssetFolder(result)).toBe(templateFolder);
      });

      it('should not upload files to an entry folder with template tags left out', () => {
        vi.mocked(getAssetFolder).mockImplementation((args) =>
          !('typedKeyPath' in args) && !args.fileName ? templateFolder : undefined,
        );

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
          fieldConfig: createField(['global']),
        });

        expect(getDefaultAssetFolder(result)).toBe(globalAssetFolder.current);
      });

      it('should read the legacy media_library option', () => {
        vi.mocked(getAssetFolder).mockReturnValue(undefined);

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
          fieldConfig: /** @type {any} */ ({
            name: 'file',
            widget: 'file',
            media_library: { name: 'default', config: { folders: ['global'] } },
          }),
        });

        expect(Object.keys(result)).toEqual(['global']);
      });

      it('should include every folder with allFolders', () => {
        vi.mocked(getAssetFolder).mockImplementation((args) =>
          !('typedKeyPath' in args) && !args.fileName ? templateFolder : undefined,
        );

        const result = getAssetLibraryFolderMap(
          { collectionName: 'posts', fieldConfig: createField(['global']) },
          { allFolders: true },
        );

        expect(Object.keys(result)).toContain('entry');
        // The folder with template tags is browsed in Global Assets as usual
        expect(result.entry.enabled).toBe(false);
        expect(getDefaultAssetFolder(result)).toBe(templateFolder);
      });

      it('should ignore the field option in getFieldReferenceFolder', () => {
        vi.mocked(getAssetFolder).mockImplementation((args) =>
          'typedKeyPath' in args ? fieldFolder : undefined,
        );

        const result = getFieldReferenceFolder({
          collectionName: 'posts',
          typedKeyPath: 'file',
          isIndexFile: false,
          fieldConfig: createField(['global']),
        });

        expect(result).toBe(fieldFolder);
      });

      it('should apply the field option to getFieldAssetFolder', () => {
        vi.mocked(getAssetFolder).mockImplementation((args) =>
          'typedKeyPath' in args ? fieldFolder : undefined,
        );

        const result = getFieldAssetFolder({
          collectionName: 'posts',
          typedKeyPath: 'file',
          isIndexFile: false,
          fieldConfig: createField(['global']),
        });

        expect(result).toBe(globalAssetFolder.current);
      });
    });

    describe('edge cases', () => {
      it('should handle when both entryRelative and hasTemplateTags are false', () => {
        const mockFileFolder = {
          collectionName: 'posts',
          fileName: 'post-1.md',
          internalPath: 'content/posts/media',
          publicPath: '/media',
          entryRelative: false,
          hasTemplateTags: false,
        };

        vi.mocked(getAssetFolder).mockImplementation((args) => {
          if (args.fileName && !('typedKeyPath' in args)) {
            return mockFileFolder;
          }

          return undefined;
        });

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
          fileName: 'post-1.md',
        });

        expect(result.file.enabled).toBe(true);
        expect(result.entry.enabled).toBe(false);
      });

      it('should handle when both entryRelative and hasTemplateTags are true', () => {
        const mockFileFolder = {
          collectionName: 'posts',
          fileName: 'post-1.md',
          internalPath: './{{slug}}/media',
          publicPath: '/{{slug}}/media',
          entryRelative: true,
          hasTemplateTags: true,
        };

        vi.mocked(getAssetFolder).mockImplementation((args) => {
          if (args.fileName && !('typedKeyPath' in args)) {
            return mockFileFolder;
          }

          return undefined;
        });

        const result = getAssetLibraryFolderMap({
          collectionName: 'posts',
          fileName: 'post-1.md',
        });

        expect(result.file.enabled).toBe(false);
        expect(result.entry.enabled).toBe(true);
      });
    });
  });

  describe('getDefaultAssetFolder', () => {
    it('should return the first enabled folder from the folder map', () => {
      const enabledFolder = /** @type {import('$lib/types/private').AssetFolderInfo} */ (
        createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content/posts/media',
          publicPath: '/media',
        })
      );

      const result = getDefaultAssetFolder({
        field: { folder: undefined, enabled: false },
        entry: { folder: undefined, enabled: false },
        file: { folder: undefined, enabled: false },
        collection: { folder: enabledFolder, enabled: true },
        global: { folder: undefined, enabled: false },
      });

      expect(result).toBe(enabledFolder);
    });

    it('should prefer an entry folder with template tags to the global folder', () => {
      const templateFolder = /** @type {import('$lib/types/private').AssetFolderInfo} */ (
        createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'assets/uploads/{{year}}/{{month}}',
          publicPath: '/uploads/{{year}}/{{month}}',
          hasTemplateTags: true,
        })
      );

      const globalFolder = /** @type {import('$lib/types/private').AssetFolderInfo} */ (
        createMockAssetFolder({ internalPath: 'assets/uploads', publicPath: '/uploads' })
      );

      const result = getDefaultAssetFolder({
        field: { folder: undefined, enabled: false },
        entry: { folder: templateFolder, enabled: false },
        file: { folder: undefined, enabled: false },
        collection: { folder: templateFolder, enabled: false },
        global: { folder: globalFolder, enabled: true },
      });

      expect(result).toBe(templateFolder);
    });

    it('should prefer an enabled field folder to an entry folder with template tags', () => {
      const fieldFolder = /** @type {import('$lib/types/private').AssetFolderInfo} */ (
        createMockAssetFolder({ internalPath: 'assets/banners', publicPath: '/banners' })
      );

      const templateFolder = /** @type {import('$lib/types/private').AssetFolderInfo} */ (
        createMockAssetFolder({ internalPath: 'assets/{{year}}', hasTemplateTags: true })
      );

      const result = getDefaultAssetFolder({
        field: { folder: fieldFolder, enabled: true },
        entry: { folder: templateFolder, enabled: false },
      });

      expect(result).toBe(fieldFolder);
    });

    it('should return undefined when no folders are enabled', () => {
      const result = getDefaultAssetFolder({
        field: { folder: undefined, enabled: false },
        entry: { folder: undefined, enabled: false },
        file: { folder: undefined, enabled: false },
        collection: { folder: undefined, enabled: false },
        global: { folder: undefined, enabled: false },
      });

      expect(result).toBeUndefined();
    });
  });

  describe('getFieldAssetFolder', () => {
    it('should return the default folder of the library folder map for the field', () => {
      const fieldFolder = createMockAssetFolder({
        collectionName: 'posts',
        internalPath: 'content/posts/images/banner',
        publicPath: '/images/banner',
      });

      vi.mocked(getAssetFolder).mockImplementation((args) =>
        'typedKeyPath' in args && 'isIndexFile' in args ? fieldFolder : undefined,
      );

      const result = getFieldAssetFolder({
        collectionName: 'posts',
        fileName: undefined,
        typedKeyPath: 'banner',
        isIndexFile: false,
      });

      expect(result).toBe(fieldFolder);
    });
  });

  describe('getTargetFolderPath', () => {
    describe('when folder is undefined', () => {
      it('should return undefined', () => {
        const result = getTargetFolderPath({ entry: undefined, folder: undefined });

        expect(result).toBeUndefined();
      });
    });

    describe('when folder is not entry-relative', () => {
      it('should return internalPath when it has no template tags', () => {
        vi.mocked(fillInternalPathTemplate).mockReturnValue('static/uploads');

        const result = getTargetFolderPath({
          entry: undefined,
          folder: /** @type {any} */ ({
            entryRelative: false,
            internalPath: 'static/uploads',
            internalSubPath: undefined,
          }),
        });

        expect(result).toBe('static/uploads');
      });

      it('should resolve template tags with the entry when it is provided', () => {
        const entry = /** @type {any} */ ({ slug: 'my-post' });

        vi.mocked(fillInternalPathTemplate).mockReturnValue('content/posts/2024/my-post/images');

        const result = getTargetFolderPath({
          entry,
          folder: /** @type {any} */ ({
            collectionName: 'posts',
            entryRelative: false,
            internalPath: 'content/posts/{{year}}/{{slug}}/images',
            internalSubPath: undefined,
          }),
        });

        expect(result).toBe('content/posts/2024/my-post/images');
        expect(fillInternalPathTemplate).toHaveBeenCalledWith({
          internalPath: 'content/posts/{{year}}/{{slug}}/images',
          collectionName: 'posts',
          entry,
        });
      });

      it('should resolve template tags against the given locale', () => {
        const entry = /** @type {any} */ ({ slug: 'my-post' });

        vi.mocked(fillInternalPathTemplate).mockReturnValue('content/posts/fr/my-post');

        getTargetFolderPath({
          entry,
          folder: /** @type {any} */ ({
            collectionName: 'posts',
            entryRelative: false,
            internalPath: 'content/posts/{{slug}}',
          }),
          locale: 'fr',
        });

        expect(fillInternalPathTemplate).toHaveBeenCalledWith({
          internalPath: 'content/posts/{{slug}}',
          collectionName: 'posts',
          entry,
          locale: 'fr',
        });
      });

      it('should replace all the template tags with a dash placeholder when they cannot be resolved', () => {
        vi.mocked(fillInternalPathTemplate).mockReturnValue(undefined);

        const result = getTargetFolderPath({
          entry: undefined,
          folder: /** @type {any} */ ({
            entryRelative: false,
            internalPath: 'content/posts/{{year}}/{{slug}}/images',
            internalSubPath: undefined,
          }),
        });

        expect(result).toBe('content/posts/-/-/images');
      });

      it('should return undefined when internalPath is undefined', () => {
        const result = getTargetFolderPath({
          entry: undefined,
          folder: /** @type {any} */ ({
            entryRelative: false,
            internalPath: undefined,
            internalSubPath: undefined,
          }),
        });

        expect(result).toBeUndefined();
      });
    });

    describe('when folder is entry-relative', () => {
      it('should return the entry directory when entry is provided and no internalSubPath', () => {
        vi.mocked(getPathInfo).mockReturnValue(/** @type {any} */ ({ dirname: 'content/posts' }));

        const result = getTargetFolderPath({
          entry: /** @type {any} */ ({
            locales: { en: { path: 'content/posts/my-post.md' } },
          }),
          folder: /** @type {any} */ ({
            entryRelative: true,
            internalPath: 'content/posts',
            internalSubPath: '',
          }),
        });

        expect(result).toBe('content/posts');
        expect(getPathInfo).toHaveBeenCalledWith('content/posts/my-post.md');
      });

      it('should return the directory of the given locale’s entry file', () => {
        vi.mocked(getPathInfo).mockReturnValue(
          /** @type {any} */ ({ dirname: 'content/posts/fr/hello' }),
        );

        const result = getTargetFolderPath({
          entry: /** @type {any} */ ({
            locales: {
              en: { path: 'content/posts/en/hello/index.md' },
              fr: { path: 'content/posts/fr/hello/index.md' },
            },
          }),
          folder: /** @type {any} */ ({
            entryRelative: true,
            internalPath: 'content/posts',
            internalSubPath: '',
          }),
          locale: 'fr',
        });

        expect(result).toBe('content/posts/fr/hello');
        expect(getPathInfo).toHaveBeenCalledWith('content/posts/fr/hello/index.md');
      });

      it('should return entry directory with subPath when internalSubPath is set', () => {
        vi.mocked(getPathInfo).mockReturnValue(/** @type {any} */ ({ dirname: 'content/posts' }));

        const result = getTargetFolderPath({
          entry: /** @type {any} */ ({
            locales: { en: { path: 'content/posts/my-post.md' } },
          }),
          folder: /** @type {any} */ ({
            entryRelative: true,
            internalPath: 'content/posts',
            internalSubPath: 'images',
          }),
        });

        expect(result).toBe('content/posts/images');
      });

      it('should return the folder named after an entry in subfolders', async () => {
        const { getCollection } = await import('$lib/services/contents/collection');

        vi.mocked(getPathInfo).mockImplementation(
          (path) => /** @type {any} */ ({ dirname: path.slice(0, path.lastIndexOf('/')) }),
        );
        // The `path` option puts the entry in subfolders, so its relative assets are saved to a
        // folder named after it, next to the entry file
        vi.mocked(getCollection).mockReturnValue(
          /** @type {any} */ ({
            name: 'posts',
            _type: 'entry',
            _file: { basePath: 'content/posts', subPath: '{{year}}/{{month}}/{{slug}}' },
          }),
        );

        const result = getTargetFolderPath({
          entry: /** @type {any} */ ({
            locales: { _default: { path: 'content/posts/2025/06/my-post.md' } },
          }),
          folder: /** @type {any} */ ({
            collectionName: 'posts',
            entryRelative: true,
            internalPath: 'content/posts',
            internalSubPath: '',
          }),
        });

        expect(result).toBe('content/posts/2025/06/my-post');
        expect(getCollection).toHaveBeenCalledWith('posts');
      });

      it('should resolve against the repository root for an entry at the root', () => {
        vi.mocked(getPathInfo).mockReturnValue(/** @type {any} */ ({ dirname: undefined }));

        const entry = /** @type {any} */ ({ locales: { en: { path: 'my-post.md' } } });

        expect(
          getTargetFolderPath({
            entry,
            folder: /** @type {any} */ ({
              entryRelative: true,
              internalPath: '',
              internalSubPath: 'images',
            }),
          }),
        ).toBe('images');
        expect(
          getTargetFolderPath({
            entry,
            folder: /** @type {any} */ ({
              entryRelative: true,
              internalPath: '',
              internalSubPath: '',
            }),
          }),
        ).toBe('');
      });

      it('should return internalPath/-  when no entry and no internalSubPath', () => {
        const result = getTargetFolderPath({
          entry: undefined,
          folder: /** @type {any} */ ({
            entryRelative: true,
            internalPath: 'content/posts',
            internalSubPath: '',
          }),
        });

        expect(result).toBe('content/posts/-');
      });

      it('should return internalPath/subPath/- when no entry and internalSubPath is set', () => {
        const result = getTargetFolderPath({
          entry: undefined,
          folder: /** @type {any} */ ({
            entryRelative: true,
            internalPath: 'content/posts',
            internalSubPath: 'images',
          }),
        });

        expect(result).toBe('content/posts/images/-');
      });

      // https://github.com/sveltia/sveltia-cms/issues/1239
      it('should resolve a folder outside the entry folder, even for a new entry', () => {
        /** @type {any} */
        const draft = { files: {} };

        /** @type {any} */
        const folder = {
          entryRelative: true,
          internalPath: 'content/posts',
          internalSubPath: '../media/images',
        };

        vi.mocked(getSlugs).mockReturnValue(/** @type {any} */ ({ defaultLocaleSlug: 'hello' }));
        vi.mocked(getAssetFolderPaths).mockReturnValue({
          resolvedInternalPath: 'content/media/images',
          resolvedPublicPath: '../media/images',
        });

        expect(getTargetFolderPath({ draft, entry: undefined, folder })).toBe(
          'content/media/images',
        );
      });
    });
  });

  describe('getResolvedFolderPaths', () => {
    it('should use the slug of the given locale', () => {
      /** @type {any} */
      const draft = { files: {} };
      const folder = createMockAssetFolder({ entryRelative: true });

      vi.mocked(getSlugs).mockReturnValue({
        defaultLocaleSlug: 'hello',
        localizedSlugs: { fr: 'bonjour' },
        canonicalSlug: undefined,
      });
      getResolvedFolderPaths({ draft, folder, locale: 'fr' });

      expect(getAssetFolderPaths).toHaveBeenCalledWith({
        draft,
        locale: 'fr',
        slug: 'bonjour',
        defaultLocaleSlug: 'hello',
        folder,
      });
    });
  });

  describe('getOutsideEntryFolderPath', () => {
    /** @type {any} */
    const draft = { files: {} };

    it('should resolve a folder outside the entry’s', () => {
      vi.mocked(getSlugs).mockReturnValue({
        defaultLocaleSlug: 'hello',
        localizedSlugs: undefined,
        canonicalSlug: undefined,
      });
      vi.mocked(getAssetFolderPaths).mockReturnValue({
        resolvedInternalPath: 'content/media/images',
        resolvedPublicPath: '../media/images',
      });

      const folder = createMockAssetFolder({
        entryRelative: true,
        internalPath: 'content/blog',
        internalSubPath: '../media/images',
      });

      expect(getOutsideEntryFolderPath({ draft, folder })).toBe('content/media/images');
    });

    it('should return `undefined` for any other folder', () => {
      const folder = createMockAssetFolder({ entryRelative: true, internalSubPath: 'images' });

      expect(getOutsideEntryFolderPath({ draft, folder })).toBeUndefined();
      expect(getAssetFolderPaths).not.toHaveBeenCalled();
    });
  });

  describe('getUnsavedFileName', () => {
    const file = new File([''], 'photo.png');

    it('should return `undefined` if the draft doesn’t hold the file', () => {
      const draft = /** @type {any} */ ({ files: {} });

      expect(getUnsavedFileName({ draft, blobURL: 'blob:missing' })).toBeUndefined();
      expect(getPendingFileName).not.toHaveBeenCalled();
    });

    it('should not generate the slug for a file without a name template', () => {
      const item = { file, folder: undefined, replace: false };
      const draft = /** @type {any} */ ({ files: { 'blob:test': item } });

      expect(getUnsavedFileName({ draft, blobURL: 'blob:test' })).toBe('filled.png');
      expect(getSlugs).not.toHaveBeenCalled();
      expect(getPendingFileName).toHaveBeenCalledWith({ draft, item, defaultLocaleSlug: '' });
    });

    it('should fill the name template with the default locale’s slug', () => {
      const item = {
        file,
        folder: undefined,
        replace: false,
        nameTemplate: { template: '{{slug}}', randomValues: new Map(), dateTimeParts: {} },
      };

      const draft = /** @type {any} */ ({ files: { 'blob:test': item } });

      vi.mocked(getSlugs).mockReturnValue({
        defaultLocaleSlug: 'my-post',
        localizedSlugs: undefined,
        canonicalSlug: undefined,
      });

      expect(getUnsavedFileName({ draft, blobURL: 'blob:test' })).toBe('filled.png');
      expect(getPendingFileName).toHaveBeenCalledWith({
        draft,
        item,
        defaultLocaleSlug: 'my-post',
      });
    });
  });

  describe('isAssetSavedElsewhere', () => {
    const globalFolder = createMockAssetFolder({ internalPath: 'static/uploads' });

    const datedFolder = createMockAssetFolder({
      internalPath: 'static/uploads/{{year}}/{{month}}',
      hasTemplateTags: true,
    });

    it('should tell if an unsaved asset goes to a folder with template tags listed elsewhere', () => {
      /** @type {any} */
      const asset = { unsaved: true, folder: datedFolder };

      expect(isAssetSavedElsewhere({ asset, folder: globalFolder })).toBe(true);
      expect(isAssetSavedElsewhere({ asset, folder: datedFolder })).toBe(false);
      expect(isAssetSavedElsewhere({ asset, folder: undefined })).toBe(true);

      /** @type {any[]} */
      const others = [
        // A saved asset
        { ...asset, unsaved: false },
        // One saved right here
        { unsaved: true, folder: globalFolder },
        // One without a folder
        { unsaved: true },
      ];

      others.forEach((other) => {
        expect(isAssetSavedElsewhere({ asset: other, folder: globalFolder })).toBe(false);
      });
    });
  });

  describe('getResolvedFolderPublicPath', () => {
    it('should return the public path of a folder with template tags resolved', () => {
      /** @type {any} */
      const draft = { files: {} };

      /** @type {any} */
      const folder = {
        entryRelative: false,
        internalPath: 'static/uploads/{{year}}/{{month}}',
        publicPath: '/uploads/{{year}}/{{month}}',
        hasTemplateTags: true,
      };

      vi.mocked(getSlugs).mockReturnValue({
        defaultLocaleSlug: 'spring',
        localizedSlugs: undefined,
        canonicalSlug: undefined,
      });

      vi.mocked(getAssetFolderPaths).mockReturnValue({
        resolvedInternalPath: 'static/uploads/2026/12',
        resolvedPublicPath: '/uploads/2026/12',
      });

      expect(getResolvedFolderPublicPath({ draft, folder })).toBe('/uploads/2026/12');
      expect(getAssetFolderPaths).toHaveBeenCalledWith({
        draft,
        defaultLocaleSlug: 'spring',
        folder,
      });
    });

    it('should return the public path as is when it has no template tags', () => {
      /** @type {any} */
      const draft = { files: {} };

      expect(
        getResolvedFolderPublicPath({
          draft,
          folder: /** @type {any} */ ({ entryRelative: false, publicPath: '/images' }),
        }),
      ).toBe('/images');
      expect(getResolvedFolderPublicPath({ draft, folder: undefined })).toBe('');
      expect(getSlugs).not.toHaveBeenCalled();
    });
  });

  describe('getUnsavedFileDisplayPath', () => {
    /**
     * Create a mock entry draft holding a single unsaved file.
     * @param {any} folder Target asset folder information.
     * @returns {any} Mock draft.
     */
    const createDraft = (folder) => ({
      files: { 'blob:test': { file: new File([], 'photo.png'), folder, replace: false } },
    });

    it('should prepend the public path as is when it has no template tags', () => {
      const result = getUnsavedFileDisplayPath({
        draft: createDraft({ entryRelative: false, publicPath: '/images/uploads' }),
        blobURL: 'blob:test',
        fileName: 'photo.png',
      });

      expect(result).toBe('/images/uploads/photo.png');
      expect(getSlugs).not.toHaveBeenCalled();
    });

    it('should include the subfolder the file was picked for', () => {
      /** @type {any} */
      const draft = {
        files: {
          'blob:test': {
            file: new File([], 'photo.png'),
            folder: { entryRelative: false, publicPath: '/images' },
            subfolderPath: '2024/summer',
            replace: false,
          },
        },
      };

      expect(
        getUnsavedFileDisplayPath({ draft, blobURL: 'blob:test', fileName: 'photo.png' }),
      ).toBe('/images/2024/summer/photo.png');
    });

    it('should return the file name only when the public path is empty', () => {
      const result = getUnsavedFileDisplayPath({
        draft: createDraft({ entryRelative: false, publicPath: '' }),
        blobURL: 'blob:test',
        fileName: 'photo.png',
      });

      expect(result).toBe('photo.png');
    });

    it('should return the file name only when the target folder is unknown', () => {
      const result = getUnsavedFileDisplayPath({
        draft: createDraft(undefined),
        blobURL: 'blob:unknown',
        fileName: 'photo.png',
      });

      expect(result).toBe('photo.png');
      expect(getSlugs).not.toHaveBeenCalled();
    });

    it('should resolve template tags in the public path with the draft content', () => {
      const draft = createDraft({
        entryRelative: false,
        internalPath: 'static/images/{{slug}}',
        publicPath: '/images/{{slug}}',
        hasTemplateTags: true,
      });

      vi.mocked(getSlugs).mockReturnValue({
        defaultLocaleSlug: 'my-post',
        localizedSlugs: undefined,
        canonicalSlug: undefined,
      });

      vi.mocked(getAssetFolderPaths).mockReturnValue({
        resolvedInternalPath: 'static/images/my-post',
        resolvedPublicPath: '/images/my-post',
      });

      const result = getUnsavedFileDisplayPath({
        draft,
        blobURL: 'blob:test',
        fileName: 'photo.png',
      });

      expect(result).toBe('/images/my-post/photo.png');

      expect(getAssetFolderPaths).toHaveBeenCalledWith({
        draft,
        defaultLocaleSlug: 'my-post',
        folder: draft.files['blob:test'].folder,
      });
    });

    it('should resolve an entry-relative public path', () => {
      vi.mocked(getSlugs).mockReturnValue({
        defaultLocaleSlug: 'my-post',
        localizedSlugs: undefined,
        canonicalSlug: undefined,
      });

      vi.mocked(getAssetFolderPaths).mockReturnValue({
        resolvedInternalPath: 'src/content/blog/my-post',
        resolvedPublicPath: '.',
      });

      const result = getUnsavedFileDisplayPath({
        draft: createDraft({ entryRelative: true, publicPath: '.' }),
        blobURL: 'blob:test',
        fileName: 'photo.png',
      });

      expect(result).toBe('./photo.png');
    });

    it('should remove empty path segments left by an unresolved template tag', () => {
      vi.mocked(getSlugs).mockReturnValue({
        defaultLocaleSlug: '',
        localizedSlugs: undefined,
        canonicalSlug: undefined,
      });

      vi.mocked(getAssetFolderPaths).mockReturnValue({
        resolvedInternalPath: 'static/images/',
        resolvedPublicPath: '/images//',
      });

      const result = getUnsavedFileDisplayPath({
        draft: createDraft({
          entryRelative: false,
          publicPath: '/images/{{slug}}',
          hasTemplateTags: true,
        }),
        blobURL: 'blob:test',
        fileName: 'photo.png',
      });

      expect(result).toBe('/images/photo.png');
    });
  });

  describe('getFileDisplayPath', () => {
    /** @type {any} */
    const draft = {
      files: {
        'blob:test': {
          file: new File([], 'photo.png'),
          folder: { entryRelative: false, publicPath: '/images/uploads' },
        },
      },
    };

    it('should return an empty string for an empty value', () => {
      expect(getFileDisplayPath({ draft, value: '' })).toBe('');
      expect(getFileDisplayPath({ draft, value: /** @type {any} */ (123) })).toBe('');
    });

    it('should return the path an unsaved file will be stored at, with the name decoded', () => {
      expect(
        getFileDisplayPath({ draft, value: 'blob:test', unsavedFileName: 'my%20photo.png' }),
      ).toBe('/images/uploads/my photo.png');
    });

    it('should return an empty string for a blob URL not referring to an unsaved file', () => {
      expect(getFileDisplayPath({ draft, value: 'blob:test' })).toBe('');
    });

    it('should return a decoded path as is', () => {
      expect(getFileDisplayPath({ draft, value: '/images/my%20photo.png' })).toBe(
        '/images/my photo.png',
      );
    });

    it('should not throw on a path or file name with a literal `%` sign', () => {
      expect(getFileDisplayPath({ draft, value: '/images/50%off%20sale.jpg' })).toBe(
        '/images/50%off sale.jpg',
      );
      expect(getFileDisplayPath({ draft, value: 'blob:test', unsavedFileName: '50%off.png' })).toBe(
        '/images/uploads/50%off.png',
      );
    });

    it('should return a URL without a query string as is', () => {
      expect(getFileDisplayPath({ draft, value: 'https://example.com/photo.png' })).toBe(
        'https://example.com/photo.png',
      );
    });

    it('should truncate the query string of a URL', () => {
      expect(
        getFileDisplayPath({ draft, value: 'https://images.unsplash.com/photo-1?w=800&q=80' }),
      ).toBe('https://images.unsplash.com/photo-1…');
    });
  });

  describe('isAssetInSelectedFolder', () => {
    /** @type {import('$lib/types/private').AssetFolderInfo} */
    const folder = createMockAssetFolder({
      collectionName: 'posts',
      internalPath: 'content/posts/images',
      publicPath: '/images',
    });

    /** @type {import('$lib/types/private').Asset} */
    const asset = {
      path: 'content/posts/images/photo.jpg',
      name: 'photo.jpg',
      kind: 'image',
      size: 1024,
      text: '',
      sha: 'abc123',
      folder: createMockAssetFolder({
        collectionName: 'posts',
        internalPath: 'content/posts/images',
        publicPath: '/images',
      }),
    };

    it('should return true for any asset in a root folder when the target folder is the root', () => {
      const rootFolder = { ...folder, internalPath: '' };

      expect(
        isAssetInSelectedFolder({
          asset: { ...asset, folder: rootFolder },
          folder: rootFolder,
          folderPath: '',
        }),
      ).toBe(true);
    });

    describe('with an asset filed under a folder with template tags', () => {
      const globalFolder = createMockAssetFolder({
        internalPath: 'static/uploads',
        publicPath: '/uploads',
      });

      const templateFolder = createMockAssetFolder({
        collectionName: 'posts',
        internalPath: 'static/uploads/{{year}}/{{month}}',
        publicPath: '/uploads/{{year}}/{{month}}',
        hasTemplateTags: true,
      });

      const datedAsset = {
        ...asset,
        path: 'static/uploads/2025/03/photo.jpg',
        folder: templateFolder,
      };

      it('should list it in a folder it is stored below', () => {
        expect(
          isAssetInSelectedFolder({
            asset: datedAsset,
            folder: globalFolder,
            folderPath: 'static/uploads',
          }),
        ).toBe(true);
      });

      it('should not list it in a folder it is not stored below', () => {
        expect(
          isAssetInSelectedFolder({
            asset: datedAsset,
            folder: { ...globalFolder, internalPath: 'static/images' },
            folderPath: 'static/images',
          }),
        ).toBe(false);
      });

      it('should not list it in another folder with template tags', () => {
        expect(
          isAssetInSelectedFolder({
            asset: datedAsset,
            folder: { ...templateFolder, internalPath: 'static/{{slug}}' },
            folderPath: 'static/uploads',
          }),
        ).toBe(false);
      });
    });

    describe('returns false for mismatching folder info', () => {
      it('should return false when folder is undefined', () => {
        expect(
          isAssetInSelectedFolder({ asset, folder: undefined, folderPath: 'content/posts/images' }),
        ).toBe(false);
      });

      it('should return false when asset folder internalPath differs', () => {
        const differentFolder = { ...folder, internalPath: 'static/uploads' };

        expect(
          isAssetInSelectedFolder({
            asset,
            folder: differentFolder,
            folderPath: 'static/uploads',
          }),
        ).toBe(false);
      });

      it('should return false when only the asset folder is entry-relative', () => {
        const relativeAsset = { ...asset, folder: { ...asset.folder, entryRelative: true } };

        expect(
          isAssetInSelectedFolder({
            asset: relativeAsset,
            folder,
            folderPath: 'content/posts/images',
          }),
        ).toBe(false);
      });
    });

    describe('when folder is not entry-relative', () => {
      it('should return true when asset path exactly matches folderPath', () => {
        expect(
          isAssetInSelectedFolder({
            asset,
            folder,
            folderPath: 'content/posts/images/photo.jpg',
          }),
        ).toBe(true);
      });

      it('should return true when asset path with /- suffix matches folderPath (unresolved template)', () => {
        const assetAtRoot = { ...asset, path: 'content/posts/images' };

        expect(
          isAssetInSelectedFolder({
            asset: assetAtRoot,
            folder,
            folderPath: 'content/posts/images/-',
          }),
        ).toBe(true);
      });

      it('should return true when asset path is a subdirectory of folderPath', () => {
        expect(
          isAssetInSelectedFolder({
            asset,
            folder,
            folderPath: 'content/posts/images',
          }),
        ).toBe(true);
      });

      it('should return false when folderPath is undefined', () => {
        expect(isAssetInSelectedFolder({ asset, folder, folderPath: undefined })).toBe(false);
      });

      it('should return false when asset path does not match folderPath', () => {
        expect(
          isAssetInSelectedFolder({
            asset,
            folder,
            folderPath: 'static/uploads',
          }),
        ).toBe(false);
      });
    });

    describe('when folder is entry-relative', () => {
      const relativeFolder = { ...folder, entryRelative: true };

      const relativeAsset = {
        ...asset,
        path: 'content/posts/my-post/photo.jpg',
        folder: { ...asset.folder, entryRelative: true },
      };

      it('should return true when asset dirname exactly matches folderPath', () => {
        vi.mocked(getPathInfo).mockReturnValue(
          /** @type {any} */ ({ dirname: 'content/posts/my-post' }),
        );

        expect(
          isAssetInSelectedFolder({
            asset: relativeAsset,
            folder: relativeFolder,
            folderPath: 'content/posts/my-post',
          }),
        ).toBe(true);
      });

      it('should return true when asset dirname is a subdirectory of folderPath', () => {
        vi.mocked(getPathInfo).mockReturnValue(
          /** @type {any} */ ({ dirname: 'content/posts/my-post/images' }),
        );

        expect(
          isAssetInSelectedFolder({
            asset: relativeAsset,
            folder: relativeFolder,
            folderPath: 'content/posts/my-post',
          }),
        ).toBe(true);
      });

      it('should return false for an asset at the root when the target folder is not', () => {
        vi.mocked(getPathInfo).mockReturnValue(/** @type {any} */ ({ dirname: undefined }));

        expect(
          isAssetInSelectedFolder({
            asset: relativeAsset,
            folder: relativeFolder,
            folderPath: 'content/posts/my-post',
          }),
        ).toBe(false);
      });

      it('should return true for an asset at the root when the target folder is the root', () => {
        vi.mocked(getPathInfo).mockReturnValue(/** @type {any} */ ({ dirname: undefined }));

        expect(
          isAssetInSelectedFolder({ asset: relativeAsset, folder: relativeFolder, folderPath: '' }),
        ).toBe(true);
      });

      it('should return true for any asset when the target folder is the root', () => {
        vi.mocked(getPathInfo).mockReturnValue(/** @type {any} */ ({ dirname: 'images/2024' }));

        expect(
          isAssetInSelectedFolder({ asset: relativeAsset, folder: relativeFolder, folderPath: '' }),
        ).toBe(true);
      });

      it('should return false when dirname does not match folderPath', () => {
        vi.mocked(getPathInfo).mockReturnValue(
          /** @type {any} */ ({ dirname: 'content/other/post' }),
        );

        expect(
          isAssetInSelectedFolder({
            asset: relativeAsset,
            folder: relativeFolder,
            folderPath: 'content/posts/my-post',
          }),
        ).toBe(false);
      });

      it('should return false when folderPath is undefined', () => {
        vi.mocked(getPathInfo).mockReturnValue(
          /** @type {any} */ ({ dirname: 'content/posts/my-post' }),
        );

        expect(
          isAssetInSelectedFolder({
            asset: relativeAsset,
            folder: relativeFolder,
            folderPath: undefined,
          }),
        ).toBe(false);
      });
    });

    describe('when folder is in an editor component outside any collection', () => {
      // A relative `media_folder` in a component registered with `CMS.registerEditorComponent()`
      // has no base folder, while the asset next to the entry is filed under another folder
      /** @type {import('$lib/types/private').AssetFolderInfo} */
      const componentFolder = {
        collectionName: undefined,
        componentName: 'figure',
        typedKeyPath: 'image',
        internalPath: '',
        internalSubPath: 'medias',
        publicPath: 'medias',
        entryRelative: true,
        hasTemplateTags: false,
      };

      const entryAsset = {
        ...asset,
        path: 'content/posts/my-post/medias/photo.jpg',
        folder: { ...asset.folder, internalPath: 'content/posts', entryRelative: true },
      };

      it('should return true when asset dirname matches folderPath', () => {
        vi.mocked(getPathInfo).mockReturnValue(
          /** @type {any} */ ({ dirname: 'content/posts/my-post/medias' }),
        );

        expect(
          isAssetInSelectedFolder({
            asset: entryAsset,
            folder: componentFolder,
            folderPath: 'content/posts/my-post/medias',
          }),
        ).toBe(true);
      });

      it('should return false when asset dirname is in another entry', () => {
        vi.mocked(getPathInfo).mockReturnValue(
          /** @type {any} */ ({ dirname: 'content/posts/other-post/medias' }),
        );

        expect(
          isAssetInSelectedFolder({
            asset: { ...entryAsset, path: 'content/posts/other-post/medias/photo.jpg' },
            folder: componentFolder,
            folderPath: 'content/posts/my-post/medias',
          }),
        ).toBe(false);
      });

      it('should return true when the asset is filed under an enclosing global folder', () => {
        vi.mocked(getPathInfo).mockReturnValue(
          /** @type {any} */ ({ dirname: 'content/posts/my-post/medias' }),
        );

        expect(
          isAssetInSelectedFolder({
            asset: { ...entryAsset, folder: { ...asset.folder, internalPath: 'content' } },
            folder: componentFolder,
            folderPath: 'content/posts/my-post/medias',
          }),
        ).toBe(true);
      });
    });
  });

  describe('listAssets', () => {
    /** @type {import('$lib/types/private').AssetFolderInfo} */
    const folder = createMockAssetFolder({
      collectionName: 'posts',
      internalPath: 'content/posts/images',
      publicPath: '/images',
    });

    /**
     * Create a minimal asset in the shared folder.
     * @param {string} name Asset file name.
     * @param {import('$lib/types/private').AssetKind} [kind] Asset kind.
     * @returns {import('$lib/types/private').Asset} Asset.
     */
    const makeAsset = (name, kind = 'image') => ({
      path: `content/posts/images/${name}`,
      name,
      kind,
      size: 100,
      text: '',
      sha: 'abc',
      folder,
    });

    beforeEach(() => {
      allAssets.current = [];
      // `listAssets` resolves unsaved asset paths, which needs the real path parser
      vi.mocked(getPathInfo).mockImplementation(getActualPathInfo);
      vi.mocked(isValidFileType).mockImplementation(isActualValidFileType);
    });

    it('should return empty array when there are no assets', () => {
      const result = listAssets({
        kind: undefined,
        folder,
        folderPath: 'content/posts/images',
        unsavedAssets: [],
      });

      expect(result).toEqual([]);
    });

    it('should leave out the assets of a contributor’s pull request', () => {
      allAssets.current = [
        { ...makeAsset('own.jpg'), workflow: { branch: 'cms/posts/hello' } },
        { ...makeAsset('fork.jpg'), workflow: { branch: 'alice/website:cms/posts/hello' } },
      ];

      const result = listAssets({
        kind: undefined,
        folder,
        folderPath: 'content/posts/images',
        unsavedAssets: [],
      });

      expect(result.map(({ name }) => name)).toEqual(['own.jpg']);
    });

    it('should leave out the files whose deletion is waiting for review', () => {
      assetRequests.current = /** @type {any[]} */ ([
        {
          branch: 'cms/=assets/bbbb2222',
          files: [{ path: 'content/posts/images/gone.jpg', deleted: true }],
        },
      ]);
      allAssets.current = [makeAsset('kept.jpg'), makeAsset('gone.jpg')];

      const result = listAssets({
        kind: undefined,
        folder,
        folderPath: 'content/posts/images',
        unsavedAssets: [],
      });

      assetRequests.current = [];

      expect(result.map(({ name }) => name)).toEqual(['kept.jpg']);
    });

    it('should leave out the files waiting for review', () => {
      allAssets.current = [
        { ...makeAsset('own.jpg'), workflow: { branch: 'cms/posts/hello' } },
        { ...makeAsset('pending.jpg'), workflow: { branch: 'cms/=assets/aaaa1111' } },
      ];

      const result = listAssets({
        kind: undefined,
        folder,
        folderPath: 'content/posts/images',
        unsavedAssets: [],
      });

      expect(result.map(({ name }) => name)).toEqual(['own.jpg']);
    });

    it('should not rename or hide an asset after a file saved to a folder with template tags', () => {
      allAssets.current = [makeAsset('photo.jpg'), makeAsset('logo.png')];

      const datedFolder = createMockAssetFolder({
        collectionName: 'posts',
        internalPath: 'content/posts/images/{{year}}/{{month}}',
        publicPath: '/images/{{year}}/{{month}}',
        hasTemplateTags: true,
      });

      /**
       * Create an unsaved asset listed at the folder root.
       * @param {string} name File name.
       * @param {import('$lib/types/private').AssetFolderInfo} assetFolder Folder it’s saved to.
       * @param {boolean} [replace] Whether it replaces an asset of the same name.
       * @returns {import('$lib/types/private').Asset} Asset.
       */
      const makeUnsavedAsset = (name, assetFolder, replace = false) => ({
        ...makeAsset(name),
        folder: assetFolder,
        unsaved: true,
        replace,
        blobURL: `blob:${name}-${assetFolder.internalPath}`,
      });

      const result = listAssets({
        kind: undefined,
        folder,
        folderPath: 'content/posts/images',
        unsavedAssets: [
          makeUnsavedAsset('photo.jpg', datedFolder),
          makeUnsavedAsset('logo.png', datedFolder, true),
          // A file saved right here is still renamed
          makeUnsavedAsset('photo.jpg', folder),
        ],
      });

      expect(result.map(({ path, unsaved }) => [path, !!unsaved])).toEqual([
        ['content/posts/images/logo.png', true],
        ['content/posts/images/photo-1.jpg', true],
        ['content/posts/images/photo.jpg', true],
        ['content/posts/images/logo.png', false],
        ['content/posts/images/photo.jpg', false],
      ]);
    });

    it('should include matching assets from the allAssets store', () => {
      allAssets.current = [makeAsset('photo.jpg')];

      const result = listAssets({
        kind: undefined,
        folder,
        folderPath: 'content/posts/images',
        unsavedAssets: [],
      });

      expect(result).toHaveLength(1);
      expect(result[0].name).toBe('photo.jpg');
    });

    it('should include matching unsaved assets', () => {
      const result = listAssets({
        kind: undefined,
        folder,
        folderPath: 'content/posts/images',
        unsavedAssets: [makeAsset('draft.jpg')],
      });

      expect(result).toHaveLength(1);
      expect(result[0].name).toBe('draft.jpg');
    });

    it('should combine allAssets and unsavedAssets', () => {
      allAssets.current = [makeAsset('saved.jpg')];

      const result = listAssets({
        kind: undefined,
        folder,
        folderPath: 'content/posts/images',
        unsavedAssets: [makeAsset('draft.jpg')],
      });

      expect(result).toHaveLength(2);
    });

    it('should filter by kind when kind is provided', () => {
      allAssets.current = [makeAsset('photo.jpg', 'image'), makeAsset('video.mp4', 'video')];

      const result = listAssets({
        kind: 'image',
        folder,
        folderPath: 'content/posts/images',
        unsavedAssets: [],
      });

      expect(result).toHaveLength(1);
      expect(result[0].name).toBe('photo.jpg');
    });

    it('should include all kinds when kind is undefined', () => {
      allAssets.current = [makeAsset('photo.jpg', 'image'), makeAsset('video.mp4', 'video')];

      const result = listAssets({
        kind: undefined,
        folder,
        folderPath: 'content/posts/images',
        unsavedAssets: [],
      });

      expect(result).toHaveLength(2);
    });

    it('should only include the assets of the accepted file types', () => {
      allAssets.current = [
        makeAsset('guide.PDF', 'document'),
        makeAsset('readme.txt', 'document'),
        // A scanned asset has a `type` that isn’t a MIME type
        /** @type {any} */ ({ ...makeAsset('sunset.png'), type: 'asset' }),
        makeAsset('logo.svg'),
      ];

      /**
       * List the asset names.
       * @param {string | undefined} accept Accepted file types.
       * @param {'image'} [kind] Asset kind.
       * @returns {string[]} Names.
       */
      const list = (accept, kind) =>
        listAssets({
          kind,
          accept,
          folder,
          folderPath: 'content/posts/images',
          unsavedAssets: [makeAsset('draft.png')],
        }).map(({ name }) => name);

      // Matched by extension in any case, or by the MIME type of the extension
      expect(list('.pdf, .txt')).toEqual(['guide.PDF', 'readme.txt']);
      expect(list('image/png', 'image')).toEqual(['draft.png', 'sunset.png']);
      expect(list('image/*')).toEqual(['draft.png', 'logo.svg', 'sunset.png']);
      expect(list(undefined)).toHaveLength(5);
    });

    it('should list the unchecked files whatever their kind and type', () => {
      const dropped = makeAsset('kite.png');
      const droppedText = makeAsset('notes.txt', 'document');
      const pending = makeAsset('draft.png');

      dropped.file = new File([''], 'kite.png');
      droppedText.file = new File([''], 'notes.txt');
      pending.file = new File([''], 'draft.png');

      const result = listAssets({
        kind: 'image',
        accept: 'image/webp',
        folder,
        folderPath: 'content/posts/images',
        unsavedAssets: [dropped, droppedText, pending],
        uncheckedFiles: [dropped.file, droppedText.file],
      });

      expect(result.map(({ name }) => name)).toEqual(['kite.png', 'notes.txt']);
    });

    it('should sort assets alphabetically by name', () => {
      allAssets.current = [makeAsset('c.jpg'), makeAsset('a.jpg'), makeAsset('b.jpg')];

      const result = listAssets({
        kind: undefined,
        folder,
        folderPath: 'content/posts/images',
        unsavedAssets: [],
      });

      expect(result.map((a) => a.name)).toEqual(['a.jpg', 'b.jpg', 'c.jpg']);
    });

    it('should place unsaved assets before saved assets regardless of name order', () => {
      allAssets.current = [makeAsset('alpha.jpg')];

      const unsaved = /** @type {any} */ ({ ...makeAsset('zeta.jpg'), unsaved: true });

      const result = listAssets({
        kind: undefined,
        folder,
        folderPath: 'content/posts/images',
        unsavedAssets: [unsaved],
      });

      expect(result[0].name).toBe('zeta.jpg');
      expect(result[1].name).toBe('alpha.jpg');
    });

    it('should exclude assets not in the selected folder', () => {
      /** @type {import('$lib/types/private').AssetFolderInfo} */
      const otherFolder = { ...folder, internalPath: 'static/uploads' };
      const inFolder = makeAsset('photo.jpg');
      const outOfFolder = { ...makeAsset('other.jpg'), folder: otherFolder };

      allAssets.current = [inFolder, outOfFolder];

      const result = listAssets({
        kind: undefined,
        folder,
        folderPath: 'content/posts/images',
        unsavedAssets: [],
      });

      expect(result).toHaveLength(1);
      expect(result[0].name).toBe('photo.jpg');
    });

    it('should return empty array when folder is undefined', () => {
      allAssets.current = [makeAsset('photo.jpg')];

      const result = listAssets({
        kind: undefined,
        folder: undefined,
        folderPath: 'content/posts/images',
        unsavedAssets: [],
      });

      expect(result).toEqual([]);
    });

    describe('duplicate paths', () => {
      /**
       * Create a minimal unsaved asset in the shared folder.
       * @param {string} name File name.
       * @param {object} [options] Options.
       * @param {boolean} [options.replace] Whether the file replaces an existing asset.
       * @param {string} [options.blobURL] Blob URL.
       * @returns {import('$lib/types/private').Asset} Asset.
       */
      const makeUnsavedAsset = (name, { replace = false, blobURL = 'blob:1' } = {}) => ({
        ...makeAsset(name),
        unsaved: true,
        replace,
        blobURL,
      });

      it('should rename an unsaved asset that collides with a saved asset', () => {
        allAssets.current = [makeAsset('photo.jpg')];

        const result = listAssets({
          kind: undefined,
          folder,
          folderPath: 'content/posts/images',
          unsavedAssets: [makeUnsavedAsset('photo.jpg')],
        });

        expect(result.map((a) => a.path)).toEqual([
          'content/posts/images/photo-1.jpg',
          'content/posts/images/photo.jpg',
        ]);
        expect(new Set(result.map((a) => a.path)).size).toBe(2);
      });

      it('should rename unsaved assets that collide with each other', () => {
        const result = listAssets({
          kind: undefined,
          folder,
          folderPath: 'content/posts/images',
          unsavedAssets: [
            makeUnsavedAsset('photo.jpg', { blobURL: 'blob:1' }),
            makeUnsavedAsset('photo.jpg', { blobURL: 'blob:2' }),
            makeUnsavedAsset('photo.jpg', { blobURL: 'blob:3' }),
          ],
        });

        expect(result.map((a) => a.name)).toEqual(['photo-1.jpg', 'photo-2.jpg', 'photo.jpg']);
        expect(new Set(result.map((a) => a.path)).size).toBe(3);
      });

      it('should keep the name of a replacing file and hide the asset it overwrites', () => {
        allAssets.current = [makeAsset('photo.jpg'), makeAsset('other.jpg')];

        const result = listAssets({
          kind: undefined,
          folder,
          folderPath: 'content/posts/images',
          unsavedAssets: [makeUnsavedAsset('photo.jpg', { replace: true })],
        });

        expect(result.map((a) => a.path)).toEqual([
          'content/posts/images/photo.jpg',
          'content/posts/images/other.jpg',
        ]);
        expect(result[0].unsaved).toBe(true);
      });

      it('should not rename an unsaved asset with a unique name', () => {
        allAssets.current = [makeAsset('photo.jpg')];

        const unsaved = makeUnsavedAsset('draft.jpg');

        const result = listAssets({
          kind: undefined,
          folder,
          folderPath: 'content/posts/images',
          unsavedAssets: [unsaved],
        });

        // The asset object is passed through untouched when its path doesn’t change
        expect(result[0]).toBe(unsaved);
      });

      it('should slugify unsaved file names when slugification is enabled', () => {
        const result = listAssets({
          kind: undefined,
          folder,
          folderPath: 'content/posts/images',
          unsavedAssets: [makeUnsavedAsset('My Photo.JPG')],
          slugificationEnabled: true,
        });

        expect(result[0].path).toBe('content/posts/images/my-photo.jpg');
      });
    });
  });

  describe('resolveUnsavedAssetPaths', () => {
    beforeEach(() => {
      vi.mocked(getPathInfo).mockImplementation(getActualPathInfo);
    });

    /**
     * Create a minimal asset.
     * @param {string} path File path.
     * @param {Partial<import('$lib/types/private').Asset>} [props] Extra properties.
     * @returns {import('$lib/types/private').Asset} Asset.
     */
    const makeAsset = (path, props = {}) =>
      /** @type {any} */ ({
        path,
        name: /** @type {string} */ (path.split('/').at(-1)),
        kind: 'image',
        size: 100,
        sha: 'abc',
        ...props,
      });

    it('should return the given arrays as is when there are no unsaved assets', () => {
      const savedAssets = [makeAsset('images/photo.jpg')];
      /** @type {import('$lib/types/private').Asset[]} */
      const unsavedAssets = [];

      const result = resolveUnsavedAssetPaths({
        savedAssets,
        unsavedAssets,
        slugificationEnabled: false,
      });

      expect(result.savedAssets).toBe(savedAssets);
      expect(result.unsavedAssets).toBe(unsavedAssets);
    });

    it('should handle assets at the repository root, which have no directory name', () => {
      const result = resolveUnsavedAssetPaths({
        savedAssets: [makeAsset('photo.jpg')],
        unsavedAssets: [makeAsset('photo.jpg', { unsaved: true })],
        slugificationEnabled: false,
      });

      expect(result.unsavedAssets[0].path).toBe('photo-1.jpg');
      expect(result.savedAssets.map((a) => a.path)).toEqual(['photo.jpg']);
    });

    it('should not rename against assets in a different directory', () => {
      const result = resolveUnsavedAssetPaths({
        savedAssets: [makeAsset('images/nested/photo.jpg')],
        unsavedAssets: [makeAsset('images/photo.jpg', { unsaved: true })],
        slugificationEnabled: false,
      });

      expect(result.unsavedAssets[0].path).toBe('images/photo.jpg');
    });

    it('should keep the saved assets untouched when nothing is replaced', () => {
      const savedAssets = [makeAsset('images/photo.jpg')];

      const result = resolveUnsavedAssetPaths({
        savedAssets,
        unsavedAssets: [makeAsset('images/draft.jpg', { unsaved: true })],
        slugificationEnabled: false,
      });

      expect(result.savedAssets).toBe(savedAssets);
    });
  });

  describe('findSameUnsavedAsset', () => {
    /** @type {import('$lib/types/private').AssetFolderInfo} */
    const folder = createMockAssetFolder({
      collectionName: 'posts',
      internalPath: 'content/posts/images',
      publicPath: '/images',
    });

    it('should return false when unsavedAssets is empty', () => {
      expect(findSameUnsavedAsset({ sha: 'abc123', folder, unsavedAssets: [] })).toBeUndefined();
    });

    it('should return false when asset has no file', () => {
      const asset = /** @type {any} */ ({ file: undefined, sha: 'abc123', folder });

      expect(
        findSameUnsavedAsset({ sha: 'abc123', folder, unsavedAssets: [asset] }),
      ).toBeUndefined();
    });

    it('should return false when asset folder does not match', () => {
      const file = new File(['data'], 'photo.jpg');
      const assetFolder = { ...folder, internalPath: 'other' };
      const asset = /** @type {any} */ ({ file, sha: 'abc123', folder: assetFolder });

      expect(
        findSameUnsavedAsset({ sha: 'abc123', folder, unsavedAssets: [asset] }),
      ).toBeUndefined();
    });

    it('should return true for another folder with the same path', () => {
      const file = new File(['data'], 'photo.jpg');
      const assetFolder = { ...folder, collectionName: 'pages' };
      const asset = /** @type {any} */ ({ file, sha: 'abc123', folder: assetFolder });

      expect(findSameUnsavedAsset({ sha: 'abc123', folder, unsavedAssets: [asset] })).toBe(asset);
    });

    it('should tell a folder apart from none', () => {
      const file = new File(['data'], 'photo.jpg');
      const asset = /** @type {any} */ ({ file, sha: 'abc123', folder });
      const folderless = /** @type {any} */ ({ file, sha: 'abc123', folder: undefined });

      expect(
        findSameUnsavedAsset({ sha: 'abc123', folder: undefined, unsavedAssets: [asset] }),
      ).toBeUndefined();
      expect(
        findSameUnsavedAsset({ sha: 'abc123', folder, unsavedAssets: [folderless] }),
      ).toBeUndefined();
      expect(
        findSameUnsavedAsset({ sha: 'abc123', folder: undefined, unsavedAssets: [folderless] }),
      ).toBe(folderless);
    });

    it('should return false when hash does not match', () => {
      const file = new File(['data'], 'photo.jpg');
      const asset = /** @type {any} */ ({ file, sha: 'different-hash', folder });

      expect(
        findSameUnsavedAsset({ sha: 'abc123', folder, unsavedAssets: [asset] }),
      ).toBeUndefined();
    });

    it('should return true when hash and folder both match', () => {
      const file = new File(['data'], 'photo.jpg');
      const asset = /** @type {any} */ ({ file, sha: 'abc123', folder });

      expect(findSameUnsavedAsset({ sha: 'abc123', folder, unsavedAssets: [asset] })).toBe(asset);
    });

    it('should return true when at least one asset matches among multiple', () => {
      const assets = /** @type {any[]} */ ([
        { file: new File(['data1'], 'photo1.jpg'), sha: 'no-match', folder },
        { file: new File(['data2'], 'photo2.jpg'), sha: 'abc123', folder },
      ]);

      expect(findSameUnsavedAsset({ sha: 'abc123', folder, unsavedAssets: assets })).toBe(
        assets[1],
      );
    });

    it('should compare the stored hash without reading the file', () => {
      const file = new File(['data'], 'photo.jpg');
      const asset = /** @type {any} */ ({ file, sha: 'abc123', folder });

      expect(findSameUnsavedAsset({ sha: 'abc123', folder, unsavedAssets: [asset] })).toBe(asset);
      expect(getHash).not.toHaveBeenCalled();
    });
  });
});
