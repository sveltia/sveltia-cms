import { describe, expect, test, vi } from 'vitest';

import { getFolderPublicPath } from '$lib/services/assets/info';
import { isCmsFolderPath } from '$lib/services/assets/reserved';
import { getStockAssetMediaLibraryOptions } from '$lib/services/integrations/media-libraries/stock';
import { createMockAssetFolder } from '$lib/test/factories';

import {
  createEditedAsset,
  getDefaultLibraryFolderKey,
  getDefaultLibraryName,
  getDroppedAssetsWithEdited,
  getDroppedResources,
  getFirstDefaultLibraryName,
  getInitialLibraryName,
  getInsertedResources,
  getLocationResources,
  getPickedFolderPublicPaths,
  getRedirectedUploadFolder,
  getRetrievalLibraryName,
  getSelectionWithEditedAsset,
  getSelectionWithResource,
  getStockAssetProviderEntries,
  getUnsavedAssetSubfolderPath,
  getUploadTarget,
  isFolderOffered,
  sortServicesByName,
  trackInsertedExternalAssets,
} from './select-assets-dialog.svelte';

vi.mock('$lib/services/assets/info', () => ({
  createDisplayBlobURL: vi.fn(async () => 'blob:edited'),
  getFolderPublicPath: vi.fn(
    ({ folder, subfolderPath }) =>
      `${folder.publicPath}${subfolderPath ? `/${subfolderPath}` : ''}`,
  ),
}));

vi.mock('$lib/services/assets/reserved', () => ({
  isCmsFolderPath: vi.fn(() => false),
}));

vi.mock('$lib/services/integrations/media-libraries/stock', () => ({
  allStockAssetProviders: {
    pexels: { serviceLabel: 'Pexels', hotlinking: false },
    picsum: { serviceLabel: 'Lorem Picsum', hotlinking: true },
    pixabay: { serviceLabel: 'Pixabay', hotlinking: false },
    unsplash: { serviceLabel: 'Unsplash', hotlinking: true },
  },
  getStockAssetMediaLibraryOptions: vi.fn(() => ({ providers: [] })),
}));

/**
 * @import {
 * Asset,
 * AssetFolderInfo,
 * AssetLibraryFolderMap,
 * MediaLibraryService,
 * } from '$lib/types/private';
 */

/** @type {AssetFolderInfo} */
const browsableFolder = createMockAssetFolder({
  internalPath: 'static/images',
  publicPath: '/images',
});

/** @type {AssetFolderInfo} */
const entryRelativeFolder = { ...browsableFolder, collectionName: 'posts', entryRelative: true };

describe('sortServicesByName()', () => {
  test('sorts service entries by label, ignoring case', () => {
    const entries = /** @type {[string, { serviceLabel: string }][]} */ ([
      ['b', { serviceLabel: 'unsplash' }],
      ['a', { serviceLabel: 'Pexels' }],
      ['c', { serviceLabel: 'Cloudinary' }],
    ]);

    expect(entries.sort(sortServicesByName).map(([id]) => id)).toEqual(['c', 'a', 'b']);
  });
});

describe('getDefaultLibraryName()', () => {
  test('prefixes the folder key', () => {
    expect(getDefaultLibraryName('collection')).toBe('default-collection');
    expect(getDefaultLibraryName('assets:icons')).toBe('default-assets:icons');
  });
});

describe('getDefaultLibraryFolderKey()', () => {
  test('returns the folder key of a repository location', () => {
    expect(getDefaultLibraryFolderKey('default-collection')).toBe('collection');
    expect(getDefaultLibraryFolderKey('default-assets:icons')).toBe('assets:icons');
  });

  test('returns undefined for another location', () => {
    expect(getDefaultLibraryFolderKey('unsplash')).toBeUndefined();
    expect(getDefaultLibraryFolderKey('')).toBeUndefined();
  });
});

