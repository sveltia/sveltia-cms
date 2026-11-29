import { getAssetReferenceTarget } from '$lib/services/assets/reference-target';
import { findEntriesByAssets } from '$lib/services/assets/references';
import { allEntries } from '$lib/services/contents';
import { getOrCreate } from '$lib/services/utils/cache';

/**
 * @import { Asset, Entry } from '$lib/types/private';
 * @import { AssetReferenceTarget } from '$lib/services/assets/references';
 */

/**
 * Whether each asset is used by any of the entries, keyed by the entry list, then by the asset. The
 * entry list is replaced whenever an entry changes, and an asset whenever its file does, so neither
 * cache goes stale, and an asset looked up once isn’t looked up again until either changes, e.g. as
 * the list is sorted or another folder is selected.
 * @type {WeakMap<Entry[], WeakMap<Asset, boolean>>}
 */
const usageCache = new WeakMap();

/**
 * Result of {@link filterUnusedAssets} when the assets couldn’t be looked up: no asset, as it can’t
 * tell which ones are unused. A list can tell this apart from there being no unused asset by
 * comparing a result with it, which follows the result through to where it’s shown. It’s frozen, as
 * it’s shared by every failed lookup.
 * @type {Asset[]}
 */
export const UNUSED_LOOKUP_FAILED = /** @type {Asset[]} */ (
  /** @type {unknown} */ (Object.freeze([]))
);

/**
 * Check which of the given targets the entries hold, in one pass over the entries.
 * @param {AssetReferenceTarget[]} targets Targets.
 * @param {Entry[]} entries Entries to be searched.
 * @returns {boolean[]} Whether each target is used, in the order of the targets.
 */
const findUsage = (targets, entries) =>
  targets.length
    ? findEntriesByAssets(targets, { entries }).map((usedEntries) => !!usedEntries.length)
    : [];

/**
 * Look up whether the given assets are used by any of the entries, the same way the Info pane’s
 * Used in list does. The assets matched by URL are looked up apart from those matched by the asset
 * itself, as in an entry-relative folder: those have to be resolved from every value, which would
 * rule out the cheap check that skips most values for all of them.
 * @param {Asset[]} assets Assets.
 * @param {Entry[]} entries Entries to be searched.
 * @returns {boolean[]} Whether each asset is used, in the order of the assets.
 */
const lookUpUsage = (assets, entries) => {
  /** @type {{ index: number, target: AssetReferenceTarget }[]} */
  const byURL = [];
  /** @type {{ index: number, target: AssetReferenceTarget }[]} */
  const byAsset = [];

  assets.forEach((asset, index) => {
    const target = getAssetReferenceTarget(asset);

    (target.url === undefined ? byAsset : byURL).push({ index, target });
  });

  /** @type {boolean[]} */
  const results = [];

  [byURL, byAsset].forEach((group) => {
    const usage = findUsage(
      group.map(({ target }) => target),
      entries,
    );

    group.forEach(({ index }, i) => {
      results[index] = usage[i];
    });
  });

  return results;
};

/**
 * Filter the given assets down to those no entry uses. Every entry is searched, including one no
 * collection lists, which the Info pane’s Used in list leaves out, but only in the field values
 * that list searches, so a file linked from a body, or used by the site’s templates, still counts
 * as unused.
 * @param {Asset[]} assets Assets.
 * @param {object} [options] Options.
 * @param {Entry[]} [options.entries] Entries to be searched.
 * @returns {Asset[]} Unused assets, in the order given, or {@link UNUSED_LOOKUP_FAILED} if the
 * lookup fails, so that no asset is offered for deletion without knowing whether it’s used.
 */
export const filterUnusedAssets = (assets, { entries = allEntries.current } = {}) => {
  const cache = getOrCreate(usageCache, entries, () => new WeakMap());
  const uncached = assets.filter((asset) => !cache.has(asset));
  /** @type {boolean[]} */
  let usage;

  try {
    usage = lookUpUsage(uncached, entries);
  } catch (/** @type {any} */ ex) {
    // eslint-disable-next-line no-console
    console.error(ex);

    // Nothing is cached, so the assets are looked up again next time
    return UNUSED_LOOKUP_FAILED;
  }

  usage.forEach((used, index) => {
    cache.set(uncached[index], used);
  });

  return assets.filter((asset) => !cache.get(asset));
};
