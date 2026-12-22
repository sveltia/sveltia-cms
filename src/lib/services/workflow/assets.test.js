import { beforeEach, describe, expect, test, vi } from 'vitest';

import { findEntriesByAssets } from '$lib/services/assets/references';
import { allAssets, focusedAsset, selectedAssets } from '$lib/services/assets/state';
import {
  getEntryAssetVersion,
  getUsedAssetPaths,
  mergeWorkflowAssets,
  publishWorkflowAssets,
  removeMergedAwayAssets,
  removeWorkflowAssets,
} from '$lib/services/workflow/assets';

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

  describe('mergeWorkflowAssets', () => {
    test('does nothing for an empty list', () => {
      allAssets.current = [createAsset('static/a.png')];
      mergeWorkflowAssets([]);

      expect(allAssets.current).toEqual([createAsset('static/a.png')]);
    });

    test('appends a new asset', () => {
      allAssets.current = [createAsset('static/a.png')];
      mergeWorkflowAssets([createAsset('static/b.png', { workflow: { branch: BRANCH } })]);

      expect(allAssets.current.map(({ path }) => path)).toEqual(['static/a.png', 'static/b.png']);
      expect(allAssets.current[1].workflow).toEqual({ branch: BRANCH, replacedAsset: undefined });
    });

    test('shadows a published asset in place, keeping it aside', () => {
      const published = createAsset('static/a.png', { sha: 'old' });

      allAssets.current = [published, createAsset('static/b.png')];
      mergeWorkflowAssets([
        createAsset('static/a.png', { sha: 'new', workflow: { branch: BRANCH } }),
      ]);

      const [first, second] = allAssets.current;

      // The order is kept, so the asset doesn’t jump to the end of the media library
      expect(first.path).toBe('static/a.png');
      expect(second.path).toBe('static/b.png');
      expect(first.sha).toBe('new');
      expect(first.workflow?.replacedAsset).toBe(published);
    });

    test('keeps the original published asset when the draft is saved again', () => {
      const published = createAsset('static/a.png', { sha: 'old' });

      allAssets.current = [published];

      mergeWorkflowAssets([
        createAsset('static/a.png', { sha: 'new', workflow: { branch: BRANCH } }),
      ]);

      mergeWorkflowAssets([
        createAsset('static/a.png', { sha: 'newer', workflow: { branch: BRANCH } }),
      ]);

      expect(allAssets.current[0].sha).toBe('newer');
      expect(allAssets.current[0].workflow?.replacedAsset).toBe(published);
    });
  });

  describe('removeWorkflowAssets', () => {
    test('drops an asset that has no published version', () => {
      allAssets.current = [
        createAsset('static/a.png'),
        createAsset('static/b.png', { workflow: { branch: BRANCH } }),
      ];

      removeWorkflowAssets(BRANCH);

      expect(allAssets.current.map(({ path }) => path)).toEqual(['static/a.png']);
    });

    test('restores the published version it was shadowing', () => {
      const published = createAsset('static/a.png', { sha: 'old' });

      allAssets.current = [published];
      mergeWorkflowAssets([
        createAsset('static/a.png', { sha: 'new', workflow: { branch: BRANCH } }),
      ]);
      removeWorkflowAssets(BRANCH);

      expect(allAssets.current).toEqual([published]);
    });

    test('leaves the assets of another branch alone', () => {
      allAssets.current = [
        createAsset('static/a.png', { workflow: { branch: 'cms/posts/other' } }),
      ];
      removeWorkflowAssets(BRANCH);

      expect(allAssets.current).toHaveLength(1);
    });
  });

  describe('publishWorkflowAssets', () => {
    test('clears the workflow information', () => {
      allAssets.current = [
        createAsset('static/a.png', { workflow: { branch: BRANCH } }),
        createAsset('static/b.png', { workflow: { branch: 'cms/posts/other' } }),
        createAsset('static/c.png'),
      ];

      publishWorkflowAssets(BRANCH);

      expect(allAssets.current.map(({ workflow }) => workflow?.branch)).toEqual([
        undefined,
        'cms/posts/other',
        undefined,
      ]);

      // The property is removed rather than set to `undefined`
      expect('workflow' in allAssets.current[0]).toBe(false);
    });
  });

  describe('removeMergedAwayAssets', () => {
    const published = createAsset('static/a.png');
    const other = createAsset('static/c.png');

    const shadowing = createAsset('static/b.png', {
      workflow: { branch: BRANCH, replacedAsset: createAsset('static/b.png') },
    });

    const added = createAsset('static/d.png', { workflow: { branch: BRANCH } });

    beforeEach(() => {
      allAssets.current = [published, shadowing, other, added];
      focusedAsset.current = undefined;
      selectedAssets.current = [];
    });

    test('removes published assets and keeps those of other pull requests', () => {
      removeMergedAwayAssets(new Set(['static/a.png', 'static/b.png', 'static/d.png']));

      expect(allAssets.current).toStrictEqual([
        { path: 'static/b.png', name: 'b.png', workflow: { branch: BRANCH } },
        other,
        added,
      ]);
      // Nothing to strip, so it’s the same object
      expect(allAssets.current[2]).toBe(added);
    });

    test('clears the focus and selection of the removed assets only', () => {
      focusedAsset.current = published;
      selectedAssets.current = [published, other];

      removeMergedAwayAssets(new Set(['static/a.png']));

      expect(focusedAsset.current).toBeUndefined();
      expect(selectedAssets.current).toEqual([other]);
    });

    test('points the focus and selection at the new object of a kept asset', () => {
      focusedAsset.current = shadowing;
      selectedAssets.current = [other, shadowing];

      removeMergedAwayAssets(new Set(['static/b.png']));

      const kept = allAssets.current[1];

      expect(kept).not.toBe(shadowing);
      expect(focusedAsset.current).toBe(kept);
      expect(selectedAssets.current[0]).toBe(other);
      expect(selectedAssets.current[1]).toBe(kept);
    });

    test('leaves the stores alone when nothing changes', () => {
      const assets = allAssets.current;
      const selection = [added, other];

      focusedAsset.current = added;
      selectedAssets.current = selection;

      removeMergedAwayAssets(new Set());
      removeMergedAwayAssets(new Set(['static/d.png', 'static/missing.png']));

      expect(allAssets.current).toBe(assets);
      expect(focusedAsset.current).toBe(added);
      expect(selectedAssets.current).toBe(selection);
    });

    test('leaves the focus and selection alone when they are on other assets', () => {
      const selection = [other];

      focusedAsset.current = other;
      selectedAssets.current = selection;

      removeMergedAwayAssets(new Set(['static/a.png']));

      expect(focusedAsset.current).toBe(other);
      expect(selectedAssets.current).toBe(selection);
    });
  });
});
