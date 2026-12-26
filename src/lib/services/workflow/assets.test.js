import { beforeEach, describe, expect, test, vi } from 'vitest';

import { findEntriesByAssets } from '$lib/services/assets/references';
import { allAssets } from '$lib/services/assets/state';
import { getEntryAssetVersion, getUsedAssetPaths } from '$lib/services/workflow/assets';

vi.mock('$lib/services/assets/references', () => ({ findEntriesByAssets: vi.fn() }));

const BRANCH = 'cms/posts/hello';
/**
 * Create a minimal asset for testing.
 * @param {string} path Asset path.
 * @param {object} [extra] Extra properties.
 * @returns {any} Asset.
 */
const createAsset = (path, extra = {}) => ({ path, name: path.split('/').pop(), ...extra });

describe('workflow/assets', () => {
  beforeEach(() => {
    allAssets.current = [];
  });

  describe('getEntryAssetVersion', () => {
    const published = createAsset('static/logo.png', { sha: 'published' });

    const pending = createAsset('static/logo.png', {
      sha: 'pending',
      workflow: { branch: BRANCH, replacedAsset: published },
    });

    const added = createAsset('static/new.png', { workflow: { branch: BRANCH } });
    const ownEntry = /** @type {any} */ ({ workflow: { pullRequest: { branch: BRANCH } } });

    const otherEntry = /** @type {any} */ ({
      workflow: { pullRequest: { branch: 'cms/posts/x' } },
    });

    const publishedEntry = /** @type {any} */ ({});

    test('gives a published asset to any entry', () => {
      expect(getEntryAssetVersion(published, publishedEntry)).toBe(published);
      expect(getEntryAssetVersion(published, undefined)).toBe(published);
      expect(getEntryAssetVersion(undefined, ownEntry)).toBeUndefined();
    });

    test('gives an asset committed to a branch only to the entry of that branch', () => {
      expect(getEntryAssetVersion(pending, ownEntry)).toBe(pending);
      expect(getEntryAssetVersion(added, ownEntry)).toBe(added);
      // Any other entry gets the published version it shadows, or nothing at all
      expect(getEntryAssetVersion(pending, otherEntry)).toBe(published);
      expect(getEntryAssetVersion(pending, publishedEntry)).toBe(published);
      expect(getEntryAssetVersion(added, otherEntry)).toBeUndefined();
      expect(getEntryAssetVersion(added, undefined)).toBeUndefined();
    });
  });

  describe('getUsedAssetPaths', () => {
    const entry = /** @type {any} */ ({ id: 'hello' });
    const companion = /** @type {any} */ ({ id: 'author' });

    test('looks nothing up without paths', () => {
      expect(getUsedAssetPaths(entry, [], [])).toEqual(new Set());
      expect(findEntriesByAssets).not.toHaveBeenCalled();
    });

    test('returns the paths the entry or its companions use', () => {
      vi.mocked(findEntriesByAssets).mockReturnValue([[entry], [], [companion]]);

      expect(
        getUsedAssetPaths(
          entry,
          [/** @type {any} */ ({ entry: companion })],
          ['static/a.png', 'static/b.png', 'static/c.png'],
        ),
      ).toEqual(new Set(['static/a.png', 'static/c.png']));
      expect(findEntriesByAssets).toHaveBeenCalledWith(
        [
          { asset: { path: 'static/a.png' } },
          { asset: { path: 'static/b.png' } },
          { asset: { path: 'static/c.png' } },
        ],
        { entries: [entry, companion] },
      );
    });
  });
});