describe('isFolderOffered()', () => {
  test('offers an enabled folder', () => {
    expect(isFolderOffered({ folder: entryRelativeFolder, enabled: true }, false)).toBe(true);
    expect(isFolderOffered({ folder: entryRelativeFolder, enabled: false }, false)).toBe(false);
  });

  test('only offers a folder that can be browsed for folder selection', () => {
    expect(isFolderOffered({ folder: browsableFolder, enabled: true }, true)).toBe(true);
    expect(isFolderOffered({ folder: entryRelativeFolder, enabled: true }, true)).toBe(false);
    expect(isFolderOffered({ folder: undefined, enabled: true }, true)).toBe(false);
  });
});

describe('getFirstDefaultLibraryName()', () => {
  /** @type {AssetLibraryFolderMap} */
  const assetLibraryFolderMap = {
    field: { folder: undefined, enabled: false },
    entry: { folder: entryRelativeFolder, enabled: true },
    global: { folder: browsableFolder, enabled: true },
  };

  test('returns the first offered folder', () => {
    expect(
      getFirstDefaultLibraryName({
        assetLibraryFolderMap,
        isDefaultLibraryEnabled: true,
        selectFolder: false,
      }),
    ).toBe('default-entry');
    expect(
      getFirstDefaultLibraryName({
        assetLibraryFolderMap,
        isDefaultLibraryEnabled: true,
        selectFolder: true,
      }),
    ).toBe('default-global');
  });

  test('returns `undefined` without an offered folder', () => {
    expect(
      getFirstDefaultLibraryName({
        assetLibraryFolderMap,
        isDefaultLibraryEnabled: false,
        selectFolder: false,
      }),
    ).toBeUndefined();
    expect(
      getFirstDefaultLibraryName({
        assetLibraryFolderMap: { field: { folder: undefined, enabled: false } },
        isDefaultLibraryEnabled: true,
        selectFolder: false,
      }),
    ).toBeUndefined();
  });
});

describe('getInitialLibraryName()', () => {
  /** @type {AssetLibraryFolderMap} */
  const assetLibraryFolderMap = {
    field: { folder: undefined, enabled: false },
    entry: { folder: undefined, enabled: false },
    global: { folder: browsableFolder, enabled: true },
  };

  const cloud = /** @type {[string, MediaLibraryService]} */ (['cloudinary', {}]);
  const stock = /** @type {[string, MediaLibraryService]} */ (['pexels', {}]);

  const args = {
    assetLibraryFolderMap,
    isDefaultLibraryEnabled: true,
    selectFolder: false,
    hasPendingFiles: false,
    cloudServiceEntries: [cloud],
    externalServiceEntries: [cloud, stock].reverse(),
  };

  test('selects the first repository folder offered', () => {
    expect(getInitialLibraryName({ ...args, hasPendingFiles: true })).toBe('default-global');
  });

  test('selects the first cloud storage service for pending files', () => {
    expect(
      getInitialLibraryName({ ...args, isDefaultLibraryEnabled: false, hasPendingFiles: true }),
    ).toBe('cloudinary');
    // Without a cloud storage service, the first external service is selected
    expect(
      getInitialLibraryName({
        ...args,
        isDefaultLibraryEnabled: false,
        hasPendingFiles: true,
        cloudServiceEntries: [],
      }),
    ).toBe('pexels');
  });

  test('selects the first external service otherwise', () => {
    expect(getInitialLibraryName({ ...args, isDefaultLibraryEnabled: false })).toBe('pexels');
  });

  test('selects the first location marked as the default that’s offered', () => {
    expect(getInitialLibraryName({ ...args, preferredLibraryNames: ['cloudinary'] })).toBe(
      'cloudinary',
    );
    // The default library stands for the first repository folder
    expect(
      getInitialLibraryName({ ...args, preferredLibraryNames: ['default', 'cloudinary'] }),
    ).toBe('default-global');
    // A location that isn’t offered, e.g. when a folder is to be selected, is skipped
    expect(
      getInitialLibraryName({ ...args, preferredLibraryNames: ['aws_s3', 'cloudinary'] }),
    ).toBe('cloudinary');
    expect(
      getInitialLibraryName({
        ...args,
        isDefaultLibraryEnabled: false,
        preferredLibraryNames: ['default', 'cloudinary'],
      }),
    ).toBe('cloudinary');
    expect(
      getInitialLibraryName({
        ...args,
        cloudServiceEntries: [],
        preferredLibraryNames: ['cloudinary'],
      }),
    ).toBe('default-global');
  });

  test('skips a marked service that can’t take the pending files', () => {
    const uploader = /** @type {[string, MediaLibraryService]} */ (
      /** @type {unknown} */ (['aws_s3', { upload: vi.fn() }])
    );

    expect(
      getInitialLibraryName({
        ...args,
        isDefaultLibraryEnabled: false,
        hasPendingFiles: true,
        cloudServiceEntries: [uploader, cloud],
        preferredLibraryNames: ['cloudinary', 'aws_s3'],
      }),
    ).toBe('aws_s3');
  });

  test('selects nothing without any location', () => {
    expect(
      getInitialLibraryName({
        ...args,
        isDefaultLibraryEnabled: false,
        cloudServiceEntries: [],
        externalServiceEntries: [],
      }),
    ).toBe('');
  });
});

