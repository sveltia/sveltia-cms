import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getAssetReferenceTarget } from '$lib/services/assets/reference-target';
import { findEntriesByAssets } from '$lib/services/assets/references';
import { findTemplatesByAssets, getTemplateUsageSource } from '$lib/services/assets/template-usage';

import { filterUnusedAssets, UNUSED_LOOKUP_FAILED } from './unused';

/**
 * @import { Asset, Entry } from '$lib/types/private';
 */

const mockAllEntries = vi.hoisted(() => ({ current: /** @type {any[]} */ ([]) }));
const mockUnpublishedEntries = vi.hoisted(() => ({ current: /** @type {any[]} */ ([]) }));

vi.mock('$lib/services/assets/reference-target', () => ({
  getAssetReferenceTarget: vi.fn(),
}));

vi.mock('$lib/services/assets/references', () => ({
  findEntriesByAssets: vi.fn(),
}));

vi.mock('$lib/services/assets/template-usage', () => ({
  findTemplatesByAssets: vi.fn(),
  getTemplateUsageSource: vi.fn(),
}));

vi.mock('$lib/services/contents', () => ({
  allEntries: mockAllEntries,
}));

vi.mock('$lib/services/workflow', () => ({
  allUnpublishedEntries: mockUnpublishedEntries,
}));

/**
 * Create a test asset.
 * @param {string} path File path.
 * @param {boolean} [entryRelative] Whether the asset is in an entry-relative folder.
 * @returns {Asset} Asset.
 */
const createAsset = (path, entryRelative = false) =>
  /** @type {Asset} */ ({ path, name: path.split('/').pop(), folder: { entryRelative } });

/** @type {Entry} */
const entry = /** @type {any} */ ({ id: 'post' });

