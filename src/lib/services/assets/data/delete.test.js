import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createMockAssetFolder } from '$lib/test/factories';

import { deleteAssets, updateStores } from './delete.js';

// Mock dependencies
vi.mock('$lib/services/assets/state', () => ({
  focusedAsset: { current: undefined },
}));

vi.mock('$lib/services/assets/data', () => ({
  assetUpdatesToast: { current: undefined },
}));

vi.mock('$lib/services/backends/save', () => ({
  saveChanges: vi.fn(),
}));

vi.mock('$lib/services/contents/collection/data', () => ({
  UPDATE_TOAST_DEFAULT_STATE: {
    saved: false,
    published: false,
    deleted: false,
    count: 0,
  },
}));

vi.mock('$lib/services/workflow/asset-review', () => ({
  isAssetReviewRequired: vi.fn(() => false),
}));
vi.mock('$lib/services/workflow/operations', () => ({ saveAssetRequest: vi.fn() }));

vi.mock('$lib/services/assets/data/cascade', () => ({
  planAssetDeletion: vi.fn(async () => ({ targets: [], blockers: [] })),
}));

vi.mock('$lib/services/contents/entry/cascade', () => ({
  buildTargetChanges: vi.fn(async () => ({ changes: [], savingEntries: [] })),
}));

const { isAssetReviewRequired } = await import('$lib/services/workflow/asset-review');
const { saveAssetRequest } = await import('$lib/services/workflow/operations');
const { planAssetDeletion } = await import('$lib/services/assets/data/cascade');
const { buildTargetChanges } = await import('$lib/services/contents/entry/cascade');

