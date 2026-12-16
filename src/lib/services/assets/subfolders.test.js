import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  browsedDirPath,
  browsingCmsFolder,
  canAddAssets,
  formatSubfolderName,
  getAssetsInDir,
  getFolderBreadcrumbItems,
  getFolderNamesInDir,
  getNonAssetFileNamesInDir,
  getRelativePath,
  getSubfolderPath,
  getSubfolders,
  getSubfolderTree,
  getTakenNames,
  getUploadDirPath,
  listSubfolders,
  resolveAssetFolderPath,
  selectedSubfolderPath,
  validateSubfolderName,
} from './subfolders';

/**
 * @import { AssetFolderInfo } from '$lib/types/private';
 */

const { _allAssetFolders, _assetsLocked, _selectedAssetFolder, _gitConfigFiles, _config } =
  vi.hoisted(() => ({
    /** @type {{ current: any[] }} */
    _allAssetFolders: { current: [] },
    _assetsLocked: { current: false },
    /** @type {{ current: any }} */
    _selectedAssetFolder: { current: undefined },
    /** @type {{ current: any[] }} */
    _gitConfigFiles: { current: [] },
    /** @type {Record<string, any>} */
    _config: {},
  }));

vi.mock('$lib/services/assets/folders', () => ({
  allAssetFolders: _allAssetFolders,
  assetsLocked: _assetsLocked,
  canCreateAsset: vi.fn((/** @type {any} */ folder) => !!folder && !folder.readonly),
  selectedAssetFolder: _selectedAssetFolder,
  targetAssetFolder: _selectedAssetFolder,
}));

vi.mock('$lib/services/backends/git/shared/config', () => ({
  gitConfigFiles: _gitConfigFiles,
}));

vi.mock('$lib/services/integrations/media-libraries/default', () => ({
  // eslint-disable-next-line jsdoc/require-jsdoc
  getDefaultMediaLibraryOptions: () => ({ enabled: true, config: _config }),
}));

/**
 * Create an asset folder.
 * @param {Partial<AssetFolderInfo>} [props] Properties.
 * @returns {AssetFolderInfo} Folder.
 */
const createFolder = (props = {}) => ({
  collectionName: undefined,
  internalPath: 'static/images',
  publicPath: '/images',
  entryRelative: false,
  hasTemplateTags: false,
  ...props,
});

/**
 * Create an asset.
 * @param {string} path Asset path.
 * @returns {any} Asset.
 */
const createAsset = (path) => ({ path, name: path.split('/').pop() });