describe('getRedirectedUploadFolder()', () => {
  const datedFolder = createMockAssetFolder({
    collectionName: 'posts',
    internalPath: 'static/uploads/{{year}}/{{month}}',
    hasTemplateTags: true,
  });

  /** @type {AssetLibraryFolderMap} */
  const assetLibraryFolderMap = {
    field: { folder: undefined, enabled: false },
    entry: { folder: datedFolder, enabled: false },
    collection: { folder: datedFolder, enabled: false },
    global: { folder: browsableFolder, enabled: true },
  };

  test('redirects a file uploaded at the root of Global Assets to the dated folder', () => {
    expect(getRedirectedUploadFolder({ assetLibraryFolderMap, folderKey: 'global' })).toBe(
      datedFolder,
    );
    expect(
      getRedirectedUploadFolder({ assetLibraryFolderMap, folderKey: 'global', subfolderPath: '' }),
    ).toBe(datedFolder);
  });

  test('uploads to the directory being browsed otherwise', () => {
    // A subfolder the user has opened
    expect(
      getRedirectedUploadFolder({
        assetLibraryFolderMap,
        folderKey: 'global',
        subfolderPath: '2025',
      }),
    ).toBeUndefined();
    // Another folder
    expect(
      getRedirectedUploadFolder({ assetLibraryFolderMap, folderKey: 'collection' }),
    ).toBeUndefined();
    expect(getRedirectedUploadFolder({ assetLibraryFolderMap, folderKey: undefined })).toBe(
      undefined,
    );
    // The dated folder is offered on its own
    expect(
      getRedirectedUploadFolder({
        assetLibraryFolderMap: {
          ...assetLibraryFolderMap,
          entry: { folder: datedFolder, enabled: true },
        },
        folderKey: 'global',
      }),
    ).toBeUndefined();
    // The field’s folder has no template tags
    expect(
      getRedirectedUploadFolder({
        assetLibraryFolderMap: {
          ...assetLibraryFolderMap,
          entry: { folder: undefined, enabled: false },
          collection: { folder: undefined, enabled: false },
        },
        folderKey: 'global',
      }),
    ).toBeUndefined();
    // Global Assets isn’t offered
    expect(
      getRedirectedUploadFolder({
        assetLibraryFolderMap: {
          ...assetLibraryFolderMap,
          global: { folder: browsableFolder, enabled: false },
        },
        folderKey: 'global',
      }),
    ).toBeUndefined();
    expect(
      getRedirectedUploadFolder({
        assetLibraryFolderMap: { entry: assetLibraryFolderMap.entry },
        folderKey: 'global',
      }),
    ).toBeUndefined();
    // The field has a folder of its own
    expect(
      getRedirectedUploadFolder({
        assetLibraryFolderMap: {
          ...assetLibraryFolderMap,
          field: { folder: browsableFolder, enabled: true },
        },
        folderKey: 'global',
      }),
    ).toBeUndefined();
  });
});