describe('assets/data/delete', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(planAssetDeletion).mockResolvedValue({ targets: [], blockers: [] });
    vi.mocked(buildTargetChanges).mockResolvedValue({ changes: [], savingEntries: [] });
  });

  describe('updateStores', () => {
    /**
     * Create a mock asset for testing.
     * @param {string} path Asset path.
     * @param {string} name Asset name.
     * @returns {import('$lib/types/private').Asset} Mock asset.
     */
    const createMockAsset = (path, name) => ({
      path,
      name,
      sha: 'mock-sha',
      size: 1024,
      kind: /** @type {import('$lib/types/private').AssetKind} */ ('image'),
      folder: createMockAssetFolder({
        collectionName: 'assets',
        internalPath: '/images',
        publicPath: '/images',
      }),
    });

    it('should clear focused asset if it matches deleted assets', async () => {
      const deletedAssets = [
        createMockAsset('/images/photo1.jpg', 'photo1.jpg'),
        createMockAsset('/images/photo2.jpg', 'photo2.jpg'),
      ];

      const mockFocusedAsset = createMockAsset('/images/photo1.jpg', 'photo1.jpg');
      const { focusedAsset } = await import('$lib/services/assets/state');
      const { assetUpdatesToast } = await import('$lib/services/assets/data');

      focusedAsset.current = mockFocusedAsset;

      updateStores({ assets: deletedAssets });

      expect(focusedAsset.current).toBeUndefined();
      expect(assetUpdatesToast.current).toEqual({
        saved: false,
        published: false,
        deleted: true,
        count: 2,
      });
    });

    it('should keep focused asset if it does not match deleted assets', async () => {
      const deletedAssets = [createMockAsset('/images/photo1.jpg', 'photo1.jpg')];
      const mockFocusedAsset = createMockAsset('/images/different.jpg', 'different.jpg');
      const { focusedAsset } = await import('$lib/services/assets/state');

      focusedAsset.current = mockFocusedAsset;

      updateStores({ assets: deletedAssets });

      expect(focusedAsset.current).toBe(mockFocusedAsset);
    });

    it('should handle undefined focused asset', async () => {
      const deletedAssets = [createMockAsset('/images/photo1.jpg', 'photo1.jpg')];
      const { focusedAsset } = await import('$lib/services/assets/state');

      focusedAsset.current = undefined;

      updateStores({ assets: deletedAssets });

      expect(focusedAsset.current).toBeUndefined();
    });
  });

  describe('updateStores for a deletion saved for review', () => {
    it('reports it and keeps the focused asset, which is still there', async () => {
      const { focusedAsset } = await import('$lib/services/assets/state');
      const { assetUpdatesToast } = await import('$lib/services/assets/data');

      focusedAsset.current = /** @type {any} */ ({ path: 'static/a.png' });
      updateStores({ assets: /** @type {any[]} */ ([{ path: 'static/a.png' }]), submitted: true });

      expect(focusedAsset.current).toBeDefined();
      expect(assetUpdatesToast.current).toMatchObject({ submitted: true, count: 1 });
    });
  });

  describe('deleteAssets', () => {
    it('refuses to delete a file in a folder the CMS is served from', async () => {
      await expect(
        deleteAssets([/** @type {any} */ ({ path: 'static/admin/index.html', sha: 'a' })]),
      ).rejects.toThrow('Cannot change a file in a folder the CMS is served from');
      // An empty folder’s placeholder counts too
      await expect(
        deleteAssets([], { extraChanges: [{ action: 'delete', path: 'static/cms/.gitkeep' }] }),
      ).rejects.toThrow('Cannot change a file in a folder the CMS is served from');

      const { saveChanges } = await import('$lib/services/backends/save');

      expect(saveChanges).not.toHaveBeenCalled();
    });

    /**
     * Create a mock asset with SHA for testing.
     * @param {string} path Asset path.
     * @param {string} name Asset name.
     * @param {string} sha Asset SHA.
     * @returns {import('$lib/types/private').Asset} Mock asset.
     */
    const createMockAssetWithSha = (path, name, sha) => ({
      path,
      name,
      sha,
      size: 1024,
      kind: /** @type {import('$lib/types/private').AssetKind} */ ('image'),
      folder: createMockAssetFolder({
        collectionName: 'assets',
        internalPath: '/images',
        publicPath: '/images',
      }),
    });

    it('should call saveChanges with correct parameters', async () => {
      const assetsToDelete = [
        createMockAssetWithSha('/images/photo1.jpg', 'photo1.jpg', 'sha1'),
        createMockAssetWithSha('/images/photo2.jpg', 'photo2.jpg', 'sha2'),
      ];

      const { saveChanges } = await import('$lib/services/backends/save');

      vi.mocked(saveChanges).mockResolvedValue({
        commit: { sha: 'abc123', files: {} },
        savedEntries: [],
        savedAssets: [],
      });

      await deleteAssets(assetsToDelete);

      expect(saveChanges).toHaveBeenCalledWith({
        changes: [
          { action: 'delete', path: '/images/photo1.jpg', previousSha: 'sha1' },
          { action: 'delete', path: '/images/photo2.jpg', previousSha: 'sha2' },
        ],
        savingEntries: [],
        options: { commitType: 'deleteMedia' },
      });
    });

    it('should call updateStores after successful deletion', async () => {
      const assetsToDelete = [createMockAssetWithSha('/images/photo1.jpg', 'photo1.jpg', 'sha1')];
      const { saveChanges } = await import('$lib/services/backends/save');
      const { assetUpdatesToast } = await import('$lib/services/assets/data');

      vi.mocked(saveChanges).mockResolvedValue({
        commit: { sha: 'def456', files: {} },
        savedEntries: [],
        savedAssets: [],
      });

      await deleteAssets(assetsToDelete);

      expect(assetUpdatesToast.current).toEqual({
        saved: false,
        published: false,
        deleted: true,
        count: 1,
      });
    });

    it('should commit the extra changes along, and keep quiet when asked', async () => {
      const assetsToDelete = [createMockAssetWithSha('/images/photo1.jpg', 'photo1.jpg', 'sha1')];
      const { saveChanges } = await import('$lib/services/backends/save');
      const { assetUpdatesToast } = await import('$lib/services/assets/data');
      /** @type {import('$lib/types/private').FileChange} */
      const extraChange = { action: 'delete', path: '/images/.gitkeep', previousSha: 'k' };

      /** @type {any} */ (assetUpdatesToast).current = undefined;
      vi.mocked(saveChanges).mockResolvedValue({
        commit: { sha: 'def456', files: {} },
        savedEntries: [],
        savedAssets: [],
      });

      await deleteAssets(assetsToDelete, { extraChanges: [extraChange], notify: false });

      expect(saveChanges).toHaveBeenCalledWith({
        changes: [
          { action: 'delete', path: '/images/photo1.jpg', previousSha: 'sha1' },
          extraChange,
        ],
        savingEntries: [],
        options: { commitType: 'deleteMedia' },
      });
      expect(assetUpdatesToast.current).toBeUndefined();
    });

    it('should handle empty assets array', async () => {
      const { saveChanges } = await import('$lib/services/backends/save');

      vi.mocked(saveChanges).mockResolvedValue({
        commit: { sha: 'ghi789', files: {} },
        savedEntries: [],
        savedAssets: [],
      });

      await deleteAssets([]);

      expect(saveChanges).toHaveBeenCalledWith({
        changes: [],
        savingEntries: [],
        options: { commitType: 'deleteMedia' },
      });
    });

    it('should rewrite the entries using the assets in the same commit', async () => {
      const asset = createMockAssetWithSha('/images/photo1.jpg', 'photo1.jpg', 'sha1');
      const { saveChanges } = await import('$lib/services/backends/save');

      const target = /** @type {any} */ ({
        entry: { id: 'post-1' },
        collection: { name: 'posts' },
      });

      const cascadeChange = /** @type {any} */ ({
        action: 'update',
        slug: 'post-1',
        path: 'content/posts/post-1.md',
        data: 'image: ""',
      });

      vi.mocked(planAssetDeletion).mockResolvedValue({ targets: [target], blockers: [] });
      vi.mocked(buildTargetChanges).mockResolvedValue({
        changes: [cascadeChange],
        savingEntries: [target.entry],
      });
      vi.mocked(saveChanges).mockResolvedValue({
        commit: { sha: 'abc123', files: {} },
        savedEntries: [],
        savedAssets: [],
      });

      await deleteAssets([asset]);

      expect(planAssetDeletion).toHaveBeenCalledWith([asset]);
      expect(buildTargetChanges).toHaveBeenCalledWith({ targets: [target] });
      expect(saveChanges).toHaveBeenCalledWith({
        changes: [
          { action: 'delete', path: '/images/photo1.jpg', previousSha: 'sha1' },
          cascadeChange,
        ],
        savingEntries: [target.entry],
        options: { commitType: 'deleteMedia' },
      });
    });

    it('should refuse to delete assets that entries require', async () => {
      const asset = createMockAssetWithSha('/images/photo1.jpg', 'photo1.jpg', 'sha1');
      const { saveChanges } = await import('$lib/services/backends/save');
      const { assetUpdatesToast } = await import('$lib/services/assets/data');

      assetUpdatesToast.current = /** @type {any} */ (undefined);
      vi.mocked(planAssetDeletion).mockResolvedValue({
        targets: [],
        blockers: [/** @type {any} */ ({ entry: { id: 'post-1' }, keyPath: 'image' })],
      });

      await expect(deleteAssets([asset])).rejects.toThrow(
        'Cannot delete assets that entries require',
      );
      expect(saveChanges).not.toHaveBeenCalled();
      expect(assetUpdatesToast.current).toBeUndefined();
    });

    describe('when the folders require a review', () => {
      const assets = /** @type {any[]} */ ([
        { path: 'static/a.png', sha: 'a', folder: { collectionName: 'posts' } },
      ]);

      beforeEach(() => {
        vi.mocked(isAssetReviewRequired).mockReturnValue(true);
      });

      afterEach(() => {
        vi.mocked(isAssetReviewRequired).mockReturnValue(false);
      });

      it('saves the deletion to a pull request instead of committing it', async () => {
        await deleteAssets(assets);

        expect(saveAssetRequest).toHaveBeenCalledWith({
          changes: [{ action: 'delete', path: 'static/a.png', previousSha: 'a' }],
          savingAssets: [],
          options: { commitType: 'deleteMedia' },
        });

        const { saveChanges } = await import('$lib/services/backends/save');

        expect(saveChanges).not.toHaveBeenCalled();
      });

      it('refuses when entries would have to change as well', async () => {
        vi.mocked(planAssetDeletion).mockResolvedValue({
          targets: /** @type {any[]} */ ([{ entry: {} }]),
          blockers: [],
        });

        await expect(deleteAssets(assets)).rejects.toThrow('cannot be reviewed');
        expect(saveAssetRequest).not.toHaveBeenCalled();
      });

      it('commits a folder deletion straight away', async () => {
        await deleteAssets(assets, { review: false });

        const { saveChanges } = await import('$lib/services/backends/save');

        expect(saveAssetRequest).not.toHaveBeenCalled();
        expect(saveChanges).toHaveBeenCalled();
      });
    });
  });
});
