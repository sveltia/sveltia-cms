import { getAssetBlobURL, getAssetPublicURL } from '$lib/services/assets/info';
import { isMediaKind } from '$lib/services/assets/kinds';
import { getAssetReferenceTarget } from '$lib/services/assets/reference-target';
import { getEntriesByAssets } from '$lib/services/assets/references';
import { findTemplatesByAssets } from '$lib/services/assets/template-usage';
import { backend } from '$lib/services/backends';
import { allEntries } from '$lib/services/contents';
import { getExistingCompanionFileEntries } from '$lib/services/contents/collection/companions';
import { getOrCreateAsync } from '$lib/services/utils/cache';
import { getMediaMetadata } from '$lib/services/utils/media';
import { encodePathSegments } from '$lib/services/utils/url';
import { getPublishedVersion, unpublishedEntries } from '$lib/services/workflow';
import { getWorkflowFileEntries } from '$lib/services/workflow/predicates';

/**
 * @import { Asset, AssetDetails, Entry, UnpublishedEntry } from '$lib/types/private';
 * @import { TemplateUsage } from '$lib/services/assets/template-usage';
 */

/**
 * The part of {@link AssetDetails} that comes from the file itself.
 * @typedef {Pick<AssetDetails, 'dimensions' | 'duration' | 'createdDate' | 'coordinates'>}
 * MediaMetadata
 */

/**
 * Media metadata for the assets looked at so far, keyed by asset SHA. Collecting it downloads the
 * file, decodes it to read its dimensions and scans it for Exif data, and the result depends on
 * nothing but the file’s content, so it’s gathered once per file rather than once per component
 * asking for it — the info panel and the toolbar both ask as soon as an asset is selected.
 * @type {Map<string, Promise<MediaMetadata>>}
 */
const cachedMetadata = new Map();

/* v8 ignore next */
/**
 * Reset the media metadata cache. This is used in tests to reset the state between tests.
 */
export const _resetAssetMetadataCache = () => {
  cachedMetadata.clear();
};

/** @type {AssetDetails} */
export const defaultAssetDetails = {
  publicURL: undefined,
  repoBlobURL: undefined,
  dimensions: undefined,
  duration: undefined,
  usedEntries: [],
};

/**
 * Collect the media metadata of the given asset, if it’s a kind that has any.
 * @param {Asset} asset Asset.
 * @returns {Promise<MediaMetadata>} Metadata, or an empty object for a file with no media info.
 */
const collectMediaMetadata = async (asset) => {
  const { kind } = asset;

  if (!isMediaKind(kind)) {
    return {};
  }

  const blobURL = await getAssetBlobURL(asset);

  return blobURL ? getMediaMetadata(asset, blobURL, kind) : {};
};

/**
 * Get the media metadata of the given asset, reusing what was collected for the same file before.
 * A failed attempt isn’t remembered, so a later caller can try again.
 * @param {Asset} asset Asset.
 * @returns {Promise<MediaMetadata>} Metadata.
 */
const getMediaMetadataOnce = (asset) => {
  const { sha } = asset;

  if (!sha) {
    return collectMediaMetadata(asset);
  }

  return getOrCreateAsync(cachedMetadata, sha, () => collectMediaMetadata(asset));
};

/**
 * Get the given asset’s extra info. The media metadata is left out if the file can’t be downloaded.
 * @param {Asset} asset Asset.
 * @returns {Promise<Omit<AssetDetails, 'usedEntries' | 'usedTemplates'>>} Details. `usedEntries` is
 * not included because it can be expensive to fetch; use `getAssetUsedEntries` to fetch when
 * needed.
 */
export const getAssetDetails = async (asset) => {
  const { path } = asset;
  const { blobBaseURL } = backend.current?.repository ?? {};

  const metaData = await getMediaMetadataOnce(asset).catch((/** @type {any} */ ex) => {
    // The file couldn’t be downloaded, so the media info is left out, but not the URLs below
    // eslint-disable-next-line no-console
    console.error(ex);

    return {};
  });

  // The URLs are derived from the asset’s path and the current config rather than its content, so
  // they’re resolved per call instead of being cached with the metadata
  return {
    ...metaData,
    publicURL: getAssetPublicURL(asset),
    // Encode the path, as a file name can contain `#`, `?` or `%`, which would break the URL
    repoBlobURL: blobBaseURL ? `${blobBaseURL}/${encodePathSegments(path)}` : undefined,
  };
};

/**
 * Get the list of entries using the given asset. An asset is matched by its public path, in the
 * form it’s stored in a field value, or else by the asset itself, as in an entry-relative folder,
 * where a value like `images/photo.jpg` refers to a different file in each entry’s folder, so only
 * a value resolving to the asset refers to it.
 * @param {Asset} asset Asset.
 * @param {object} [options] Options.
 * @param {boolean} [options.includeDrafts] Whether to search the unpublished entries on the
 * Editorial Workflow pull requests as well, the ones the CMS shows in place of the published ones.
 * An entry using the asset both as published and as a draft is listed once, as the draft, which is
 * what the entry editor opens.
 * @returns {Promise<Entry[]>} List of entries using the asset.
 */
export const getAssetUsedEntries = async (asset, { includeDrafts = false } = {}) => {
  const drafts = includeDrafts ? unpublishedEntries.current : [];

  // The companion files a pull request holds stand for its entry
  const fileDrafts = new Map(
    drafts.flatMap((draft) => getWorkflowFileEntries(draft).map((file) => [file, draft])),
  );

  const [found] = await getEntriesByAssets([getAssetReferenceTarget(asset)], {
    entries: drafts.length
      ? [...allEntries.current, ...drafts, ...fileDrafts.keys()]
      : allEntries.current,
  });

  if (!drafts.length) {
    return found;
  }

  const entries = [...new Set(found.map((entry) => fileDrafts.get(entry) ?? entry))];

  // The published version of a draft, along with its companion files, is the same entry
  const replaced = new Set(
    entries.flatMap((entry) => {
      const published = getPublishedVersion(entry);
      const { collectionName } = /** @type {Partial<UnpublishedEntry>} */ (entry).workflow ?? {};

      if (!published) {
        return [];
      }

      return collectionName
        ? [published, ...getExistingCompanionFileEntries(collectionName, [published])]
        : [published];
    }),
  );

  return entries.filter((entry) => !replaced.has(entry));
};

/**
 * Get the list of entry templates using the given asset. Kept apart from
 * {@link getAssetUsedEntries}, as templates aren’t rewritten when an asset is renamed or moved.
 * @param {Asset} asset Asset.
 * @returns {TemplateUsage[]} Templates using the asset.
 */
export const getAssetUsedTemplates = (asset) => findTemplatesByAssets([asset])[0];
