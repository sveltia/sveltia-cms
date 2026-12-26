import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getAssetPublicURL } from '$lib/services/assets/info';
import { getResolvedFolderPaths } from '$lib/services/contents/fields/file/helpers';
import { createMockAssetFolder } from '$lib/test/factories';

import { getPickedAssetPath } from './picked-asset';

/**
 * @import { Asset } from '$lib/types/private';
 */

const cmsConfig = vi.hoisted(() => ({ current: /** @type {any} */ ({}) }));

vi.mock('$lib/services/config', () => ({ cmsConfig }));
vi.mock('$lib/services/assets/info', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  getAssetPublicURL: vi.fn(),
}));
vi.mock('$lib/services/contents/fields/file/helpers', () => ({
  getResolvedFolderPaths: vi.fn(),
}));

const globalFolder = createMockAssetFolder({
  internalPath: 'src/media/images',
  publicPath: '/src/media/images',
});

/** @type {any} */
const asset = { path: 'src/media/images/a b.webp', folder: globalFolder };
/** @type {any} */
const draft = { originalEntry: { id: 'entry' } };
const baseOptions = { pathOnly: true, allowSpecial: true, entry: draft.originalEntry };

describe('getPickedAssetPath()', () => {
  beforeEach(() => {
    cmsConfig.current = {};
    vi.mocked(getAssetPublicURL).mockReturnValue('/fallback');
    vi.mocked(getResolvedFolderPaths).mockReturnValue({
      resolvedInternalPath: 'src/media/images',
      resolvedPublicPath: '../media/images',
    });
  });

  test('uses the asset’s own folder without a field folder', () => {
    expect(getPickedAssetPath({ draft, asset, locale: 'fr' })).toBe('/fallback');
    expect(getAssetPublicURL).toHaveBeenCalledWith(asset, { ...baseOptions, locale: 'fr' });
  });

  test('uses the field folder if it’s the same directory', () => {
    const folder = createMockAssetFolder({
      typedKeyPath: 'image',
      internalPath: 'src/media/images',
      publicPath: '../media/images',
    });

    getPickedAssetPath({ draft, asset, folder });
    expect(getAssetPublicURL).toHaveBeenCalledWith(asset, { ...baseOptions, folder });
  });

  test.each([
    ['another directory', { internalPath: 'src/other' }, globalFolder],
    ['an entry-relative asset', {}, createMockAssetFolder({ entryRelative: true })],
    [
      'an entry-relative asset and folder',
      { entryRelative: true, internalSubPath: 'images' },
      createMockAssetFolder({ entryRelative: true }),
    ],
  ])('ignores the field folder with %s', (_label, props, folder) => {
    const otherAsset = { ...asset, folder: { ...folder, internalPath: 'src/media/images' } };
    const fieldFolder = createMockAssetFolder({ internalPath: 'src/media/images', ...props });

    getPickedAssetPath({ draft, asset: otherAsset, folder: fieldFolder });
    expect(getAssetPublicURL).toHaveBeenCalledWith(otherAsset, baseOptions);
  });

  // The global folder can be a subfolder of the collection folder, e.g. `content/posts/images`
  test('uses an entry-relative field folder for an asset filed under the global folder', () => {
    const folder = createMockAssetFolder({ entryRelative: true, internalSubPath: 'images' });

    expect(getPickedAssetPath({ draft, asset, folder })).toBe('../media/images/a b.webp');
  });

  test('ignores an entry-relative field folder above the folder the asset is filed under', () => {
    const folder = createMockAssetFolder({ entryRelative: true, internalSubPath: '' });

    vi.mocked(getResolvedFolderPaths).mockReturnValue({
      resolvedInternalPath: '',
      resolvedPublicPath: '',
    });
    expect(getPickedAssetPath({ draft, asset, folder })).toBe('/fallback');
  });

  describe('with a field folder outside the entry folder', () => {
    const folder = createMockAssetFolder({
      entryRelative: true,
      internalSubPath: '../media/images',
    });

    test('uses the folder for an asset filed under another entry-relative folder', () => {
      const otherAsset = {
        ...asset,
        folder: createMockAssetFolder({ entryRelative: true, internalPath: 'src/media' }),
      };

      expect(getPickedAssetPath({ draft, asset: otherAsset, folder })).toBe(
        '../media/images/a b.webp',
      );
    });

    test('uses the public path of the folder', () => {
      expect(getPickedAssetPath({ draft, asset, folder })).toBe('../media/images/a b.webp');
      expect(
        getPickedAssetPath({
          draft,
          asset: { ...asset, path: 'src/media/images/sub/c.webp' },
          folder,
        }),
      ).toBe('../media/images/sub/c.webp');
    });

    test('encodes the path if enabled', () => {
      cmsConfig.current = { output: { encode_file_path: true } };
      expect(getPickedAssetPath({ draft, asset, folder })).toBe('../media/images/a%20b.webp');
    });

    test('supports the repository root', () => {
      vi.mocked(getResolvedFolderPaths).mockReturnValue({
        resolvedInternalPath: '',
        resolvedPublicPath: '..',
      });
      expect(
        getPickedAssetPath({
          draft,
          asset: /** @type {Asset} */ ({
            path: 'a.webp',
            folder: { ...globalFolder, internalPath: '' },
          }),
          folder,
        }),
      ).toBe('../a.webp');
    });

    test('falls back for an asset elsewhere', () => {
      expect(
        getPickedAssetPath({ draft, asset: { ...asset, path: 'src/media/a.webp' }, folder }),
      ).toBe('/fallback');
    });
  });
});