describe('getUploadTarget()', () => {
  const datedFolder = createMockAssetFolder({
    internalPath: 'static/images/{{year}}/{{month}}',
    hasTemplateTags: true,
  });

  /** @type {Asset[]} */
  const browsedDirAssets = [
    /** @type {Asset} */ ({ path: 'static/images/a.png', name: 'a.png', folder: browsableFolder }),
    // A file pending for the dated folder, listed at the root
    /** @type {Asset} */ ({
      path: 'static/images/b.png',
      name: 'b.png',
      folder: datedFolder,
      unsaved: true,
    }),
  ];

  /** @type {Asset[]} */
  const redirectedFolderAssets = [
    /** @type {Asset} */ ({
      path: 'static/images/2026/12/c.png',
      name: 'c.png',
      folder: datedFolder,
    }),
  ];

  test('uploads to the selected folder, clashing with the assets saved there', () => {
    expect(
      getUploadTarget({
        selectedFolder: browsableFolder,
        redirectedFolder: undefined,
        browsedDirAssets,
        redirectedFolderAssets: [],
      }),
    ).toEqual({ folder: browsableFolder, clashCandidates: [browsedDirAssets[0]] });
  });

  test('uploads to the redirected folder, clashing with the assets in it', () => {
    expect(
      getUploadTarget({
        selectedFolder: browsableFolder,
        redirectedFolder: datedFolder,
        browsedDirAssets,
        redirectedFolderAssets,
      }),
    ).toEqual({ folder: datedFolder, clashCandidates: redirectedFolderAssets });
  });
});

describe('getRetrievalLibraryName()', () => {
  const collectionFolder = createMockAssetFolder({
    collectionName: 'posts',
    internalPath: 'static/posts',
  });

  /** @type {AssetLibraryFolderMap} */
  const assetLibraryFolderMap = {
    field: { folder: undefined, enabled: false },
    entry: { folder: undefined, enabled: false },
    collection: { folder: collectionFolder, enabled: true },
    global: { folder: browsableFolder, enabled: true },
  };

  const cloudinary = /** @type {[string, MediaLibraryService]} */ (['cloudinary', {}]);
  const s3 = /** @type {[string, any]} */ (['aws-s3', { upload: vi.fn() }]);
  const r2 = /** @type {[string, any]} */ (['cloudflare-r2', { upload: vi.fn() }]);

  const args = {
    assetLibraryFolderMap,
    isDefaultLibraryEnabled: true,
    cloudServiceEntries: [cloudinary],
  };

  test('selects the field’s default repository folder', () => {
    expect(getRetrievalLibraryName(args)).toBe('default-collection');
  });

  test('selects the entry folder with template tags even if the field has none', () => {
    const entryFolder = createMockAssetFolder({
      internalPath: 'a/{{slug}}',
      hasTemplateTags: true,
    });

    expect(
      getRetrievalLibraryName({
        ...args,
        assetLibraryFolderMap: {
          ...assetLibraryFolderMap,
          entry: { folder: entryFolder, enabled: true },
        },
      }),
    ).toBe('default-entry');
    // Not offered in the dialog, as Global Assets lists its assets, where the file goes then
    expect(
      getRetrievalLibraryName({
        ...args,
        assetLibraryFolderMap: {
          ...assetLibraryFolderMap,
          entry: { folder: entryFolder, enabled: false },
        },
      }),
    ).toBe('default-global');
    // Nor Global Assets
    expect(
      getRetrievalLibraryName({
        ...args,
        assetLibraryFolderMap: {
          ...assetLibraryFolderMap,
          entry: { folder: entryFolder, enabled: false },
          global: { folder: browsableFolder, enabled: false },
        },
      }),
    ).toBeUndefined();
  });

  test('returns nothing if the repository folder can’t take the file', () => {
    expect(getRetrievalLibraryName({ ...args, isDefaultLibraryEnabled: false })).toBeUndefined();
    expect(
      getRetrievalLibraryName({
        ...args,
        assetLibraryFolderMap: {
          collection: { folder: { ...collectionFolder, readonly: true }, enabled: true },
        },
      }),
    ).toBeUndefined();
    expect(getRetrievalLibraryName({ ...args, assetLibraryFolderMap: {} })).toBeUndefined();

    // A folder the CMS itself is served from
    vi.mocked(isCmsFolderPath).mockReturnValueOnce(true);
    expect(getRetrievalLibraryName(args)).toBeUndefined();
    expect(isCmsFolderPath).toHaveBeenCalledWith('static/posts');
    // A folder without a fixed path
    expect(
      getRetrievalLibraryName({
        ...args,
        assetLibraryFolderMap: {
          collection: { folder: { ...collectionFolder, internalPath: undefined }, enabled: true },
        },
      }),
    ).toBe('default-collection');
  });

  test('returns nothing if the location is ambiguous', () => {
    expect(getRetrievalLibraryName({ ...args, cloudServiceEntries: [s3] })).toBeUndefined();
    expect(
      getRetrievalLibraryName({
        ...args,
        isDefaultLibraryEnabled: false,
        cloudServiceEntries: [s3, r2],
      }),
    ).toBeUndefined();
  });

  test('selects the location marked with the `default` option', () => {
    expect(
      getRetrievalLibraryName({
        ...args,
        cloudServiceEntries: [s3, r2],
        preferredLibraryNames: ['cloudflare-r2'],
      }),
    ).toBe('cloudflare-r2');
    expect(
      getRetrievalLibraryName({
        ...args,
        cloudServiceEntries: [s3, r2],
        preferredLibraryNames: ['default'],
      }),
    ).toBe('default-collection');
  });

  test('selects the only cloud storage service that can upload', () => {
    expect(
      getRetrievalLibraryName({
        ...args,
        isDefaultLibraryEnabled: false,
        cloudServiceEntries: [cloudinary, s3],
      }),
    ).toBe('aws-s3');
  });
});

