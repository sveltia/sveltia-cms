import { afterEach, describe, expect, test } from 'vitest';

import {
  ASSET_BRANCH_COLLECTION,
  assetRequests,
  getAssetPathOfFile,
  getAssetReview,
  getDeletedAssetPaths,
  getRequestChanges,
  getRequestMetadata,
  hasPendingChange,
  hasPendingEdit,
  isAssetRequestBranch,
  isAwaitingReview,
} from './asset-branch.js';

describe('workflow/asset-branch', () => {
  test.each([
    `cms/${ASSET_BRANCH_COLLECTION}/3f2a9c1b`,
    `cms/apps/blog/${ASSET_BRANCH_COLLECTION}/3f2a9c1b`,
    `cms/mona/site/${ASSET_BRANCH_COLLECTION}/3f2a9c1b`,
    // Created by an earlier version
    'cms/@assets/3f2a9c1b',
  ])('recognizes “%s” as the branch of an asset pull request', (branch) => {
    expect(isAssetRequestBranch(branch)).toBe(true);
  });

  test.each([
    undefined,
    '',
    'cms/posts/hello',
    'cms/posts/=assets/nested/x',
    'cms/posts/not=assets/x',
    'cms/posts/not@assets/x',
    'cms/=assets/',
  ])('does not take “%s” for one', (branch) => {
    expect(isAssetRequestBranch(branch)).toBe(false);
  });

  test('tells whether an asset is waiting for review', () => {
    expect(isAwaitingReview({ workflow: { branch: 'cms/=assets/aaaa1111' } })).toBe(true);
    expect(isAwaitingReview({ workflow: { branch: 'cms/posts/hello' } })).toBe(false);
    expect(isAwaitingReview({})).toBe(false);
    expect(isAwaitingReview(undefined)).toBe(false);
  });

  describe('pending changes', () => {
    const upload = /** @type {any} */ ({
      branch: 'cms/=assets/aaaa1111',
      files: [{ path: 'static/new.png' }, { path: '.sveltia/media/static/new.png.json' }],
    });

    const deletion = /** @type {any} */ ({
      branch: 'cms/=assets/bbbb2222',
      files: [{ path: 'static/old.png', deleted: true }],
    });

    const edit = /** @type {any} */ ({
      branch: 'cms/=assets/cccc3333',
      files: [{ path: '.sveltia/media/static/kept.png.json' }],
    });

    afterEach(() => {
      assetRequests.current = [];
    });

    test('finds what is waiting for an asset, whatever it is', () => {
      assetRequests.current = [upload, deletion, edit];

      expect(
        getAssetReview({ path: 'static/new.png', workflow: { branch: upload.branch } }),
      ).toEqual({ request: upload, kind: 'upload' });
      expect(getAssetReview({ path: 'static/old.png' })).toEqual({
        request: deletion,
        kind: 'delete',
      });
      expect(getAssetReview({ path: 'static/kept.png' })).toEqual({
        request: edit,
        kind: 'metadata',
      });
      expect(getAssetReview({ path: 'static/other.png' })).toBeUndefined();
      // An upload whose pull request isn’t known
      expect(
        getAssetReview({ path: 'a.png', workflow: { branch: 'cms/=assets/zzzz' } }),
      ).toBeUndefined();
      expect(hasPendingChange({ path: 'static/old.png' })).toBe(true);
      expect(hasPendingChange({ path: 'static/other.png' })).toBe(false);
    });

    test('gets the asset a file belongs to', () => {
      expect(getAssetPathOfFile('static/a.png')).toBe('static/a.png');
      expect(getAssetPathOfFile('.sveltia/media/static/a.png.json')).toBe('static/a.png');
    });

    test('gets the assets the files delete, without their metadata', () => {
      expect([
        ...getDeletedAssetPaths(
          /** @type {any[]} */ ([
            { path: 'static/a.png', deleted: true },
            { path: '.sveltia/media/static/a.png.json', deleted: true },
            { path: 'static/b.png' },
          ]),
        ),
      ]).toEqual(['static/a.png']);
    });

    test('tells whether a deletion or a metadata edit is waiting', () => {
      assetRequests.current = /** @type {any[]} */ ([
        { branch: 'cms/=assets/aaaa1111', files: [{ path: 'static/a.png', deleted: true }] },
        { branch: 'cms/=assets/bbbb2222', files: [{ path: '.sveltia/media/static/b.png.json' }] },
      ]);

      expect(hasPendingEdit({ path: 'static/a.png' })).toBe(true);
      expect(hasPendingEdit({ path: 'static/b.png' })).toBe(true);
      expect(hasPendingEdit({ path: 'static/c.png' })).toBe(false);
      expect(hasPendingEdit({ path: 'x', workflow: { branch: 'cms/=assets/aaaa1111' } })).toBe(
        false,
      );
      assetRequests.current = [];
    });

    test('lists the metadata a pull request writes, with its text', () => {
      const request = /** @type {any} */ ({
        files: [
          { path: '.sveltia/media/static/a.png.json', text: '{"credit":"A"}' },
          { path: '.sveltia/media/static/b.png.json' },
          { path: '.sveltia/media/static/c.png.json', deleted: true },
          { path: 'static/a.png' },
        ],
      });

      expect(getRequestMetadata(request)).toEqual([
        { path: 'static/a.png', text: '{"credit":"A"}' },
        { path: 'static/b.png', text: undefined },
      ]);
    });

    test('lists what a pull request changes for the reviewer', () => {
      expect(getRequestChanges(upload)).toEqual([{ path: 'static/new.png', kind: 'upload' }]);
      expect(getRequestChanges(deletion)).toEqual([{ path: 'static/old.png', kind: 'delete' }]);
      expect(getRequestChanges(edit)).toEqual([{ path: 'static/kept.png', kind: 'metadata' }]);
    });
  });
});
