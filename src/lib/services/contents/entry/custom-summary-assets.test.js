import { beforeEach, describe, expect, test, vi } from 'vitest';

import { waitForAssetURL } from '$lib/services/api/asset-proxy';
import { createGetAsset } from '$lib/services/api/preview-data';

import { createSummaryAssets } from './custom-summary-assets';

vi.mock('$lib/services/api/asset-proxy', () => ({ waitForAssetURL: vi.fn() }));
vi.mock('$lib/services/api/preview-data', () => ({ createGetAsset: vi.fn() }));

/** @type {any} */
const entry = { slug: 'ann' };

describe('createSummaryAssets()', () => {
  const source = { entry, collectionName: 'people', locale: '_default' };
  const getter = vi.fn();
  const onUpdate = vi.fn();

  beforeEach(() => {
    getter.mockReset().mockImplementation((path) => (path === 'gone' ? undefined : { path }));
    vi.mocked(createGetAsset).mockReturnValue(getter);
    vi.mocked(waitForAssetURL).mockReset().mockResolvedValue(false);
  });

  test('holds the assets until the row is shown', () => {
    const assets = createSummaryAssets(onUpdate);

    assets.setSource(source);

    expect(assets.getAsset('a.png')).toBeUndefined();
    expect(getter).not.toHaveBeenCalled();
    assets.show();
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(assets.getAsset('a.png')).toEqual({ path: 'a.png' });
  });

  test('doesn’t update a shown row that didn’t ask for an asset', () => {
    const assets = createSummaryAssets(onUpdate);

    assets.show();

    expect(onUpdate).not.toHaveBeenCalled();
  });

  test('returns nothing for an empty or non-string path, or without a source', () => {
    const assets = createSummaryAssets(onUpdate);

    assets.show();

    expect(assets.getAsset('a.png')).toBeUndefined();
    assets.setSource(source);
    expect(assets.getAsset('')).toBeUndefined();
    expect(assets.getAsset(/** @type {any} */ (undefined))).toBeUndefined();
    expect(assets.getAsset(/** @type {any} */ (1))).toBeUndefined();
    expect(getter).not.toHaveBeenCalled();
  });

  test('keeps each asset until the source changes', () => {
    const assets = createSummaryAssets(onUpdate);

    assets.setSource(source);
    assets.show();

    const asset = assets.getAsset('a.png');

    assets.setSource({ ...source });
    expect(assets.getAsset('a.png')).toBe(asset);
    expect(getter).toHaveBeenCalledTimes(1);

    // A missing asset isn’t kept, so it can be found later
    assets.getAsset('gone');
    assets.getAsset('gone');
    expect(getter).toHaveBeenCalledTimes(3);

    [{ entry: {} }, { collectionName: 'other' }, { locale: 'fr' }].forEach((change) => {
      assets.setSource({ .../** @type {any} */ (source), ...change });
      expect(assets.getAsset('a.png')).not.toBe(asset);
      assets.setSource(source);
    });
  });

  test('updates when the URL of an asset changes, unless it’s stale', async () => {
    const assets = createSummaryAssets(onUpdate);

    vi.mocked(waitForAssetURL).mockResolvedValue(true);
    assets.setSource(source);
    assets.show();
    assets.getAsset('a.png');
    await Promise.resolve();
    expect(onUpdate).toHaveBeenCalledTimes(1);

    // The row shows another entry by the time the URL arrives
    assets.getAsset('b.png');
    assets.setSource({ ...source, entry: /** @type {any} */ ({}) });
    await Promise.resolve();
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });

  test('doesn’t update once disposed', async () => {
    const assets = createSummaryAssets(onUpdate);

    vi.mocked(waitForAssetURL).mockResolvedValue(true);
    assets.setSource(source);
    assets.getAsset('a.png');
    assets.dispose();
    assets.show();
    assets.getAsset('a.png');
    await Promise.resolve();

    expect(onUpdate).not.toHaveBeenCalled();
  });
});