describe('getStockAssetProviderEntries()', () => {
  test('returns nothing for folder selection', () => {
    vi.mocked(getStockAssetMediaLibraryOptions).mockReturnValue({ providers: ['picsum'] });

    expect(
      getStockAssetProviderEntries({ selectFolder: true, isDefaultLibraryEnabled: true }),
    ).toEqual([]);
    expect(getStockAssetMediaLibraryOptions).not.toHaveBeenCalled();
  });

  test('returns the configured providers, sorted by name', () => {
    const fieldConfig = /** @type {any} */ ({ name: 'image', widget: 'image' });

    vi.mocked(getStockAssetMediaLibraryOptions).mockReturnValue({
      providers: ['unsplash', 'pexels', 'picsum'],
    });

    expect(
      getStockAssetProviderEntries({
        fieldConfig,
        selectFolder: false,
        isDefaultLibraryEnabled: true,
      }).map(([id]) => id),
    ).toEqual(['picsum', 'pexels', 'unsplash']);
    expect(getStockAssetMediaLibraryOptions).toHaveBeenCalledWith({ fieldConfig });
  });

  test('requires the default library for a provider without hotlinking', () => {
    vi.mocked(getStockAssetMediaLibraryOptions).mockReturnValue({
      providers: ['unsplash', 'pexels', 'picsum'],
    });

    expect(
      getStockAssetProviderEntries({ selectFolder: false, isDefaultLibraryEnabled: false }).map(
        ([id]) => id,
      ),
    ).toEqual(['picsum', 'unsplash']);
  });

  test('defaults to no providers', () => {
    vi.mocked(getStockAssetMediaLibraryOptions).mockReturnValue(/** @type {any} */ ({}));

    expect(
      getStockAssetProviderEntries({ selectFolder: false, isDefaultLibraryEnabled: true }),
    ).toEqual([]);
  });
});

