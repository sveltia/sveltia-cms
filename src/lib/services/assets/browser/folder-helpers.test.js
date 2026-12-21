import { describe, expect, test, vi } from 'vitest';

import { getInsertedResources } from '$lib/services/assets/browser/selection.svelte';
import { getFolderPublicPath } from '$lib/services/assets/info';
import { getSourceFile } from '$lib/services/utils/media/image/source-file';
import { createMockAssetFolder } from '$lib/test/factories';

import {
  createEditedAsset,
  getDroppedAssetsWithEdited,
  getDroppedResources,
  getPickedFolderPublicPaths,
  getRedirectedUploadFolder,
  getUploadTarget,
} from './folder-helpers';

vi.mock('$lib/services/assets/info', () => ({
  createDisplayBlobURL: vi.fn(async () => 'blob:edited'),
  getFolderPublicPath: vi.fn(
    ({ folder, subfolderPath }) =>
      `${folder.publicPath}${subfolderPath ? `/${subfolderPath}` : ''}`,
  ),
}));

/**
 * @import {
 * Asset,
 * AssetFolderInfo,
 * AssetLibraryFolderMap,
 * } from '$lib/types/private';
 */

/** @type {AssetFolderInfo} */
const browsableFolder = createMockAssetFolder({
  internalPath: 'static/images',
  publicPath: '/images',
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
    expect(getSourceFile(/** @type {File} */ (result.file))).toBe(dropped.file);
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
    [{ focus: { x: 20, y: 20 } }, undefined],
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