describe('assets/view/unused', () => {
  /** @type {Set<string>} */
  let usedPaths;

  beforeEach(() => {
    usedPaths = new Set();
    mockAllEntries.current = [entry];
    mockUnpublishedEntries.current = [];

    const templates = {};

    vi.mocked(getTemplateUsageSource).mockReturnValue(templates);
    vi.mocked(findTemplatesByAssets).mockImplementation((assets) => assets.map(() => []));

    vi.mocked(getAssetReferenceTarget).mockImplementation((asset) =>
      asset.folder.entryRelative ? { asset } : { url: `/${asset.path}` },
    );

    // An entry uses the assets whose path is in `usedPaths`, whatever the target looks like
    vi.mocked(findEntriesByAssets).mockImplementation((targets) =>
      targets.map(({ url, asset }) =>
        usedPaths.has(asset?.path ?? /** @type {string} */ (url).slice(1)) ? [entry] : [],
      ),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the assets no entry uses, in the order given', () => {
    const assets = [createAsset('a.jpg'), createAsset('b.jpg'), createAsset('c.jpg')];

    usedPaths.add('b.jpg');

    expect(filterUnusedAssets(assets)).toEqual([assets[0], assets[2]]);
    expect(findEntriesByAssets).toHaveBeenCalledTimes(1);
    expect(findEntriesByAssets).toHaveBeenCalledWith(
      [{ url: '/a.jpg' }, { url: '/b.jpg' }, { url: '/c.jpg' }],
      { entries: [entry] },
    );
  });

  it('looks up the assets matched by URL along with those matched by the asset itself', () => {
    const assets = [createAsset('a.jpg', true), createAsset('b.jpg'), createAsset('c.jpg', true)];

    usedPaths.add('c.jpg');

    expect(filterUnusedAssets(assets)).toEqual([assets[0], assets[1]]);
    expect(findEntriesByAssets).toHaveBeenCalledTimes(1);
    expect(findEntriesByAssets).toHaveBeenCalledWith(
      [{ asset: assets[0] }, { url: '/b.jpg' }, { asset: assets[2] }],
      { entries: [entry] },
    );
  });

  it('only looks up the assets not looked up with the same entries before', () => {
    const assets = [createAsset('a.jpg'), createAsset('b.jpg')];
    const added = createAsset('c.jpg');

    usedPaths.add('a.jpg');
    expect(filterUnusedAssets(assets)).toEqual([assets[1]]);
    expect(filterUnusedAssets([...assets, added])).toEqual([assets[1], added]);
    expect(findEntriesByAssets).toHaveBeenCalledTimes(2);
    expect(findEntriesByAssets).toHaveBeenLastCalledWith([{ url: '/c.jpg' }], {
      entries: [entry],
    });

    // Nothing left to look up
    expect(filterUnusedAssets(assets)).toEqual([assets[1]]);
    expect(findEntriesByAssets).toHaveBeenCalledTimes(2);
  });

  it('looks the assets up again once the entries change', () => {
    const assets = [createAsset('a.jpg')];

    expect(filterUnusedAssets(assets)).toEqual(assets);

    usedPaths.add('a.jpg');
    mockAllEntries.current = [entry];
    expect(filterUnusedAssets(assets)).toEqual([]);
    expect(findEntriesByAssets).toHaveBeenCalledTimes(2);
  });

  it('searches the unpublished entries, including those from forks, and their companions too', () => {
    const companion = /** @type {any} */ ({ id: 'author' });

    const draft = /** @type {any} */ ({
      id: 'draft',
      workflow: { companions: [{ entry: companion }] },
    });

    const otherDraft = /** @type {any} */ ({ id: 'other-draft', workflow: {} });
    const assets = [createAsset('a.jpg')];

    mockUnpublishedEntries.current = [draft, otherDraft];
    filterUnusedAssets(assets);
    expect(findEntriesByAssets).toHaveBeenLastCalledWith([{ url: '/a.jpg' }], {
      entries: [entry, draft, companion, otherDraft],
    });

    // The same list is searched, so nothing is looked up again until the drafts change
    filterUnusedAssets(assets);
    expect(findEntriesByAssets).toHaveBeenCalledTimes(1);
    mockUnpublishedEntries.current = [draft];
    filterUnusedAssets(assets);
    expect(findEntriesByAssets).toHaveBeenCalledTimes(2);
    expect(findEntriesByAssets).toHaveBeenLastCalledWith([{ url: '/a.jpg' }], {
      entries: [entry, draft, companion],
    });
  });

  it('searches the given entries', () => {
    const assets = [createAsset('a.jpg')];
    const entries = /** @type {Entry[]} */ ([]);

    expect(filterUnusedAssets(assets, { entries })).toEqual(assets);
    expect(findEntriesByAssets).toHaveBeenCalledWith([{ url: '/a.jpg' }], { entries });
  });

  it('shows no asset as unused when the lookup fails, and tries again next time', () => {
    const assets = [createAsset('a.jpg')];
    const error = new Error('Broken entry');
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    vi.mocked(findEntriesByAssets).mockImplementationOnce(() => {
      throw error;
    });

    expect(filterUnusedAssets(assets)).toBe(UNUSED_LOOKUP_FAILED);
    expect(UNUSED_LOOKUP_FAILED).toEqual([]);
    expect(consoleError).toHaveBeenCalledWith(error);
    // The failure isn’t cached
    expect(filterUnusedAssets(assets)).toEqual(assets);
    expect(findEntriesByAssets).toHaveBeenCalledTimes(2);
  });

  it('only reports a failure for the lookup that failed', () => {
    const [looked, failing] = [createAsset('a.jpg'), createAsset('b.jpg')];

    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(filterUnusedAssets([looked])).toEqual([looked]);

    vi.mocked(findEntriesByAssets).mockImplementationOnce(() => {
      throw new Error('Broken entry');
    });

    expect(filterUnusedAssets([failing])).toBe(UNUSED_LOOKUP_FAILED);
    // The assets looked up before, in the same entries, are still shown as they were
    expect(filterUnusedAssets([looked])).toEqual([looked]);
  });

  it('counts an asset used by a template only, until the templates change', () => {
    const assets = [createAsset('a.jpg'), createAsset('b.jpg')];

    usedPaths.add('a.jpg');
    vi.mocked(findTemplatesByAssets).mockImplementation((list) =>
      list.map(() => /** @type {any} */ ([{}])),
    );
    expect(filterUnusedAssets(assets)).toEqual([]);
    // Only the assets no entry uses are looked up in the templates
    expect(findTemplatesByAssets).toHaveBeenCalledWith([assets[1]]);

    vi.mocked(findTemplatesByAssets).mockImplementation((list) => list.map(() => []));
    expect(filterUnusedAssets(assets)).toEqual([]);
    vi.mocked(getTemplateUsageSource).mockReturnValue({});
    expect(filterUnusedAssets(assets)).toEqual([assets[1]]);
  });

  it('shows no asset as unused when the templates can’t be read', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(getTemplateUsageSource).mockImplementationOnce(() => {
      throw new Error('Broken template');
    });

    expect(filterUnusedAssets([createAsset('a.jpg')])).toBe(UNUSED_LOOKUP_FAILED);
  });

  it('returns an empty list for no assets without looking anything up', () => {
    expect(filterUnusedAssets([])).toEqual([]);
    expect(findEntriesByAssets).not.toHaveBeenCalled();
  });
});