describe('getPickedFolderPublicPaths()', () => {
  const args = {
    selectFolder: true,
    browsingSubfolders: true,
    folder: browsableFolder,
    basePath: 'static/images',
    subfolderPath: '',
    selectedSubfolderPaths: [],
  };

  test('returns nothing unless a folder is picked from a folder being browsed', () => {
    expect(getPickedFolderPublicPaths({ ...args, selectFolder: false })).toEqual([]);
    expect(getPickedFolderPublicPaths({ ...args, browsingSubfolders: false })).toEqual([]);
    expect(getFolderPublicPath).not.toHaveBeenCalled();
  });

  test('returns the directory being browsed without a selection', () => {
    expect(getPickedFolderPublicPaths(args)).toEqual(['/images']);
    expect(getPickedFolderPublicPaths({ ...args, subfolderPath: '2024/summer' })).toEqual([
      '/images/2024/summer',
    ]);
  });

  test('returns the selected subfolders', () => {
    expect(
      getPickedFolderPublicPaths({
        ...args,
        subfolderPath: '2024',
        selectedSubfolderPaths: ['static/images/2024/summer', 'static/images/2025'],
      }),
    ).toEqual(['/images/2024/summer', '/images/2025']);
    expect(getFolderPublicPath).toHaveBeenCalledWith({
      folder: browsableFolder,
      subfolderPath: '2024/summer',
    });
  });
});

describe('getUnsavedAssetSubfolderPath()', () => {
  const asset = /** @type {Asset} */ ({ path: 'static/images/2024/summer/photo.jpg' });

  test('returns the subfolder below the target folder', () => {
    expect(getUnsavedAssetSubfolderPath(asset, 'static/images')).toBe('2024/summer');
    expect(getUnsavedAssetSubfolderPath(asset, 'static/images/2024/summer')).toBe('');
  });

  test('returns an empty string without a target folder', () => {
    expect(getUnsavedAssetSubfolderPath(asset, undefined)).toBe('');
  });
});

describe('getDroppedResources()', () => {
  test('should select each asset once', () => {
    const pending = /** @type {any} */ ({ unsaved: true, blobURL: 'blob:pending', path: 'a.png' });
    const dropped = /** @type {any} */ ({ unsaved: true, blobURL: 'blob:dropped', path: 'a.png' });

    expect(
      getDroppedResources([
        { asset: pending, replace: false },
        { asset: dropped, replace: true },
        { asset: pending, replace: false },
      ]),
    ).toEqual([
      { asset: pending, replace: false },
      { asset: dropped, replace: true },
    ]);
  });
});

describe('createEditedAsset()', () => {
  const file = new File(['edited'], 'a.png', { type: 'image/png' });

  const edit = {
    size: { width: 2, height: 1 },
    region: { x: 0, y: 0, width: 1, height: 1, angle: 0 },
  };

  const dropped = /** @type {any} */ ({
    unsaved: true,
    blobURL: 'blob:dropped',
    path: 'images/a.png',
    name: 'a.png',
    replace: true,
    sha: 'old',
    size: 1,
    file: new File(['old'], 'a.png', { type: 'image/png' }),
  });

  const edited = {
    file: expect.any(File),
    blobURL: 'blob:edited',
    sha: expect.stringMatching(/^[\da-f]{40}$/),
    size: file.size,
  };

  test('creates an asset saved like the dropped file', async () => {
    const result = await createEditedAsset({
      // The asset is listed under another name
      asset: { ...dropped, path: 'images/a-1.png', name: 'a-1.png' },
      file,
      edit,
      droppedAssets: [{ ...dropped, blobURL: 'blob:another' }, dropped],
    });

    expect(result).toEqual({ ...dropped, ...edited });
  });

  test('creates a copy of a file in the entry draft', async () => {
    // The file name template is already filled in the listed name
    const pending = { ...dropped, blobURL: 'blob:pending', name: '2026-a.png' };

    const result = await createEditedAsset({
      asset: pending,
      file: new File([file], '2026-a.png', { type: 'image/png' }),
      edit,
      droppedAssets: [dropped],
    });

    expect(result).toEqual({ ...pending, ...edited, replace: false });
    expect(result.file?.name).toBe('a.png');
    expect(await result.file?.text()).toBe('edited');
  });
});