describe('assets/subfolders', () => {
  beforeEach(() => {
    _allAssetFolders.current = [];
    _assetsLocked.current = false;
    _selectedAssetFolder.current = undefined;
    _gitConfigFiles.current = [];
    _config.slugify_filename = false;
    selectedSubfolderPath.current = '';
  });

  describe('getRelativePath', () => {
    it('should return the path below the base directory', () => {
      expect(getRelativePath('static/images/2024/photo.jpg', 'static/images')).toBe(
        '2024/photo.jpg',
      );
      expect(getRelativePath('static/images', 'static/images')).toBe('');
      expect(getRelativePath('static/imagesets/photo.jpg', 'static/images')).toBe('');
    });

    it('should return the whole path below the repository root', () => {
      expect(getRelativePath('images/photo.jpg', '')).toBe('images/photo.jpg');
    });
  });

  describe('getSubfolderPath', () => {
    it('should return the path below the folder', () => {
      const folder = createFolder();

      expect(getSubfolderPath(folder, 'static/images')).toBe('');
      expect(getSubfolderPath(folder, 'static/images/2024')).toBe('2024');
      expect(getSubfolderPath(folder, 'static/images/2024/summer')).toBe('2024/summer');
    });

    it('should return the whole path for a folder at the repository root', () => {
      expect(getSubfolderPath(createFolder({ internalPath: '' }), 'images/2024')).toBe(
        'images/2024',
      );
    });

    it('should return an empty string for a path outside the folder', () => {
      expect(getSubfolderPath(createFolder(), 'static/imagesets/2024')).toBe('');
      expect(getSubfolderPath(createFolder(), 'content')).toBe('');
    });

    it('should return an empty string for a folder that cannot be browsed', () => {
      expect(getSubfolderPath(createFolder({ entryRelative: true }), 'static/images/2024')).toBe(
        '',
      );
    });
  });

  describe('resolveAssetFolderPath', () => {
    const allAssets = createFolder({ internalPath: undefined, publicPath: undefined });
    const global = createFolder();
    const posts = createFolder({ collectionName: 'posts', internalPath: 'static/images/posts' });

    const relative = createFolder({
      collectionName: 'docs',
      internalPath: 'content/docs',
      entryRelative: true,
    });

    beforeEach(() => {
      _allAssetFolders.current = [allAssets, global, posts, relative];
    });

    it('should prefer the folder passed as history state', () => {
      expect(resolveAssetFolderPath('static/images/2024', relative)).toEqual({
        folder: relative,
        subfolderPath: '',
      });
      expect(resolveAssetFolderPath('static/images/2024', global)).toEqual({
        folder: global,
        subfolderPath: '2024',
      });
    });

    it('should keep the All Assets folder passed as history state for an asset folder path', () => {
      expect(resolveAssetFolderPath('static/images/posts', allAssets)).toEqual({
        folder: allAssets,
        subfolderPath: '',
      });
    });

    it('should find the All Assets folder', () => {
      expect(resolveAssetFolderPath('-/all')).toEqual({ folder: allAssets, subfolderPath: '' });
    });

    it('should find a folder by its exact path first', () => {
      expect(resolveAssetFolderPath('static/images')).toEqual({
        folder: global,
        subfolderPath: '',
      });
      // A folder nested in another is matched exactly, not as a subfolder of the outer one
      expect(resolveAssetFolderPath('static/images/posts')).toEqual({
        folder: posts,
        subfolderPath: '',
      });
    });

    it('should find the deepest folder containing a subfolder path', () => {
      expect(resolveAssetFolderPath('static/images/2024/summer')).toEqual({
        folder: global,
        subfolderPath: '2024/summer',
      });
      expect(resolveAssetFolderPath('static/images/posts/2024')).toEqual({
        folder: posts,
        subfolderPath: '2024',
      });
    });

    it('should find a folder at the repository root', () => {
      const root = createFolder({ internalPath: '' });

      _allAssetFolders.current = [root];
      expect(resolveAssetFolderPath('uploads/2024')).toEqual({
        folder: root,
        subfolderPath: 'uploads/2024',
      });
    });

    it('should return undefined for an unknown path', () => {
      expect(resolveAssetFolderPath('content/posts')).toBeUndefined();
      expect(resolveAssetFolderPath('static/imagesets')).toBeUndefined();
    });

    it('should not match a subfolder of a folder that cannot be browsed', () => {
      _allAssetFolders.current = [relative];
      expect(resolveAssetFolderPath('content/docs')).toEqual({
        folder: relative,
        subfolderPath: '',
      });
      expect(resolveAssetFolderPath('content/docs/2024')).toBeUndefined();
    });
  });

  describe('browsingCmsFolder', () => {
    it('should tell whether the browsed folder is one the CMS is served from', () => {
      expect(browsingCmsFolder.current).toBe(false);

      _selectedAssetFolder.current = createFolder({ internalPath: 'static' });
      expect(browsingCmsFolder.current).toBe(false);

      selectedSubfolderPath.current = 'admin';
      expect(browsingCmsFolder.current).toBe(true);

      selectedSubfolderPath.current = 'admin/js';
      expect(browsingCmsFolder.current).toBe(true);
    });
  });

  describe('canAddAssets', () => {
    it('should be true for a folder that takes assets', () => {
      expect(canAddAssets.current).toBe(false);

      _selectedAssetFolder.current = createFolder();
      expect(canAddAssets.current).toBe(true);
    });

    it('should be false for a read-only folder, while locked, or in a CMS folder', () => {
      _selectedAssetFolder.current = createFolder({ readonly: true });
      expect(canAddAssets.current).toBe(false);

      _selectedAssetFolder.current = createFolder({ internalPath: 'static' });
      _assetsLocked.current = true;
      expect(canAddAssets.current).toBe(false);

      _assetsLocked.current = false;
      selectedSubfolderPath.current = 'admin';
      expect(canAddAssets.current).toBe(false);
    });
  });

  describe('browsedDirPath', () => {
    it('should be undefined when no folder is selected', () => {
      expect(browsedDirPath.current).toBeUndefined();
    });

    it('should be undefined for a folder that cannot be browsed', () => {
      _selectedAssetFolder.current = createFolder({ entryRelative: true });
      selectedSubfolderPath.current = '2024';
      expect(browsedDirPath.current).toBeUndefined();
    });

    it('should join the folder path and the subfolder path', () => {
      _selectedAssetFolder.current = createFolder();
      expect(browsedDirPath.current).toBe('static/images');

      selectedSubfolderPath.current = '2024/summer';
      expect(browsedDirPath.current).toBe('static/images/2024/summer');
    });

    it('should be the subfolder path for a folder at the repository root', () => {
      _selectedAssetFolder.current = createFolder({ internalPath: '' });
      expect(browsedDirPath.current).toBe('');

      selectedSubfolderPath.current = 'uploads';
      expect(browsedDirPath.current).toBe('uploads');
    });
  });

  describe('getAssetsInDir', () => {
    it('should list the assets right in the directory, leaving out the ones in its subfolders', () => {
      const assets = ['static/images/a.jpg', 'static/images/2024/b.jpg', 'static/c.jpg'].map(
        createAsset,
      );

      expect(getAssetsInDir({ dirPath: 'static/images', assets })).toEqual([assets[0]]);
    });

    it('should list the assets at the root for an empty directory path', () => {
      const assets = ['a.jpg', 'static/b.jpg'].map(createAsset);

      expect(getAssetsInDir({ dirPath: '', assets })).toEqual([assets[0]]);
    });
  });

  describe('getSubfolders', () => {
    it('should list the immediate subfolders from the asset paths, sorted by name', () => {
      const assets = [
        'static/images/photo.jpg',
        'static/images/b/photo.jpg',
        'static/images/a/photo.jpg',
        'static/images/a/deep/photo.jpg',
        'static/images/10/photo.jpg',
        'static/images/2/photo.jpg',
      ].map(createAsset);

      expect(getSubfolders({ dirPath: 'static/images', assets })).toEqual([
        { name: '2', path: 'static/images/2' },
        { name: '10', path: 'static/images/10' },
        { name: 'a', path: 'static/images/a' },
        { name: 'b', path: 'static/images/b' },
      ]);
      expect(getSubfolders({ dirPath: 'static/images/a', assets })).toEqual([
        { name: 'deep', path: 'static/images/a/deep' },
      ]);
      expect(getSubfolders({ dirPath: 'static/images/b', assets })).toEqual([]);
    });

    it('should list an empty folder kept with a Git config file', () => {
      _gitConfigFiles.current = [
        { path: '.gitattributes' },
        { path: 'static/images/empty/.gitkeep' },
        { path: 'content/.gitkeep' },
      ];

      expect(getSubfolders({ dirPath: 'static/images', assets: [] })).toEqual([
        { name: 'empty', path: 'static/images/empty' },
      ]);
    });

    it('should list the subfolders of the repository root', () => {
      _gitConfigFiles.current = [{ path: '.gitattributes' }, { path: 'content/.gitkeep' }];

      const assets = ['photo.jpg', 'uploads/photo.jpg'].map(createAsset);

      expect(getSubfolders({ dirPath: '', assets })).toEqual([
        { name: 'content', path: 'content' },
        { name: 'uploads', path: 'uploads' },
      ]);
    });

    it('should not list an asset folder nested in the folder for its Git config file', () => {
      const global = createFolder();
      const posts = createFolder({ collectionName: 'posts', internalPath: 'static/images/posts' });

      _allAssetFolders.current = [global, posts];
      _gitConfigFiles.current = [
        { path: 'static/images/empty/.gitkeep' },
        { path: 'static/images/posts/.gitkeep' },
        { path: 'static/images/posts/2024/.gitkeep' },
      ];

      // The assets of the nested folder aren’t the outer folder’s either
      expect(getSubfolders({ dirPath: 'static/images', assets: [] })).toEqual([
        { name: 'empty', path: 'static/images/empty' },
      ]);
      // The nested folder lists its own
      expect(getSubfolders({ dirPath: 'static/images/posts', assets: [] })).toEqual([
        { name: '2024', path: 'static/images/posts/2024' },
      ]);
    });

    it('should not take a folder with a longer name for a subfolder', () => {
      const assets = ['static/imagesets/photo.jpg'].map(createAsset);

      expect(getSubfolders({ dirPath: 'static/images', assets })).toEqual([]);
    });
  });

  describe('getSubfolderTree', () => {
    it('should list the subfolders of the top directory and those below it', () => {
      _gitConfigFiles.current = [{ path: 'static/images/empty/.gitkeep' }];

      const assets = [
        'static/images/photo.jpg',
        'static/images/b/photo.jpg',
        'static/images/a/photo.jpg',
        'static/images/a/deep/photo.jpg',
        'static/images/10/photo.jpg',
        'static/images/2/photo.jpg',
        'static/imagesets/photo.jpg',
        'static/images/a//photo.jpg',
      ].map(createAsset);

      const getTree = getSubfolderTree({ dirPath: 'static/images', assets });

      expect(getTree('static/images')).toEqual([
        { name: '2', path: 'static/images/2' },
        { name: '10', path: 'static/images/10' },
        { name: 'a', path: 'static/images/a' },
        { name: 'b', path: 'static/images/b' },
        { name: 'empty', path: 'static/images/empty' },
      ]);
      expect(getTree('static/images/a')).toEqual([{ name: 'deep', path: 'static/images/a/deep' }]);
      expect(getTree('static/images/a/deep')).toEqual([]);
      expect(getTree('static/images/b')).toEqual([]);
    });

    it('should list the subfolders of the repository root', () => {
      _gitConfigFiles.current = [{ path: '.gitattributes' }, { path: 'content/.gitkeep' }];

      const assets = ['photo.jpg', 'uploads/2024/photo.jpg'].map(createAsset);
      const getTree = getSubfolderTree({ dirPath: '', assets });

      expect(getTree('')).toEqual([
        { name: 'content', path: 'content' },
        { name: 'uploads', path: 'uploads' },
      ]);
      expect(getTree('uploads')).toEqual([{ name: '2024', path: 'uploads/2024' }]);
    });

    it('should not list an asset folder nested in the folder for its Git config file', () => {
      const global = createFolder();
      const posts = createFolder({ collectionName: 'posts', internalPath: 'static/images/posts' });

      _allAssetFolders.current = [global, posts];
      _gitConfigFiles.current = [
        { path: 'static/images/empty/.gitkeep' },
        { path: 'static/images/posts/2024/.gitkeep' },
      ];

      expect(getSubfolderTree({ dirPath: 'static/images', assets: [] })('static/images')).toEqual([
        { name: 'empty', path: 'static/images/empty' },
      ]);
    });
  });

  describe('listSubfolders', () => {
    it('should list the immediate subfolders of a directory, sorted by name', () => {
      expect(
        listSubfolders({
          dirPath: 'static/images',
          paths: [
            'static/images/photo.jpg',
            'static/images/zoo/lion.jpg',
            'static/images/animals/cats/tabby.jpg',
            'static/images/animals/dog.jpg',
          ],
        }),
      ).toEqual([
        { name: 'animals', path: 'static/images/animals' },
        { name: 'zoo', path: 'static/images/zoo' },
      ]);
    });

    it('should list the subfolders of the root', () => {
      expect(
        listSubfolders({ dirPath: '', paths: ['a.jpg', 'images/b.jpg', 'docs/c.pdf'] }),
      ).toEqual([
        { name: 'docs', path: 'docs' },
        { name: 'images', path: 'images' },
      ]);
    });

    it('should list an empty folder kept by a placeholder', () => {
      expect(listSubfolders({ dirPath: 'uploads', paths: ['uploads/empty/'] })).toEqual([
        { name: 'empty', path: 'uploads/empty' },
      ]);
    });

    it('should leave out the paths outside the directory', () => {
      expect(
        listSubfolders({
          dirPath: 'static/images',
          paths: ['static/imagesets/a/b.jpg', 'static/other/c.jpg', 'static/images/'],
        }),
      ).toEqual([]);
    });

    it('should skip an empty path segment', () => {
      expect(listSubfolders({ dirPath: 'uploads', paths: ['uploads//a.jpg'] })).toEqual([]);
    });
  });

  describe('getTakenNames', () => {
    const subfolders = [
      { name: 'archive', path: 'images/archive' },
      { name: '2024', path: 'images/2024' },
    ];

    const fileNames = ['hero.png', 'logo.svg'];

    it('should list the subfolder and file names', () => {
      expect(getTakenNames({ subfolders, fileNames })).toEqual([
        'archive',
        '2024',
        'hero.png',
        'logo.svg',
      ]);
    });

    it('should leave out the subfolder being renamed', () => {
      expect(getTakenNames({ subfolders, fileNames, exclude: '2024' })).toEqual([
        'archive',
        'hero.png',
        'logo.svg',
      ]);
    });

    it('should take the names leading to the asset folders nested in the directory', () => {
      _allAssetFolders.current = [
        createFolder({ internalPath: undefined }),
        createFolder({ internalPath: '' }),
        createFolder({ internalPath: 'images' }),
        createFolder({ internalPath: 'images/projects', collectionName: 'projects' }),
        createFolder({ internalPath: 'images/blog/covers', collectionName: 'blog' }),
        createFolder({ internalPath: 'images/{{slug}}', hasTemplateTags: true }),
        createFolder({ internalPath: 'static/images', collectionName: 'pages' }),
      ];

      expect(getTakenNames({ subfolders, fileNames, dirPath: 'images' })).toEqual([
        'archive',
        '2024',
        'hero.png',
        'logo.svg',
        'blog',
        'projects',
      ]);
      // Nothing is nested in a directory without a configured folder below it
      expect(getTakenNames({ subfolders: [], fileNames: [], dirPath: 'images/2024' })).toEqual([]);

      _allAssetFolders.current = [];
    });
  });

  describe('getFolderNamesInDir', () => {
    it('should list the folders holding assets or Git config files, and nested asset folders', async () => {
      const { allAssets } = await import('$lib/services/assets/state');

      allAssets.current = [
        createAsset('images/a.png'),
        createAsset('images/2024/b.png'),
        createAsset('images/blog/2023/c.png'),
        createAsset('other/d.png'),
      ];
      _gitConfigFiles.current = [{ path: 'images/empty/.gitkeep' }];
      _allAssetFolders.current = [
        createFolder({ internalPath: 'images' }),
        createFolder({ internalPath: 'images/projects', collectionName: 'projects' }),
      ];

      expect(getFolderNamesInDir('images')).toEqual(['2024', 'blog', 'empty', 'projects']);
      expect(getFolderNamesInDir('images/2024')).toEqual([]);

      allAssets.current = [];
      _gitConfigFiles.current = [];
      _allAssetFolders.current = [];
    });
  });

  describe('getNonAssetFileNamesInDir', () => {
    it('should list the entry and Git config files right in the directory', async () => {
      const { allEntries } = await import('$lib/services/contents');

      allEntries.current = /** @type {any[]} */ ([
        {
          locales: {
            en: { path: 'content/posts/hello/index.md' },
            ja: { path: 'content/posts/hello/index.ja.md' },
          },
        },
        { locales: { _default: { path: 'content/posts/other/index.md' } } },
      ]);
      _gitConfigFiles.current = [{ path: 'content/posts/hello/.gitkeep' }];

      expect(getNonAssetFileNamesInDir('content/posts/hello')).toEqual([
        'index.md',
        'index.ja.md',
        '.gitkeep',
      ]);
      expect(getNonAssetFileNamesInDir('content/posts')).toEqual([]);

      allEntries.current = [];
      _gitConfigFiles.current = [];
    });
  });

  describe('getFolderBreadcrumbItems', () => {
    it('should return no item at the root', () => {
      const onBrowse = vi.fn();

      expect(
        getFolderBreadcrumbItems({ rootLabel: 'Media', subfolderNames: [], onBrowse }),
      ).toEqual([]);
    });

    it('should lead each ancestor back to itself, ending with the subfolder being browsed', () => {
      const onBrowse = vi.fn();

      const items = getFolderBreadcrumbItems({
        rootLabel: 'Media',
        subfolderNames: ['2024', 'summer', 'beach'],
        onBrowse,
      });

      expect(items.map(({ label }) => label)).toEqual(['Media', '2024', 'summer', 'beach']);
      expect(items.at(-1)).toEqual({ label: 'beach' });

      items[0].onClick?.();
      expect(onBrowse).toHaveBeenLastCalledWith({ depth: 0, path: '' });
      items[2].onClick?.();
      expect(onBrowse).toHaveBeenLastCalledWith({ depth: 2, path: '2024/summer' });
    });
  });

  describe('getUploadDirPath', () => {
    it('should join the folder path and the subfolder path', () => {
      expect(getUploadDirPath({ folder: createFolder(), files: [] })).toBe('static/images');
      expect(getUploadDirPath({ folder: createFolder(), subfolderPath: '2024', files: [] })).toBe(
        'static/images/2024',
      );
      expect(
        getUploadDirPath({
          folder: createFolder({ internalPath: '' }),
          subfolderPath: '2024',
          files: [],
        }),
      ).toBe('2024');
    });

    it('should be undefined when the folder has no path', () => {
      expect(getUploadDirPath({ folder: undefined, files: [] })).toBeUndefined();
      expect(
        getUploadDirPath({ folder: createFolder({ internalPath: undefined }), files: [] }),
      ).toBeUndefined();
    });
  });

  describe('formatSubfolderName', () => {
    it('should sanitize the name', () => {
      expect(formatSubfolderName('  Summer  Photos ')).toBe('Summer Photos');
      expect(formatSubfolderName('a/b\\c:d')).toBe('abcd');
    });

    it('should rename a name Windows reserves for a device', () => {
      expect(formatSubfolderName('con')).toBe('con-1');
      _config.slugify_filename = true;
      // Slugifying can leave a reserved name
      expect(formatSubfolderName('Aux!')).toBe('aux-1');
    });

    it('should slugify the whole name when the option is enabled', () => {
      _config.slugify_filename = true;
      expect(formatSubfolderName('Summer Photos')).toBe('summer-photos');
      // A dot doesn’t start an extension, which a file name would keep as is, space and all
      expect(formatSubfolderName('Release 2.0 Assets')).toBe('release-2.0-assets');
      // Nothing usable is left, rather than a random fallback
      expect(formatSubfolderName('???')).toBe('');
    });
  });

  describe('validateSubfolderName', () => {
    const takenNames = ['2024', 'Photo.jpg'];

    it('should accept a new name', () => {
      expect(validateSubfolderName({ name: 'summer', takenNames })).toBeUndefined();
      expect(validateSubfolderName({ name: ' summer 2024 ', takenNames })).toBeUndefined();
    });

    it('should reject the name of a folder the CMS is usually served from', () => {
      expect(validateSubfolderName({ name: 'admin', takenNames })).toBe('reserved');
      expect(validateSubfolderName({ name: ' CMS ', takenNames })).toBe('reserved');
      expect(validateSubfolderName({ name: 'admins', takenNames })).toBeUndefined();
    });

    it('should reject an empty name', () => {
      expect(validateSubfolderName({ name: '', takenNames })).toBe('empty');
      expect(validateSubfolderName({ name: '   ', takenNames })).toBe('empty');
    });

    it('should reject a name with a slash, a leading dot or nothing usable', () => {
      expect(validateSubfolderName({ name: 'a/b', takenNames })).toBe('invalid');
      expect(validateSubfolderName({ name: '.hidden', takenNames })).toBe('invalid');
      expect(validateSubfolderName({ name: '???', takenNames })).toBe('invalid');
    });

    it('should reject a leading dot even when slugification removes it', () => {
      _config.slugify_filename = true;
      expect(validateSubfolderName({ name: '.hidden', takenNames })).toBe('invalid');
      _config.slugify_filename = false;
    });

    it('should reject a name taken by a folder or file, regardless of case', () => {
      expect(validateSubfolderName({ name: '2024', takenNames })).toBe('duplicate');
      expect(validateSubfolderName({ name: 'photo.JPG', takenNames })).toBe('duplicate');
    });
  });
});
