import { getAssetReferenceTarget } from '$lib/services/assets/reference-target';
import { findEntriesByAssets } from '$lib/services/assets/references';
import { allEntries } from '$lib/services/contents';
import { getOrCreate, memoizeOnSources } from '$lib/services/utils/cache';
import { allUnpublishedEntries } from '$lib/services/workflow';

/**
 * @import { Asset, Entry } from '$lib/types/private';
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
 * Look up whether the given assets are used by any of the entries, the same way the Info pane’s
 * Used in list does, in one pass over the entries.
 * @param {Asset[]} assets Assets.
 * @param {Entry[]} entries Entries to be searched.
 * @returns {boolean[]} Whether each asset is used, in the order of the assets.
 */
const lookUpUsage = (assets, entries) =>
  assets.length
    ? findEntriesByAssets(
        assets.map((asset) => getAssetReferenceTarget(asset)),
        { entries },
      ).map((usedEntries) => !!usedEntries.length)
    : [];

/**
 * Get every entry an asset may be used by: the entries on the configured branch, and the drafts on
 * the Editorial Workflow pull requests along with the entries riding along with them, which would
 * break when published if the asset were deleted in the meantime. The drafts of the pull requests
 * contributors have opened from their forks are included too: they’re only searched, never shown or
 * changed, so the worst they can do is keep an asset from being listed as unused. A list is only
 * built again once either of them has changed, so the usage cache keyed by it stays valid.
 * @returns {Entry[]} Entries.
 */
const getSearchedEntries = memoizeOnSources(
  () => [allEntries.current, allUnpublishedEntries.current],
  (entries, drafts) =>
    drafts.length
      ? [
          ...entries,
          ...drafts.flatMap((draft) => [
            draft,
            ...(draft.workflow.companions ?? []).map(({ entry }) => entry),
          ]),
        ]
      : entries,
);

/**
 * Filter the given assets down to those no entry uses. Every entry is searched, including one no
 * collection lists and an unpublished one, which the Info pane’s Used in list leaves out, but only
 * in the field values that list searches, so a file linked from a body, or used by the site’s
 * templates, still counts as unused.
 * @param {Asset[]} assets Assets.
 * @param {object} [options] Options.
 * @param {Entry[]} [options.entries] Entries to be searched.
 * @returns {Asset[]} Unused assets, in the order given, or {@link UNUSED_LOOKUP_FAILED} if the
 * lookup fails, so that no asset is offered for deletion without knowing whether it’s used.
 */
export const filterUnusedAssets = (assets, { entries = getSearchedEntries() } = {}) => {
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