describe('createEditedAsset() with metadata', () => {
  const file = new File(['edited'], 'a.png', { type: 'image/png' });
  const credit = 'Photo by Jane';

  const edit = {
    size: { width: 400, height: 200 },
    // The right half
    region: { x: 100, y: 0, width: 200, height: 200, angle: 0 },
  };

  test.each([
    [
      { credit, focus: { x: 80, y: 20 } },
      { credit, focus: { x: 60, y: 20 } },
    ],
    // The spot has been cropped out
    [{ credit, focus: { x: 20, y: 20 } }, { credit }],
    [{ credit }, { credit }],
  ])('keeps the metadata %o', async (unsavedMetadata, expected) => {
    const asset = /** @type {any} */ ({
      unsaved: true,
      blobURL: 'blob:a',
      path: 'a.png',
      file,
      unsavedMetadata,
    });

    const copy = await createEditedAsset({ asset, file, edit, droppedAssets: [] });

    expect(copy.unsavedMetadata).toEqual(expected);
    expect(
      getInsertedResources({ resources: [{ asset: copy }], targetFolderPath: '' })[0].metadata,
    ).toEqual(expected);
  });
});

describe('getDroppedAssetsWithEdited()', () => {
  const asset = /** @type {any} */ ({ unsaved: true, blobURL: 'blob:a', path: 'a.png' });
  const another = { ...asset, blobURL: 'blob:b' };
  const editedAsset = { ...asset, blobURL: 'blob:edited' };

  test('replaces a dropped file', () => {
    expect(
      getDroppedAssetsWithEdited({ droppedAssets: [another, asset], asset, editedAsset }),
    ).toEqual([another, editedAsset]);
  });

  test('adds the copy of a file in the entry draft', () => {
    expect(getDroppedAssetsWithEdited({ droppedAssets: [another], asset, editedAsset })).toEqual([
      another,
      editedAsset,
    ]);
  });
});

describe('getSelectionWithEditedAsset()', () => {
  const asset = /** @type {any} */ ({ unsaved: true, blobURL: 'blob:a', path: 'a.png' });
  const editedAsset = /** @type {any} */ ({ ...asset, blobURL: 'blob:edited', replace: true });
  const others = [{ url: 'https://example.com/b.png' }, { asset: { ...asset, blobURL: 'blob:c' } }];

  test('replaces the original', () => {
    expect(
      getSelectionWithEditedAsset({
        resources: [others[0], { asset, replace: true }, others[1]],
        asset,
        editedAsset,
        multiple: true,
      }),
    ).toEqual([others[0], { asset: editedAsset, replace: true }, others[1]]);
  });

  test('selects the edited image if the original wasn’t selected', () => {
    expect(
      getSelectionWithEditedAsset({ resources: others, asset, editedAsset, multiple: true }),
    ).toEqual([...others, { asset: editedAsset, replace: true }]);
    expect(getSelectionWithEditedAsset({ resources: [others[1]], asset, editedAsset })).toEqual([
      { asset: editedAsset, replace: true },
    ]);
  });
});

