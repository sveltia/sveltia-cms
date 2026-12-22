import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { customComponentRegistry } from '$lib/services/api/registries';
import { lockedBranch } from '$lib/services/backends/branch-access';
import { cmsConfig } from '$lib/services/config/state';
import { user } from '$lib/services/user/account.svelte';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { createMockAssetFolder } from '$lib/test/factories';

import {
  allAssetFolders,
  assetsLocked,
  canCreateAsset,
  externalAssetsLocked,
  getAssetFolder,
  getAssetFolderKey,
  getAssetFoldersByPath,
  globalAssetFolder,
  hasReadonlyAsset,
  selectedAssetFolder,
  targetAssetFolder,
} from './folders';

// Mock dependencies
vi.mock('@sveltia/utils/file');

describe('assets/folders', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Reset stores
    allAssetFolders.current = [];
    selectedAssetFolder.current = undefined;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('stores', () => {
    it('should initialize allAssetFolders as empty array', () => {
      expect(allAssetFolders.current).toEqual([]);
    });

    it('should initialize selectedAssetFolder as undefined', () => {
      expect(selectedAssetFolder.current).toBeUndefined();
    });
  });

  describe('globalAssetFolder', () => {
    it('should find the global asset folder', () => {
      const mockFolders = [
        createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content/posts/images',
          publicPath: '/images',
        }),
        createMockAssetFolder(),
        createMockAssetFolder({ internalPath: undefined, publicPath: undefined }),
      ];

      allAssetFolders.current = mockFolders;

      const result = globalAssetFolder.current;

      expect(result).toEqual(mockFolders[1]);
    });

    it('should not take a custom editor component’s folder for the global folder', () => {
      const mockFolders = [
        createMockAssetFolder({ internalPath: undefined, publicPath: undefined }),
        // Without the global `media_folder` option, there is no global folder, but a field-level
        // folder in a custom editor component doesn’t belong to a collection either
        {
          collectionName: undefined,
          fileName: undefined,
          componentName: 'custom-component',
          typedKeyPath: 'image',
          isIndexFile: false,
          internalPath: 'uploads/custom',
          publicPath: '/custom',
          entryRelative: false,
          hasTemplateTags: false,
        },
        createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content/posts/images',
          publicPath: '/images',
        }),
      ];

      allAssetFolders.current = mockFolders;

      expect(globalAssetFolder.current).toBeUndefined();

      // It’s found after the component’s folder too
      const globalFolder = createMockAssetFolder();

      allAssetFolders.current = [mockFolders[0], mockFolders[1], globalFolder];

      expect(globalAssetFolder.current).toEqual(globalFolder);
    });

    it('should handle case when no global folder exists', () => {
      const mockFolders = [
        createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content/posts/images',
          publicPath: '/images',
        }),
      ];

      allAssetFolders.current = mockFolders;

      const result = globalAssetFolder.current;

      expect(result).toBeUndefined();
    });
  });

  describe('targetAssetFolder', () => {
    it('should return selected folder when it has internalPath', () => {
      const globalFolder = createMockAssetFolder();

      const selectedFolder = createMockAssetFolder({
        collectionName: 'posts',
        internalPath: 'content/posts/images',
        publicPath: '/images',
      });

      allAssetFolders.current = [globalFolder, selectedFolder];
      selectedAssetFolder.current = selectedFolder;

      const result = targetAssetFolder.current;

      expect(result).toEqual(selectedFolder);
    });

    it('should return global folder when selected folder has no internalPath', () => {
      const globalFolder = createMockAssetFolder();

      const selectedFolder = createMockAssetFolder({
        internalPath: undefined,
        publicPath: undefined,
      });

      allAssetFolders.current = [globalFolder, selectedFolder];
      selectedAssetFolder.current = selectedFolder;

      const result = targetAssetFolder.current;

      expect(result).toEqual(globalFolder);
    });

    it('should return global folder when no folder is selected', () => {
      const globalFolder = createMockAssetFolder();

      allAssetFolders.current = [globalFolder];
      selectedAssetFolder.current = undefined;

      const result = targetAssetFolder.current;

      expect(result).toEqual(globalFolder);
    });
  });

  describe('getAssetFolder', () => {
    beforeEach(() => {
      const mockFolders = [
        {
          collectionName: 'posts',
          fileName: undefined,
          typedKeyPath: undefined,
          isIndexFile: false,
          internalPath: 'content/posts/images',
          publicPath: '/images',
          entryRelative: false,
          hasTemplateTags: false,
        },
        {
          collectionName: 'posts',
          fileName: 'about.md',
          typedKeyPath: undefined,
          isIndexFile: false,
          internalPath: 'content/posts/about/images',
          publicPath: '/about/images',
          entryRelative: false,
          hasTemplateTags: false,
        },
        {
          collectionName: 'posts',
          fileName: undefined,
          typedKeyPath: 'gallery',
          isIndexFile: false,
          internalPath: 'content/posts/gallery',
          publicPath: '/gallery',
          entryRelative: false,
          hasTemplateTags: false,
        },
      ];

      allAssetFolders.current = mockFolders;
    });

    it('should find folder by collection name only', () => {
      const result = getAssetFolder({
        collectionName: 'posts',
        fileName: undefined,
      });

      expect(result).toEqual({
        collectionName: 'posts',
        fileName: undefined,
        typedKeyPath: undefined,
        isIndexFile: false,
        internalPath: 'content/posts/images',
        publicPath: '/images',
        entryRelative: false,
        hasTemplateTags: false,
      });
    });

    it('should find folder by collection name and file name', () => {
      const result = getAssetFolder({
        collectionName: 'posts',
        fileName: 'about.md',
      });

      expect(result).toEqual({
        collectionName: 'posts',
        fileName: 'about.md',
        typedKeyPath: undefined,
        isIndexFile: false,
        internalPath: 'content/posts/about/images',
        publicPath: '/about/images',
        entryRelative: false,
        hasTemplateTags: false,
      });
    });

    it('should find folder by collection name and typed key path', () => {
      const result = getAssetFolder({
        collectionName: 'posts',
        typedKeyPath: 'gallery',
      });

      expect(result).toEqual({
        collectionName: 'posts',
        fileName: undefined,
        typedKeyPath: 'gallery',
        isIndexFile: false,
        internalPath: 'content/posts/gallery',
        publicPath: '/gallery',
        entryRelative: false,
        hasTemplateTags: false,
      });
    });

    it('should match a field-level folder by component name', () => {
      const mockFolders = [
        {
          collectionName: 'posts',
          fileName: undefined,
          componentName: 'custom-editor',
          typedKeyPath: undefined,
          isIndexFile: false,
          internalPath: 'content/posts/custom-editor',
          publicPath: '/custom-editor',
          entryRelative: false,
          hasTemplateTags: false,
        },
        {
          collectionName: 'posts',
          fileName: undefined,
          componentName: undefined,
          typedKeyPath: undefined,
          isIndexFile: false,
          internalPath: 'content/posts/images',
          publicPath: '/images',
          entryRelative: false,
          hasTemplateTags: false,
        },
      ];

      allAssetFolders.current = mockFolders;
      customComponentRegistry.set('custom-editor', /** @type {any} */ ({ fields: [] }));

      try {
        const result = getAssetFolder({
          componentName: 'custom-editor',
        });

        expect(result).toEqual(mockFolders[0]);
        // The fields within a custom component get the prefixed component ID
        expect(getAssetFolder({ componentName: 'x-custom-editor' })).toEqual(mockFolders[0]);
        // An unknown component doesn’t match
        expect(getAssetFolder({ componentName: 'x-unknown' })).toBeUndefined();
      } finally {
        customComponentRegistry.delete('custom-editor');
      }
    });

    it('should match the collection when the component name and index file flag are undefined', () => {
      const pagesFolder = {
        collectionName: 'pages',
        fileName: undefined,
        typedKeyPath: 'gallery',
        isIndexFile: false,
        internalPath: 'content/pages/gallery',
        publicPath: '/pages/gallery',
        entryRelative: false,
        hasTemplateTags: false,
      };

      allAssetFolders.current = [...allAssetFolders.current, pagesFolder];

      // `getAssetLibraryFolderMap()` passes every key, with or without a value
      const cond = { componentName: undefined, typedKeyPath: 'gallery', isIndexFile: undefined };

      expect(getAssetFolder({ ...cond, collectionName: 'pages' })).toEqual(pagesFolder);
      expect(getAssetFolder({ ...cond, collectionName: 'posts' })?.collectionName).toBe('posts');
      expect(getAssetFolder({ ...cond, collectionName: 'blog' })).toBeUndefined();
    });

    it('should normalize typed key paths before matching', () => {
      const mockFolders = [
        {
          collectionName: 'posts',
          fileName: undefined,
          typedKeyPath: 'content',
          isIndexFile: false,
          internalPath: 'content/posts/hero',
          publicPath: '/hero',
          entryRelative: false,
          hasTemplateTags: false,
        },
      ];

      allAssetFolders.current = mockFolders;

      const result = getAssetFolder({
        collectionName: 'posts',
        typedKeyPath: 'body:c55:content',
      });

      expect(result).toEqual(mockFolders[0]);
    });

    it('should return undefined when no folder matches', () => {
      const result = getAssetFolder({
        collectionName: 'nonexistent',
        fileName: undefined,
      });

      expect(result).toBeUndefined();
    });

    it('should match folders with falsy isIndexFile when not provided in condition', () => {
      // When isIndexFile is not provided in the condition, it matches folders where
      // !folder.isIndexFile
      // The first folder has isIndexFile: false, so it should match
      const result = getAssetFolder({
        collectionName: 'posts',
        fileName: undefined,
      });

      expect(result?.isIndexFile).toBe(false);
      expect(result?.internalPath).toBe('content/posts/images');
    });

    it('should find folder by typed key path and isIndexFile when both provided', () => {
      const mockFolders = [
        {
          collectionName: 'posts',
          fileName: 'index.md',
          typedKeyPath: 'banner',
          isIndexFile: true,
          internalPath: 'content/posts/banner',
          publicPath: '/banner',
          entryRelative: false,
          hasTemplateTags: false,
        },
        {
          collectionName: 'posts',
          fileName: 'post-1.md',
          typedKeyPath: 'banner',
          isIndexFile: false,
          internalPath: 'content/posts/entry-banner',
          publicPath: '/entry-banner',
          entryRelative: false,
          hasTemplateTags: false,
        },
      ];

      allAssetFolders.current = mockFolders;

      const result = getAssetFolder({
        collectionName: 'posts',
        fileName: 'index.md',
        typedKeyPath: 'banner',
        isIndexFile: true,
      });

      expect(result).toEqual({
        collectionName: 'posts',
        fileName: 'index.md',
        typedKeyPath: 'banner',
        isIndexFile: true,
        internalPath: 'content/posts/banner',
        publicPath: '/banner',
        entryRelative: false,
        hasTemplateTags: false,
      });
    });

    it('should find folder by typed key path and non-index file', () => {
      const mockFolders = [
        {
          collectionName: 'posts',
          fileName: 'index.md',
          typedKeyPath: 'banner',
          isIndexFile: true,
          internalPath: 'content/posts/banner',
          publicPath: '/banner',
          entryRelative: false,
          hasTemplateTags: false,
        },
        {
          collectionName: 'posts',
          fileName: 'post-1.md',
          typedKeyPath: 'banner',
          isIndexFile: false,
          internalPath: 'content/posts/entry-banner',
          publicPath: '/entry-banner',
          entryRelative: false,
          hasTemplateTags: false,
        },
      ];

      allAssetFolders.current = mockFolders;

      const result = getAssetFolder({
        collectionName: 'posts',
        fileName: 'post-1.md',
        typedKeyPath: 'banner',
        isIndexFile: false,
      });

      expect(result).toEqual({
        collectionName: 'posts',
        fileName: 'post-1.md',
        typedKeyPath: 'banner',
        isIndexFile: false,
        internalPath: 'content/posts/entry-banner',
        publicPath: '/entry-banner',
        entryRelative: false,
        hasTemplateTags: false,
      });
    });

    it('should not match folder when typedKeyPath is omitted from condition but folder has one', () => {
      const mockFolders = [
        {
          collectionName: 'posts',
          fileName: undefined,
          typedKeyPath: undefined,
          isIndexFile: false,
          internalPath: 'content/posts/images',
          publicPath: '/images',
          entryRelative: false,
          hasTemplateTags: false,
        },
        {
          collectionName: 'posts',
          fileName: undefined,
          typedKeyPath: 'gallery',
          isIndexFile: false,
          internalPath: 'content/posts/gallery',
          publicPath: '/gallery',
          entryRelative: false,
          hasTemplateTags: false,
        },
      ];

      allAssetFolders.current = mockFolders;

      // When typedKeyPath is not provided in the condition, it matches folders where
      // !folder.typedKeyPath
      // So only the first folder with typedKeyPath: undefined matches
      const result = getAssetFolder({
        collectionName: 'posts',
        fileName: undefined,
      });

      expect(result?.typedKeyPath).toBeUndefined();
      expect(result?.internalPath).toBe('content/posts/images');
    });

    it('should not match folder when isIndexFile is true and isIndexFile is omitted from condition', () => {
      const mockFolders = [
        {
          collectionName: 'pages',
          fileName: 'index.md',
          typedKeyPath: undefined,
          isIndexFile: true,
          internalPath: 'pages/banner',
          publicPath: '/pages',
          entryRelative: false,
          hasTemplateTags: false,
        },
        {
          collectionName: 'pages',
          fileName: undefined,
          typedKeyPath: undefined,
          isIndexFile: false,
          internalPath: 'pages/images',
          publicPath: '/pages/images',
          entryRelative: false,
          hasTemplateTags: false,
        },
      ];

      allAssetFolders.current = mockFolders;

      // When isIndexFile is not provided in the condition, it matches folders where
      // !folder.isIndexFile
      // So only the second folder with isIndexFile: false matches
      const result = getAssetFolder({
        collectionName: 'pages',
        fileName: undefined,
      });

      expect(result?.isIndexFile).toBe(false);
      expect(result?.internalPath).toBe('pages/images');
    });
  });

  describe('getAssetFoldersByPath', () => {
    /** @type {import('vitest').MockedFunction<typeof import('@sveltia/utils/file').getPathInfo>} */
    let getPathInfoMock;

    beforeEach(async () => {
      const { getPathInfo } = await import('@sveltia/utils/file');

      getPathInfoMock = vi.mocked(getPathInfo);

      const mockFolders = [
        createMockAssetFolder(),
        createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content/posts/images',
          publicPath: '/posts/images',
        }),
        {
          collectionName: 'posts',
          internalPath: 'content/posts/{{slug}}',
          publicPath: '/posts',
          entryRelative: false,
          hasTemplateTags: true,
        },
        {
          collectionName: 'pages',
          internalPath: 'pages/assets',
          publicPath: '/pages',
          entryRelative: true,
          hasTemplateTags: false,
        },
      ];

      allAssetFolders.current = mockFolders;
    });

    it('should cache the matches per directory and mode until the folders are replaced', () => {
      getPathInfoMock.mockReturnValue({
        filename: 'image.jpg',
        basename: 'image.jpg',
        dirname: 'content/posts/images/2024',
      });

      const sub = getAssetFoldersByPath('content/posts/images/2024/image.jpg');

      expect(sub.map(({ internalPath }) => internalPath)).toContain('content/posts/images');
      // The exact-match lookup of the same directory isn’t served the subfolder matches
      expect(
        getAssetFoldersByPath('content/posts/images/2024/image.jpg', {
          matchSubFolders: false,
        }).map(({ internalPath }) => internalPath),
      ).not.toContain('content/posts/images');
      // A cached result is handed out as a new array
      expect(getAssetFoldersByPath('content/posts/images/2024/image.jpg')).toEqual(sub);
      expect(getAssetFoldersByPath('content/posts/images/2024/image.jpg')).not.toBe(sub);

      allAssetFolders.current = [];

      expect(getAssetFoldersByPath('content/posts/images/2024/image.jpg')).toEqual([]);
    });

    it('should find folders matching exact path', () => {
      getPathInfoMock.mockReturnValue({
        filename: 'image.jpg',
        basename: 'image.jpg',
        dirname: 'content/posts/images',
      });

      const result = getAssetFoldersByPath('content/posts/images/image.jpg');

      expect(result).toHaveLength(2);
      expect(result.map((f) => f.internalPath)).toContain('content/posts/images');
      expect(result.map((f) => f.internalPath)).toContain('content/posts/{{slug}}');
    });

    it('should find folders with template tags', () => {
      getPathInfoMock.mockReturnValue({
        filename: 'hero.jpg',
        basename: 'hero.jpg',
        dirname: 'content/posts/my-post',
      });

      const result = getAssetFoldersByPath('content/posts/my-post/hero.jpg');

      expect(result).toHaveLength(1);
      expect(result[0].internalPath).toBe('content/posts/{{slug}}');
    });

    it('should treat regex metacharacters in folder paths as literals', () => {
      allAssetFolders.current = [
        createMockAssetFolder({
          collectionName: 'posts',
          internalPath: '(a+)+',
          publicPath: '/assets',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'image.jpg',
        basename: 'image.jpg',
        dirname: '(a+)+',
      });

      expect(getAssetFoldersByPath('(a+)+/image.jpg')).toHaveLength(1);

      getPathInfoMock.mockReturnValue({
        filename: 'image.jpg',
        basename: 'image.jpg',
        dirname: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaA',
      });

      expect(getAssetFoldersByPath('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaA/image.jpg')).toEqual([]);
    });

    describe('with an entry-relative folder at the repository root', () => {
      /**
       * Register one entry-relative folder for a collection at the repository root.
       * @param {string} internalSubPath Media folder relative to the entries.
       * @param {string[]} [localeFolderNames] Locale folder names.
       */
      const setupFolder = (internalSubPath, localeFolderNames) => {
        allAssetFolders.current = [
          /** @type {any} */ ({
            collectionName: 'pages',
            internalPath: '',
            internalSubPath,
            publicPath: internalSubPath,
            entryRelative: true,
            hasTemplateTags: internalSubPath.includes('{{'),
            localeFolderNames,
          }),
        ];
      };

      /**
       * Get the names of the collections whose folders match the given path.
       * @param {string} path Asset path.
       * @returns {(string | undefined)[]} Collection names.
       */
      const findCollections = (path) => {
        const index = path.lastIndexOf('/');

        getPathInfoMock.mockReturnValue({
          filename: path.slice(index + 1),
          basename: path.slice(index + 1),
          dirname: index > -1 ? path.slice(0, index) : undefined,
        });

        return getAssetFoldersByPath(path).map((f) => f.collectionName);
      };

      it('matches only the files in the media folder and its subfolders', () => {
        setupFolder('images');

        expect(findCollections('images/a.jpg')).toEqual(['pages']);
        expect(findCollections('images/2026/a.jpg')).toEqual(['pages']);
        expect(findCollections('a.jpg')).toEqual([]);
        expect(findCollections('package.json')).toEqual([]);
        expect(findCollections('src/main.js')).toEqual([]);
        expect(findCollections('images.jpg')).toEqual([]);
        expect(findCollections('images-old/a.jpg')).toEqual([]);
        expect(findCollections('sub/images/a.jpg')).toEqual([]);
      });

      it('matches a nested media folder', () => {
        setupFolder('assets/images');

        expect(findCollections('assets/images/a.jpg')).toEqual(['pages']);
        expect(findCollections('assets/a.jpg')).toEqual([]);
      });

      it('allows a locale folder in front of the media folder', () => {
        setupFolder('images', ['en', 'de']);

        expect(findCollections('images/a.jpg')).toEqual(['pages']);
        expect(findCollections('de/images/a.jpg')).toEqual(['pages']);
        expect(findCollections('fr/images/a.jpg')).toEqual([]);
        expect(findCollections('de/a.jpg')).toEqual([]);
      });

      it('matches one folder name for a template tag below the media folder', () => {
        setupFolder('images/{{slug}}');

        expect(findCollections('images/hello/a.jpg')).toEqual(['pages']);
        expect(findCollections('images/a.jpg')).toEqual([]);
      });

      it.each([
        ['next to the entries', ''],
        ['in a folder named after each entry', '{{slug}}'],
        ['in a folder named after each entry with a subfolder', '{{slug}}/images'],
        ['out of the repository', '../images'],
      ])('matches nothing for media stored %s', (_label, internalSubPath) => {
        setupFolder(internalSubPath);

        ['a.jpg', 'package.json', 'images/a.jpg', 'hello/a.jpg', 'hello/images/a.jpg'].forEach(
          (path) => {
            expect(findCollections(path)).toEqual([]);
          },
        );
      });
    });

    describe('with a locale root folder structure', () => {
      /**
       * Register one entry-relative folder that records the site’s locale folder names.
       * @param {string[]} [localeFolderNames] Locale folder names.
       */
      const setupFolder = (localeFolderNames) => {
        allAssetFolders.current = [
          /** @type {any} */ ({
            collectionName: 'posts',
            internalPath: 'content/posts',
            publicPath: '',
            entryRelative: true,
            hasTemplateTags: false,
            localeFolderNames,
          }),
        ];
      };

      /**
       * Look up the folders for an asset stored at the given path.
       * @param {string} path Asset path.
       * @returns {any[]} Matching folders.
       */
      const findFolders = (path) => {
        getPathInfoMock.mockReturnValue({
          filename: 'photo.jpg',
          basename: 'photo.jpg',
          dirname: path.slice(0, path.lastIndexOf('/')),
        });

        return getAssetFoldersByPath(path);
      };

      it('matches an asset below a locale folder', () => {
        setupFolder(['en', 'de']);

        expect(findFolders('de/content/posts/hello/photo.jpg')).toHaveLength(1);
      });

      it('matches an asset without a locale folder, which the default locale can omit', () => {
        setupFolder(['en', 'de']);

        expect(findFolders('content/posts/hello/photo.jpg')).toHaveLength(1);
      });

      it('leaves out a folder that only looks like a locale', () => {
        setupFolder(['en', 'de']);

        expect(findFolders('fr/content/posts/hello/photo.jpg')).toEqual([]);
      });

      it('matches only the bare collection folder without i18n', () => {
        setupFolder(undefined);

        expect(findFolders('content/posts/hello/photo.jpg')).toHaveLength(1);
        expect(findFolders('de/content/posts/hello/photo.jpg')).toEqual([]);
      });

      it('treats regex metacharacters in a locale name as literals', () => {
        setupFolder(['e.']);

        expect(findFolders('en/content/posts/hello/photo.jpg')).toEqual([]);
      });
    });

    describe('with the locale placeholder in the collection folder', () => {
      /**
       * Register one entry-relative folder whose collection folder has the `{{locale}}`
       * placeholder, and records the site’s locale folder names.
       * @param {string[]} [localeFolderNames] Locale folder names.
       */
      const setupFolder = (localeFolderNames) => {
        allAssetFolders.current = [
          /** @type {any} */ ({
            collectionName: 'posts',
            internalPath: 'content/{{locale}}/posts',
            publicPath: '',
            entryRelative: true,
            hasTemplateTags: false,
            localeFolderNames,
          }),
        ];
      };

      /**
       * Look up the folders for an asset stored at the given path.
       * @param {string} path Asset path.
       * @returns {any[]} Matching folders.
       */
      const findFolders = (path) => {
        getPathInfoMock.mockReturnValue({
          filename: 'photo.jpg',
          basename: 'photo.jpg',
          dirname: path.slice(0, path.lastIndexOf('/')),
        });

        return getAssetFoldersByPath(path);
      };

      it('matches an asset below the locale folder where the placeholder is', () => {
        setupFolder(['en', 'de']);

        expect(findFolders('content/de/posts/hello/photo.jpg')).toHaveLength(1);
        expect(findFolders('content/en/posts/photo.jpg')).toHaveLength(1);
      });

      it('matches an asset without a locale folder, which the default locale can omit', () => {
        setupFolder(['en', 'de']);

        expect(findFolders('content/posts/hello/photo.jpg')).toHaveLength(1);
      });

      it('leaves out a locale folder elsewhere in the path', () => {
        setupFolder(['en', 'de']);

        expect(findFolders('de/content/posts/hello/photo.jpg')).toEqual([]);
        expect(findFolders('content/fr/posts/hello/photo.jpg')).toEqual([]);
      });

      it('matches only the folder without the placeholder without i18n', () => {
        setupFolder(undefined);

        expect(findFolders('content/posts/hello/photo.jpg')).toHaveLength(1);
        expect(findFolders('content/de/posts/hello/photo.jpg')).toEqual([]);
      });
    });

    it('should match entry relative paths', () => {
      getPathInfoMock.mockReturnValue({
        filename: 'banner.jpg',
        basename: 'banner.jpg',
        dirname: 'pages/assets/subfolder',
      });

      const result = getAssetFoldersByPath('pages/assets/subfolder/banner.jpg');

      expect(result).toHaveLength(1);
      expect(result[0].internalPath).toBe('pages/assets');
      expect(result[0].entryRelative).toBe(true);
    });

    it('should exclude Svelte page files', () => {
      getPathInfoMock.mockReturnValue({
        filename: '+page.svelte',
        basename: '+page.svelte',
        dirname: 'content/posts',
      });

      const result = getAssetFoldersByPath('content/posts/+page.svelte');

      expect(result).toEqual([]);
    });

    it('should exclude Svelte layout files', () => {
      getPathInfoMock.mockReturnValue({
        filename: '+layout.svelte',
        basename: '+layout.svelte',
        dirname: 'content',
      });

      const result = getAssetFoldersByPath('content/+layout.svelte');

      expect(result).toEqual([]);
    });

    it('should not match subfolders when matchSubFolders is false', () => {
      getPathInfoMock.mockReturnValue({
        filename: 'image.jpg',
        basename: 'image.jpg',
        dirname: 'static/uploads/subfolder',
      });

      const result = getAssetFoldersByPath('static/uploads/subfolder/image.jpg', {
        matchSubFolders: false,
      });

      expect(result).toEqual([]);
    });

    it('should match subfolders when matchSubFolders is true (default)', () => {
      getPathInfoMock.mockReturnValue({
        filename: 'image.jpg',
        basename: 'image.jpg',
        dirname: 'static/uploads/subfolder',
      });

      const result = getAssetFoldersByPath('static/uploads/subfolder/image.jpg');

      expect(result).toHaveLength(1);
      expect(result[0].internalPath).toBe('static/uploads');
    });

    it('should filter out folders with undefined internalPath', () => {
      allAssetFolders.current = [
        createMockAssetFolder({ internalPath: undefined, publicPath: undefined }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'image.jpg',
        basename: 'image.jpg',
        dirname: 'anywhere',
      });

      const result = getAssetFoldersByPath('anywhere/image.jpg');

      expect(result).toEqual([]);
    });

    it('should sort results by internalPath in descending order', () => {
      allAssetFolders.current = [
        createMockAssetFolder({ collectionName: 'a', internalPath: 'content', publicPath: '/a' }),
        createMockAssetFolder({
          collectionName: 'c',
          internalPath: 'content/posts',
          publicPath: '/c',
        }),
        createMockAssetFolder({
          collectionName: 'b',
          internalPath: 'content/posts/images',
          publicPath: '/b',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'test.jpg',
        basename: 'test.jpg',
        dirname: 'content/posts/images',
      });

      const result = getAssetFoldersByPath('content/posts/images/test.jpg');

      expect(result.map((f) => f.internalPath)).toEqual([
        'content/posts/images',
        'content/posts',
        'content',
      ]);
    });

    it('should not match subfolders when matchSubFolders is false and path matches exactly', () => {
      allAssetFolders.current = [
        createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content/posts',
          publicPath: '/posts',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'image.jpg',
        basename: 'image.jpg',
        dirname: 'content/posts',
      });

      const result = getAssetFoldersByPath('content/posts/image.jpg', {
        matchSubFolders: false,
      });

      expect(result).toHaveLength(1);
      expect(result[0].internalPath).toBe('content/posts');
    });

    it('should use word boundary when matchSubFolders is true', () => {
      allAssetFolders.current = [
        createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content/posts',
          publicPath: '/posts',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'image.jpg',
        basename: 'image.jpg',
        dirname: 'content/posts',
      });

      const result = getAssetFoldersByPath('content/posts/image.jpg', {
        matchSubFolders: true,
      });

      expect(result).toHaveLength(1);
      expect(result[0].internalPath).toBe('content/posts');
    });

    it('should not match when path dirname does not match folder and matchSubFolders is true', () => {
      allAssetFolders.current = [
        createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content/posts',
          publicPath: '/posts',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'photo.jpg',
        basename: 'photo.jpg',
        dirname: 'different/path',
      });

      const result = getAssetFoldersByPath('different/path/photo.jpg', {
        matchSubFolders: true,
      });

      expect(result).toEqual([]);
    });

    it('should use word boundary when both internalPath and matchSubFolders are true', () => {
      allAssetFolders.current = [
        createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'uploads/posts',
          publicPath: '/posts',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'image.jpg',
        basename: 'image.jpg',
        dirname: 'uploads/posts',
      });

      // With matchSubFolders true, should match exact dirname
      const result = getAssetFoldersByPath('uploads/posts/image.jpg', {
        matchSubFolders: true,
      });

      expect(result).toHaveLength(1);
    });

    it('should exclude matching subfolders when matchSubFolders is false', () => {
      allAssetFolders.current = [
        createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content/posts',
          publicPath: '/posts',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'image.jpg',
        basename: 'image.jpg',
        dirname: 'content/posts/subfolder',
      });

      // With matchSubFolders false, should NOT match subfolders
      const result = getAssetFoldersByPath('content/posts/subfolder/image.jpg', {
        matchSubFolders: false,
      });

      expect(result).toEqual([]);
    });

    it('should use end anchor with non-empty internalPath and matchSubFolders=false', () => {
      allAssetFolders.current = [
        createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'images',
          publicPath: '/images',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'photo.jpg',
        basename: 'photo.jpg',
        dirname: 'images',
      });

      const result = getAssetFoldersByPath('images/photo.jpg', {
        matchSubFolders: false,
      });

      expect(result).toHaveLength(1);
    });

    it('should use end anchor with empty internalPath', () => {
      allAssetFolders.current = [
        createMockAssetFolder({
          collectionName: 'global',
          internalPath: '',
          publicPath: '/assets',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'image.jpg',
        basename: 'image.jpg',
        dirname: '',
      });

      const result = getAssetFoldersByPath('image.jpg', { matchSubFolders: true });

      expect(result).toHaveLength(1);
      expect(result[0].internalPath).toBe('');
    });

    it('should handle sort with undefined internalPaths', () => {
      allAssetFolders.current = [
        createMockAssetFolder({ collectionName: 'a', internalPath: undefined, publicPath: '/a' }),
        createMockAssetFolder({
          collectionName: 'b',
          internalPath: 'content/posts',
          publicPath: '/b',
        }),
        createMockAssetFolder({ collectionName: 'c', internalPath: undefined, publicPath: '/c' }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'test.jpg',
        basename: 'test.jpg',
        dirname: 'content/posts',
      });

      const result = getAssetFoldersByPath('content/posts/test.jpg');

      // Should properly sort when some internalPaths are undefined
      expect(result).toBeDefined();
    });

    it('should sort with multiple folders having same internalPath prefix', () => {
      allAssetFolders.current = [
        createMockAssetFolder({ collectionName: 'a', internalPath: 'content', publicPath: '/a' }),
        createMockAssetFolder({
          collectionName: 'b',
          internalPath: 'content/posts',
          publicPath: '/b',
        }),
        createMockAssetFolder({
          collectionName: 'c',
          internalPath: 'content/posts/blog',
          publicPath: '/c',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'test.jpg',
        basename: 'test.jpg',
        dirname: 'content/posts/blog',
      });

      const result = getAssetFoldersByPath('content/posts/blog/test.jpg');

      // Should return sorted results in descending order
      expect(result).toHaveLength(3);
      expect(result[0].internalPath).toBe('content/posts/blog');
      expect(result[1].internalPath).toBe('content/posts');
      expect(result[2].internalPath).toBe('content');
    });

    it('should sort folders with identical internalPath', () => {
      allAssetFolders.current = [
        createMockAssetFolder({
          collectionName: 'a',
          internalPath: 'content/posts',
          publicPath: '/a',
        }),
        createMockAssetFolder({
          collectionName: 'b',
          internalPath: 'content/posts',
          publicPath: '/b',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'test.jpg',
        basename: 'test.jpg',
        dirname: 'content/posts',
      });

      const result = getAssetFoldersByPath('content/posts/test.jpg');

      // Both should be in results, sorted by localeCompare which returns 0
      expect(result).toHaveLength(2);
      expect(result[0].internalPath).toBe('content/posts');
      expect(result[1].internalPath).toBe('content/posts');
    });

    it('should handle dirname being null when matching regex', () => {
      allAssetFolders.current = [
        createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content',
          publicPath: '/posts',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'test.jpg',
        basename: 'test.jpg',
        dirname: undefined,
      });

      const result = getAssetFoldersByPath('test.jpg');

      // With undefined dirname, should not match folder
      expect(result).toEqual([]);
    });

    it('should handle when anchor is end anchor ($) with matchSubFolders false', () => {
      allAssetFolders.current = [
        createMockAssetFolder({ collectionName: 'posts', internalPath: 'uploads' }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'image.jpg',
        basename: 'image.jpg',
        dirname: 'uploads',
      });

      // matchSubFolders: false should use end anchor ($)
      const result = getAssetFoldersByPath('uploads/image.jpg', { matchSubFolders: false });

      expect(result).toHaveLength(1);
      expect(result[0].internalPath).toBe('uploads');
    });

    it('should handle when anchor is word boundary (\\b) with matchSubFolders true', () => {
      allAssetFolders.current = [
        createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'data',
          publicPath: '/data',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'content.json',
        basename: 'content.json',
        dirname: 'data',
      });

      // matchSubFolders: true should use word boundary (\\b)
      const result = getAssetFoldersByPath('data/content.json', { matchSubFolders: true });

      expect(result).toHaveLength(1);
      expect(result[0].internalPath).toBe('data');
    });

    it('should test regex with different internalPath values', () => {
      allAssetFolders.current = [
        createMockAssetFolder({
          collectionName: 'a',
          internalPath: 'src/assets',
          publicPath: '/assets',
        }),
        createMockAssetFolder({
          collectionName: 'b',
          internalPath: 'public/assets',
          publicPath: '/public',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'logo.png',
        basename: 'logo.png',
        dirname: 'src/assets',
      });

      // Should match only the first folder
      const result = getAssetFoldersByPath('src/assets/logo.png', { matchSubFolders: false });

      expect(result).toHaveLength(1);
      expect(result[0].internalPath).toBe('src/assets');
    });

    it('should handle empty string internalPath in sort', () => {
      allAssetFolders.current = [
        createMockAssetFolder({ collectionName: 'a', internalPath: '', publicPath: '/a' }),
        createMockAssetFolder({ collectionName: 'b', internalPath: 'content', publicPath: '/b' }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'test.jpg',
        basename: 'test.jpg',
        dirname: '',
      });

      // Empty string should match with matchSubFolders true
      const result = getAssetFoldersByPath('test.jpg', { matchSubFolders: true });

      // Should have content folder too if it matches
      expect(result).toBeDefined();
    });

    it('should sort by localeCompare with various path comparisons', () => {
      allAssetFolders.current = [
        createMockAssetFolder({ collectionName: 'z', internalPath: 'z-folder', publicPath: '/z' }),
        createMockAssetFolder({ collectionName: 'a', internalPath: 'a-folder', publicPath: '/a' }),
        createMockAssetFolder({ collectionName: 'm', internalPath: 'm-folder', publicPath: '/m' }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'test.jpg',
        basename: 'test.jpg',
        dirname: 'a-folder',
      });

      // Match against a-folder
      const result = getAssetFoldersByPath('a-folder/test.jpg');

      expect(result).toHaveLength(1);
      expect(result[0].internalPath).toBe('a-folder');
    });

    it('should handle sort when comparing many folders', () => {
      allAssetFolders.current = [
        createMockAssetFolder({ collectionName: 'c', internalPath: 'uploads/c', publicPath: '/c' }),
        createMockAssetFolder({ collectionName: 'a', internalPath: 'uploads/a', publicPath: '/a' }),
        createMockAssetFolder({ collectionName: 'b', internalPath: 'uploads/b', publicPath: '/b' }),
        createMockAssetFolder({ collectionName: 'd', internalPath: 'uploads', publicPath: '/d' }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'file.jpg',
        basename: 'file.jpg',
        dirname: 'uploads/b',
      });

      const result = getAssetFoldersByPath('uploads/b/file.jpg');

      // Should match uploads/b and uploads, sorted in descending order
      expect(result.map((f) => f.internalPath)).toEqual(['uploads/b', 'uploads']);
    });

    it('should ensure all code paths are covered in filter', () => {
      allAssetFolders.current = [
        createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content/posts',
          publicPath: '/posts',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'image.jpg',
        basename: 'image.jpg',
        dirname: 'content/posts',
      });

      // Test with matchSubFolders = false and exact match
      const result1 = getAssetFoldersByPath('content/posts/image.jpg', { matchSubFolders: false });

      expect(result1).toHaveLength(1);

      // Test with matchSubFolders = true (default) and exact match
      const result2 = getAssetFoldersByPath('content/posts/image.jpg', { matchSubFolders: true });

      expect(result2).toHaveLength(1);
    });

    it('should handle sorting with identical internal paths (localeCompare returns 0)', () => {
      // Test the ?? 0 fallback when localeCompare returns falsy value
      allAssetFolders.current = [
        createMockAssetFolder({ collectionName: 'b', internalPath: 'same/path', publicPath: '/b' }),
        createMockAssetFolder({ collectionName: 'a', internalPath: 'same/path', publicPath: '/a' }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'file.jpg',
        basename: 'file.jpg',
        dirname: 'same/path',
      });

      const result = getAssetFoldersByPath('same/path/file.jpg');

      expect(result).toHaveLength(2);
      // Both should be included in results (order may vary due to sort stability)
      expect(result.every((f) => f.internalPath === 'same/path')).toBe(true);
    });

    it('should use end anchor ($) when internalPath is falsy and matchSubFolders is true', () => {
      // This tests the case where internalPath is falsy (empty string) but matchSubFolders is true
      // The condition is: internalPath && matchSubFolders ? '\\b' : '$'
      // When internalPath is '', it's falsy, so it should use '$' even though
      // matchSubFolders is true
      allAssetFolders.current = [
        createMockAssetFolder({
          collectionName: 'global',
          internalPath: '',
          publicPath: '/assets',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'image.jpg',
        basename: 'image.jpg',
        dirname: '',
      });

      // Match with empty dirname
      const result = getAssetFoldersByPath('image.jpg', { matchSubFolders: true });

      expect(result).toHaveLength(1);
      expect(result[0].internalPath).toBe('');
    });

    it('should not match when internalPath is falsy and dirname does not match', () => {
      // When internalPath is falsy, it should still use the $ anchor
      allAssetFolders.current = [
        createMockAssetFolder({
          collectionName: 'global',
          internalPath: '',
          publicPath: '/assets',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'image.jpg',
        basename: 'image.jpg',
        dirname: 'some/path',
      });

      // Should not match because dirname is not empty
      const result = getAssetFoldersByPath('some/path/image.jpg', { matchSubFolders: true });

      expect(result).toEqual([]);
    });

    it('should use word boundary anchor when both internalPath and matchSubFolders are truthy', () => {
      // Explicit test to cover the anchor = '\\b' case
      allAssetFolders.current = [
        createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'uploads/posts',
          publicPath: '/posts',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'image.jpg',
        basename: 'image.jpg',
        dirname: 'uploads/posts',
      });

      // With matchSubFolders: true AND non-empty internalPath, should use '\\b' anchor
      const result = getAssetFoldersByPath('uploads/posts/image.jpg', {
        matchSubFolders: true,
      });

      expect(result).toHaveLength(1);
      expect(result[0].internalPath).toBe('uploads/posts');
    });

    it('should match subdir with word boundary anchor when both conditions true', () => {
      // Test matching a subdirectory with word boundary anchor
      allAssetFolders.current = [
        createMockAssetFolder({ collectionName: 'posts', internalPath: 'uploads' }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'photo.jpg',
        basename: 'photo.jpg',
        dirname: 'uploads/subfolder',
      });

      // Should match with word boundary when matchSubFolders is true
      const result = getAssetFoldersByPath('uploads/subfolder/photo.jpg', {
        matchSubFolders: true,
      });

      expect(result).toHaveLength(1);
      expect(result[0].internalPath).toBe('uploads');
    });

    it('should use $ anchor when matchSubFolders is false', () => {
      // Test that $ anchor is used and prevents subfolder matching
      allAssetFolders.current = [
        createMockAssetFolder({ collectionName: 'posts', internalPath: 'uploads' }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'photo.jpg',
        basename: 'photo.jpg',
        dirname: 'uploads/subfolder',
      });

      // With matchSubFolders false and $ anchor, should NOT match subfolder
      const result = getAssetFoldersByPath('uploads/subfolder/photo.jpg', {
        matchSubFolders: false,
      });

      expect(result).toEqual([]);
    });

    it('should use $ anchor and match exact path when matchSubFolders is false', () => {
      // Test $ anchor matches exact dirname
      allAssetFolders.current = [
        createMockAssetFolder({ collectionName: 'posts', internalPath: 'uploads' }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'photo.jpg',
        basename: 'photo.jpg',
        dirname: 'uploads',
      });

      // With matchSubFolders false and exact match, should match
      const result = getAssetFoldersByPath('uploads/photo.jpg', { matchSubFolders: false });

      expect(result).toHaveLength(1);
      expect(result[0].internalPath).toBe('uploads');
    });

    it('should sort folders correctly by comparing internalPath', () => {
      // Ensure sort is executed with multiple matching folders
      allAssetFolders.current = [
        createMockAssetFolder({ collectionName: 'z', internalPath: 'uploads/z', publicPath: '/z' }),
        createMockAssetFolder({ collectionName: 'a', internalPath: 'uploads/a', publicPath: '/a' }),
        createMockAssetFolder({ collectionName: 'b', internalPath: 'uploads/b', publicPath: '/b' }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'test.jpg',
        basename: 'test.jpg',
        dirname: 'uploads/z',
      });

      // Multiple folders match, should be sorted in descending order
      const result = getAssetFoldersByPath('uploads/z/test.jpg');

      // Should have at least uploads/z in the results
      expect(result.length).toBeGreaterThan(0);
      // uploads/z should come first since it's the most specific match
      expect(result[0].internalPath).toBe('uploads/z');
    });

    it('should test sort when internalPath localeCompare returns 0', () => {
      // Test when two folders have same dirname but different collection names
      // The sort should still work with localeCompare returning 0
      allAssetFolders.current = [
        createMockAssetFolder({
          collectionName: 'collection-b',
          internalPath: 'same-path',
          publicPath: '/b',
        }),
        createMockAssetFolder({
          collectionName: 'collection-a',
          internalPath: 'same-path',
          publicPath: '/a',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'file.jpg',
        basename: 'file.jpg',
        dirname: 'same-path',
      });

      const result = getAssetFoldersByPath('same-path/file.jpg');

      // Both should be in result (localeCompare returns 0 for same path)
      expect(result).toHaveLength(2);
      expect(result.every((f) => f.internalPath === 'same-path')).toBe(true);
    });

    it('should sort with positive localeCompare result', () => {
      // Test sort with folders that have different internalPaths
      // to trigger different localeCompare results
      allAssetFolders.current = [
        createMockAssetFolder({ collectionName: 'first', internalPath: 'zzzz', publicPath: '/z' }),
        createMockAssetFolder({ collectionName: 'second', internalPath: 'aaaa', publicPath: '/a' }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'file.jpg',
        basename: 'file.jpg',
        dirname: 'zzzz',
      });

      const result = getAssetFoldersByPath('zzzz/file.jpg');

      // Should match zzzz folder
      expect(result.length).toBeGreaterThan(0);
      expect(result[0].internalPath).toBe('zzzz');
    });

    it('should sort with negative localeCompare result', () => {
      // Test sort ensuring negative comparison is covered
      allAssetFolders.current = [
        createMockAssetFolder({ collectionName: 'first', internalPath: 'aaaa', publicPath: '/a' }),
        createMockAssetFolder({ collectionName: 'second', internalPath: 'zzzz', publicPath: '/z' }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'file.jpg',
        basename: 'file.jpg',
        dirname: 'zzzz',
      });

      const result = getAssetFoldersByPath('zzzz/file.jpg');

      // Should match zzzz folder
      expect(result.length).toBeGreaterThan(0);
      expect(result[0].internalPath).toBe('zzzz');
    });

    it('should sort multiple matching folders by internalPath descending', () => {
      // Ensure the sort comparison line is fully covered by having multiple
      // folders with different internalPaths that all match
      allAssetFolders.current = [
        createMockAssetFolder({
          collectionName: 'root',
          internalPath: 'images',
          publicPath: '/images',
        }),
        createMockAssetFolder({
          collectionName: 'products',
          internalPath: 'images/products',
          publicPath: '/products',
        }),
        createMockAssetFolder({
          collectionName: 'featured',
          internalPath: 'images/products/featured',
          publicPath: '/featured',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'pic.jpg',
        basename: 'pic.jpg',
        dirname: 'images/products/featured',
      });

      // With matchSubFolders true, all three should match
      const result = getAssetFoldersByPath('images/products/featured/pic.jpg', {
        matchSubFolders: true,
      });

      // Should have all three folders
      expect(result).toHaveLength(3);
      // Should be sorted in descending order
      expect(result[0].internalPath).toBe('images/products/featured');
      expect(result[1].internalPath).toBe('images/products');
      expect(result[2].internalPath).toBe('images');
    });

    it('should include empty string internalPath in sort', () => {
      // Test that empty internalPath ('') is included in results and sort
      allAssetFolders.current = [
        createMockAssetFolder({ collectionName: 'root', internalPath: '', publicPath: '/' }),
        createMockAssetFolder({
          collectionName: 'images',
          internalPath: 'images',
          publicPath: '/images',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'pic.jpg',
        basename: 'pic.jpg',
        dirname: 'images',
      });

      const result = getAssetFoldersByPath('images/pic.jpg', { matchSubFolders: true });

      // Should have the images folder that matches
      expect(result).toHaveLength(1);
      expect(result[0].internalPath).toBe('images');
    });

    it('should handle empty filter result without sort issue', () => {
      // Test case where no folders match - sort still runs but on empty array
      allAssetFolders.current = [
        createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'posts',
          publicPath: '/posts',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'file.jpg',
        basename: 'file.jpg',
        dirname: 'images',
      });

      const result = getAssetFoldersByPath('images/file.jpg');

      // Should return empty array  (sort is called but on empty array)
      expect(result).toEqual([]);
    });

    it('should sort even with single matching folder', () => {
      // Single folder should still go through sort
      allAssetFolders.current = [
        createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'posts',
          publicPath: '/posts',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'article.jpg',
        basename: 'article.jpg',
        dirname: 'posts',
      });

      const result = getAssetFoldersByPath('posts/article.jpg');

      // Single folder should match and be sorted
      expect(result).toHaveLength(1);
      expect(result[0].internalPath).toBe('posts');
    });

    it('should sort with empty string internalPath', () => {
      // Test sort with multiple folders including one with empty internalPath
      allAssetFolders.current = [
        createMockAssetFolder({ collectionName: 'empty', internalPath: '', publicPath: '/' }),
        createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'posts',
          publicPath: '/posts',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'file.jpg',
        basename: 'file.jpg',
        dirname: 'posts',
      });

      const result = getAssetFoldersByPath('posts/file.jpg', { matchSubFolders: true });

      // Should match posts folder
      expect(result.length).toBeGreaterThan(0);
      expect(result[0].internalPath).toBe('posts');
    });

    it('should sort two folders with empty and non-empty internalPath', () => {
      // Test sort comparison when one has empty string
      allAssetFolders.current = [
        createMockAssetFolder({ collectionName: 'root', internalPath: '', publicPath: '/' }),
        createMockAssetFolder({ collectionName: 'dir', internalPath: 'dir', publicPath: '/dir' }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'file.jpg',
        basename: 'file.jpg',
        dirname: '',
      });

      // This should match the empty internalPath
      const result = getAssetFoldersByPath('file.jpg', { matchSubFolders: false });

      // Empty path should match
      expect(result).toHaveLength(1);
      expect(result[0].internalPath).toBe('');
    });

    it('should trigger localeCompare with different return values', () => {
      // Create folders that will definitely have different internalPaths in sort
      // to ensure all localeCompare return values are tested
      allAssetFolders.current = [
        createMockAssetFolder({ collectionName: 'aaa', internalPath: 'aaa', publicPath: '/aaa' }),
        createMockAssetFolder({ collectionName: 'bbb', internalPath: 'bbb', publicPath: '/bbb' }),
        createMockAssetFolder({
          collectionName: 'aaa_sub',
          internalPath: 'aaa/sub',
          publicPath: '/aaa-sub',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'test.jpg',
        basename: 'test.jpg',
        dirname: 'aaa/sub',
      });

      // Match multiple folders with different paths
      const result = getAssetFoldersByPath('aaa/sub/test.jpg', { matchSubFolders: true });

      // Should have matches
      expect(result.length).toBeGreaterThan(0);

      // Verify sort is applied (descending order)
      for (let i = 0; i < result.length - 1; i += 1) {
        const current = result[i].internalPath ?? '';
        const next = result[i + 1].internalPath ?? '';

        // Descending order means current should be >= next
        expect(current.localeCompare(next)).toBeGreaterThanOrEqual(0);
      }
    });

    it('should reuse cache when allAssetFolders has not changed', () => {
      allAssetFolders.current = [
        createMockAssetFolder({
          collectionName: 'posts',
          internalPath: 'content/posts',
          publicPath: '/posts',
        }),
      ];

      getPathInfoMock.mockReturnValue({
        filename: 'image.jpg',
        basename: 'image.jpg',
        dirname: 'content/posts',
      });

      // First call populates the cache.
      const result1 = getAssetFoldersByPath('content/posts/image.jpg');
      // Second call with the same store reference should hit the cache.
      const result2 = getAssetFoldersByPath('content/posts/image.jpg');

      expect(result1).toHaveLength(1);
      expect(result2).toHaveLength(1);
      expect(result1[0].internalPath).toBe('content/posts');
      expect(result2[0].internalPath).toBe('content/posts');
    });
  });

  describe('assetsLocked', () => {
    afterEach(() => {
      cmsConfig.current = undefined;
      forkedRepository.current = undefined;
      lockedBranch.current = undefined;
    });

    it('should be false when the user can change the media library', () => {
      expect(assetsLocked.current).toBe(false);
    });

    it('should be true for an Open Authoring contributor', () => {
      forkedRepository.current = { owner: 'mona', repo: 'site' };

      expect(assetsLocked.current).toBe(true);
    });

    it('should be true when the user can’t push to the branch', () => {
      lockedBranch.current = 'main';

      expect(assetsLocked.current).toBe(true);
    });

    it('should be true when the Asset Library is read-only, leaving the folders writable', () => {
      cmsConfig.current = /** @type {any} */ ({ asset_library: { readonly: true } });

      expect(assetsLocked.current).toBe(true);
      // Files can still be uploaded to the folder with an entry
      expect(canCreateAsset(createMockAssetFolder())).toBe(true);

      cmsConfig.current = /** @type {any} */ ({ asset_library: { readonly: false } });

      expect(assetsLocked.current).toBe(false);
    });

    it('should be true for a Sveltia CMS Additions viewer', () => {
      user.account = { backendName: 'github', role: 'viewer' };

      expect(assetsLocked.current).toBe(true);

      user.account = { backendName: 'github', role: 'editor' };

      expect(assetsLocked.current).toBe(false);

      user.account = undefined;
    });
  });

  describe('externalAssetsLocked', () => {
    afterEach(() => {
      cmsConfig.current = undefined;
      forkedRepository.current = undefined;
      lockedBranch.current = undefined;
      user.account = undefined;
    });

    it('should be false for a user who can’t commit to the repository', () => {
      expect(externalAssetsLocked.current).toBe(false);

      forkedRepository.current = { owner: 'mona', repo: 'site' };
      lockedBranch.current = 'main';

      expect(externalAssetsLocked.current).toBe(false);
    });

    it('should be true when the whole CMS or the Asset Library is read-only', () => {
      cmsConfig.current = /** @type {any} */ ({ readonly: true });

      expect(externalAssetsLocked.current).toBe(true);

      cmsConfig.current = /** @type {any} */ ({ asset_library: { readonly: true } });

      expect(externalAssetsLocked.current).toBe(true);

      cmsConfig.current = /** @type {any} */ ({});

      expect(externalAssetsLocked.current).toBe(false);
    });

    it('should be true for a Sveltia CMS Additions viewer', () => {
      user.account = { backendName: 'github', role: 'viewer' };

      expect(externalAssetsLocked.current).toBe(true);
    });
  });

  describe('hasReadonlyAsset', () => {
    it('should tell whether any asset is in a read-only folder', () => {
      const editable = { path: 'a.png', folder: { internalPath: 'images' } };
      const readonly = { path: 'b.png', folder: { internalPath: 'logos', readonly: true } };

      expect(hasReadonlyAsset([])).toBe(false);
      expect(hasReadonlyAsset([/** @type {any} */ (editable)])).toBe(false);
      expect(hasReadonlyAsset([/** @type {any} */ (editable), /** @type {any} */ (readonly)])).toBe(
        true,
      );
    });
  });

  describe('hasReadonlyAsset with an upload waiting for review', () => {
    it('should take an asset in a pull request of the Asset Library as read-only', () => {
      const pending = {
        path: 'static/new.png',
        folder: { internalPath: 'static' },
        workflow: { branch: 'cms/=assets/aaaa1111' },
      };

      const attached = { ...pending, workflow: { branch: 'cms/posts/hello' } };

      expect(hasReadonlyAsset([/** @type {any} */ (pending)])).toBe(true);
      expect(hasReadonlyAsset([/** @type {any} */ (attached)])).toBe(false);
    });
  });

  describe('hasReadonlyAsset in a folder sharing its path with a read-only one', () => {
    it('should take an asset as read-only when a folder with the same path is', () => {
      allAssetFolders.current = [
        createMockAssetFolder({ collectionName: 'posts', internalPath: 'static/archive' }),
        createMockAssetFolder({
          collectionName: 'assets:archive',
          internalPath: 'static/archive',
          isAssetCollection: true,
          readonly: true,
        }),
        createMockAssetFolder({
          collectionName: 'pages',
          internalPath: 'content/pages',
          internalSubPath: 'images',
          entryRelative: true,
          readonly: true,
        }),
      ];

      const [postsFolder] = allAssetFolders.current;
      const archived = { path: 'static/archive/old.png', folder: postsFolder };
      const other = { path: 'static/images/new.png', folder: { internalPath: 'static/images' } };

      // An entry-relative folder isn’t shared by path, even with a fixed folder at its collection
      const relative = {
        path: 'content/pages/a.png',
        folder: { internalPath: 'content/pages', entryRelative: true },
      };

      const fixed = { path: 'content/pages/b.png', folder: { internalPath: 'content/pages' } };

      expect(hasReadonlyAsset([/** @type {any} */ (archived)])).toBe(true);
      expect(hasReadonlyAsset([/** @type {any} */ (other)])).toBe(false);
      expect(hasReadonlyAsset([/** @type {any} */ (relative)])).toBe(false);
      expect(hasReadonlyAsset([/** @type {any} */ (fixed)])).toBe(false);
    });
  });

  describe('hasReadonlyAsset in a folder the CMS is served from', () => {
    it('should take a file in such a folder as read-only, whatever its folder says', () => {
      // With a media folder at the root of the public folder, the admin page is listed as an asset
      const adminPage = { path: 'static/admin/index.html', folder: { internalPath: 'static' } };

      expect(hasReadonlyAsset([/** @type {any} */ (adminPage)])).toBe(true);
    });
  });

  describe('getAssetFolderKey', () => {
    it('should tell the All Assets folder apart from a Global Assets folder at the root', () => {
      const allAssets = createMockAssetFolder({ internalPath: undefined, publicPath: undefined });
      const globalAssets = createMockAssetFolder({ internalPath: '', publicPath: '/' });

      expect(getAssetFolderKey(allAssets)).not.toBe(getAssetFolderKey(globalAssets));
    });

    it('should tell apart folders that only differ in a component or public path', () => {
      const globalAssets = createMockAssetFolder({
        internalPath: 'static/uploads',
        publicPath: '/uploads',
      });

      const componentAssets = createMockAssetFolder({
        componentName: 'youtube',
        internalPath: 'static/uploads',
        publicPath: '/uploads',
      });

      const otherPublicPath = createMockAssetFolder({
        internalPath: 'static/uploads',
        publicPath: '/media',
      });

      const keys = [globalAssets, componentAssets, otherPublicPath].map(getAssetFolderKey);

      expect(new Set(keys).size).toBe(3);
    });

    it('should return the same key for equal folders', () => {
      const props = { collectionName: 'posts', internalPath: 'content/posts', publicPath: '' };

      expect(getAssetFolderKey(createMockAssetFolder(props))).toBe(
        getAssetFolderKey(createMockAssetFolder(props)),
      );
    });
  });

  describe('canCreateAsset', () => {
    it('should return true for valid folder', () => {
      const folder = createMockAssetFolder({
        collectionName: 'posts',
        internalPath: 'content/posts/images',
        publicPath: '/images',
      });

      expect(canCreateAsset(folder)).toBe(true);
    });

    it('should return false when folder is undefined', () => {
      expect(canCreateAsset(undefined)).toBe(false);
    });

    it('should return false when the folder is read-only', () => {
      const folder = {
        collectionName: 'posts',
        internalPath: 'content/posts/images',
        publicPath: '/images',
        entryRelative: false,
        hasTemplateTags: false,
        readonly: true,
      };

      expect(canCreateAsset(folder)).toBe(false);
    });

    it('should return false when entryRelative is true', () => {
      const folder = {
        collectionName: 'posts',
        internalPath: 'content/posts/images',
        publicPath: '/images',
        entryRelative: true,
        hasTemplateTags: false,
      };

      expect(canCreateAsset(folder)).toBe(false);
    });

    it('should return false when hasTemplateTags is true', () => {
      const folder = {
        collectionName: 'posts',
        internalPath: 'content/posts/{{slug}}',
        publicPath: '/images',
        entryRelative: false,
        hasTemplateTags: true,
      };

      expect(canCreateAsset(folder)).toBe(false);
    });

    it('should return false when both entryRelative and hasTemplateTags are true', () => {
      const folder = {
        collectionName: 'posts',
        internalPath: 'content/posts/{{slug}}',
        publicPath: '/images',
        entryRelative: true,
        hasTemplateTags: true,
      };

      expect(canCreateAsset(folder)).toBe(false);
    });
  });
});
