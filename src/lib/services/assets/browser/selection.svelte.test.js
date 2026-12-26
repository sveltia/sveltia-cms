import { describe, expect, test } from 'vitest';

import { createMockAssetFolder } from '$lib/test/factories';

import {
  getInsertedResources,
  getLocationResources,
  getSelectionWithEditedAsset,
  getSelectionWithResource,
  getUnsavedAssetSubfolderPath,
} from './selection.svelte';

/**
 * @import {
 * Asset,
 * AssetFolderInfo,
 * } from '$lib/types/private';
 */

/** @type {AssetFolderInfo} */
const browsableFolder = createMockAssetFolder({
  internalPath: 'static/images',
  publicPath: '/images',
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

describe('getInsertedResources() with a file selected by hand', () => {
  test('replaces the existing file if the asset is to', () => {
    const file = new File(['x'], 'photo.jpg');

    const asset = /** @type {Asset} */ ({
      path: 'static/images/photo.jpg',
      folder: browsableFolder,
      file,
      unsaved: true,
      replace: true,
    });

    const [result] = getInsertedResources({
      resources: [{ asset }],
      targetFolderPath: 'static/images',
    });

    expect(result.replace).toBe(true);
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

describe('getInsertedResources() with a YouTube link', () => {
  const link = 'https://youtu.be/dQw4w9WgXcQ?t=90';

  test('converts it to the format', () => {
    const [result] = getInsertedResources({
      resources: [{ url: link }],
      targetFolderPath: undefined,
      youtubeFormat: 'id',
    });

    expect(result).toEqual({ url: 'dQw4w9WgXcQ' });
  });

  test('leaves it as typed without a format, and other URLs alone', () => {
    expect(
      getInsertedResources({ resources: [{ url: link }], targetFolderPath: undefined }),
    ).toEqual([{ url: link }]);
    expect(
      getInsertedResources({
        resources: [{ url: 'https://example.com/a.mp4' }],
        targetFolderPath: undefined,
        youtubeFormat: 'id',
      }),
    ).toEqual([{ url: 'https://example.com/a.mp4' }]);
  });
});