describe('getInsertedResources()', () => {
  test('copies the resources other than unsaved assets', () => {
    const savedAsset = /** @type {Asset} */ ({
      path: 'static/images/a.jpg',
      folder: browsableFolder,
    });

    const resources = [{ asset: savedAsset }, { url: 'https://example.com/b.jpg' }];
    const result = getInsertedResources({ resources, targetFolderPath: 'static/images' });

    expect(result).toEqual(resources);
    expect(result[0]).not.toBe(resources[0]);
  });

  test('turns an unsaved asset into the file to be saved', () => {
    const file = new File(['x'], 'photo.jpg');

    const unsavedAsset = /** @type {Asset} */ ({
      path: 'static/images/2024/photo.jpg',
      folder: browsableFolder,
      file,
      unsaved: true,
    });

    const [result] = getInsertedResources({
      resources: [{ asset: unsavedAsset, replace: true }],
      targetFolderPath: 'static/images',
    });

    expect(result).toEqual({
      file,
      folder: browsableFolder,
      subfolderPath: '2024',
      replace: true,
    });
    // The file is passed as is rather than cloned
    expect(result.file).toBe(file);
    expect(result.folder).not.toBe(browsableFolder);
  });
});

describe('getSelectionWithResource()', () => {
  const a = { url: 'https://example.com/a.jpg' };
  const b = { url: 'https://example.com/b.jpg' };
  const c = { url: 'https://example.com/c.jpg' };
  /**
   * Check if a resource is the same as `b`.
   * @param {{ url?: string }} r Resource.
   * @returns {boolean} Result.
   */
  const isSameAsB = (r) => r.url === b.url;

  test('replaces a single selection, including picks no longer listed', () => {
    expect(getSelectionWithResource({ resources: [a], resource: b, isSame: isSameAsB })).toEqual([
      b,
    ]);
    expect(
      getSelectionWithResource({
        resources: [a, c],
        resource: b,
        isSame: isSameAsB,
        multiple: false,
      }),
    ).toEqual([b]);
  });

  test('adds to a multiple selection without listing the resource twice', () => {
    expect(
      getSelectionWithResource({
        resources: [a, b, c],
        resource: b,
        isSame: isSameAsB,
        multiple: true,
      }),
    ).toEqual([a, c, b]);
    expect(
      getSelectionWithResource({ resources: [], resource: b, isSame: isSameAsB, multiple: true }),
    ).toEqual([b]);
  });
});

describe('getLocationResources()', () => {
  test('selects the URL entered earlier on coming back to Enter URL', () => {
    expect(
      getLocationResources({ libraryName: 'enter-url', enteredURL: ' https://example.com/a.png ' }),
    ).toEqual([{ url: 'https://example.com/a.png' }]);
  });

  test('selects nothing without a URL', () => {
    expect(getLocationResources({ libraryName: 'enter-url', enteredURL: ' ' })).toEqual([]);
  });

  test('selects nothing on another location', () => {
    expect(
      getLocationResources({ libraryName: 'default-global', enteredURL: 'https://example.com/' }),
    ).toEqual([]);
  });
});

describe('trackInsertedExternalAssets()', () => {
  const asset = /** @type {any} */ ({ id: '1', downloadURL: 'https://example.com/1.jpg' });
  const assets = new Map([[asset.downloadURL, asset]]);
  const options = /** @type {any} */ ({ apiKey: 'key' });

  test('reports the inserted assets the service has listed', () => {
    const trackDownload = vi.fn().mockResolvedValue(undefined);

    trackInsertedExternalAssets({
      trackDownload,
      resources: [{ url: asset.downloadURL }, { url: 'https://example.com/other.jpg' }, {}],
      assets,
      options,
    });

    expect(trackDownload).toHaveBeenCalledTimes(1);
    expect(trackDownload).toHaveBeenCalledWith(asset, options);
  });

  test('ignores a failure', async () => {
    const trackDownload = vi.fn().mockRejectedValue(new Error('Boom'));

    expect(() =>
      trackInsertedExternalAssets({
        trackDownload,
        resources: [{ url: asset.downloadURL }],
        assets,
        options,
      }),
    ).not.toThrow();
    await Promise.resolve();
    expect(trackDownload).toHaveBeenCalledTimes(1);
  });

  test('does nothing for a service that doesn’t track downloads', () => {
    expect(() =>
      trackInsertedExternalAssets({
        trackDownload: undefined,
        resources: [{ url: asset.downloadURL }],
        assets,
        options,
      }),
    ).not.toThrow();
  });
});
