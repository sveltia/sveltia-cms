import { _ } from '@sveltia/i18n';

import { checkExternalAssetsAvailability } from '$lib/services/assets/external/availability';
import { getAssetKind } from '$lib/services/assets/kinds';
import { cmsConfig } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import { getEntryCollectionContexts } from '$lib/services/contents/entry/contexts';
import { getField } from '$lib/services/contents/entry/fields';
import { getMediaFieldKind, MEDIA_FIELD_TYPES } from '$lib/services/contents/fields';
import { allCloudStorageServices } from '$lib/services/integrations/media-libraries/cloud';
import { parseYouTubeVideo } from '$lib/services/utils/media/video/youtube';
import { createDerivedState } from '$lib/services/utils/state.svelte';
import { getURLFileName } from '$lib/services/utils/url';

/**
 * @import {
 * AssetKind,
 * Entry,
 * ExternalAsset,
 * FlattenedEntryContent,
 * MediaLibraryService,
 * } from '$lib/types/private';
 */

/**
 * ID of the virtual location listing the files linked from entries. It’s routed like a cloud
 * storage service, at `#/assets/-/linked`.
 */
export const LINKED_FILES_SERVICE_ID = 'linked';

/**
 * Whether the given field value is an absolute URL rather than a path to a repository asset.
 */
const URL_REGEX = /^https?:\/\/\S+$/;

/**
 * Whether the given File/Image field value links to a file that is neither in the repository nor
 * on a configured cloud storage service, which have their own locations in the Asset Library. A
 * value that starts with the site’s base URL points to a repository asset, as the `public_folder`
 * option can be an absolute URL.
 * @param {string} value Field value.
 * @returns {boolean} Result.
 */
const isLinkedURL = (value) => {
  const baseURL = cmsConfig.current?._baseURL;

  return (
    URL_REGEX.test(value) &&
    !(baseURL && value.startsWith(baseURL)) &&
    !Object.values(allCloudStorageServices).some(
      ({ isEnabled, isAssetURL }) => (isEnabled?.() ?? true) && isAssetURL?.(value),
    )
  );
};

/**
 * Convert a linked URL to an asset. Since nothing but the URL is known, the file name is the last
 * path segment, and the kind is derived from that name, or is that of an Image or Video field.
 * @param {string} url URL.
 * @param {AssetKind} [fieldKind] Kind of media the field the URL comes from takes, if limited to
 * one.
 * @returns {ExternalAsset} Asset.
 */
export const createLinkedAsset = (url, fieldKind) => {
  // Fall back to the URL as the name if it can’t be parsed or has none
  const fileName = getURLFileName(url, { ignoreTrailingSlashes: true }) || url;
  const kind = getAssetKind(fileName);

  return {
    id: url,
    description: url,
    previewURL: url,
    downloadURL: url,
    fileName,
    kind: kind === 'other' ? (fieldKind ?? kind) : kind,
  };
};

/**
 * Get the widget names of the fields the given key path resolves to in the collections the entry
 * belongs to. There can be more than one, as an entry can be shared by several collections and
 * collection files.
 * @param {Entry} entry Entry.
 * @param {FlattenedEntryContent} content Localized entry content.
 * @param {string} keyPath Field key path.
 * @returns {string[]} Widget names.
 */
const getFieldWidgets = (entry, content, keyPath) =>
  getEntryCollectionContexts(entry)
    .map(({ collection, collectionFile, isIndexFile }) => {
      const field = getField({
        collectionName: collection.name,
        fileName: collectionFile?.name,
        valueMap: content,
        keyPath,
        isIndexFile,
      });

      return field?.widget ?? 'string';
    })
    .toArray();

/**
 * Collect the files linked from the File/Image fields of the given entries. A URL used by more than
 * one entry or field is listed once.
 * @param {Entry[]} entries Entries to scan.
 * @returns {ExternalAsset[]} Linked files.
 */
export const collectLinkedAssets = (entries) => {
  /** @type {Map<string, ExternalAsset>} */
  const assets = new Map();

  entries.forEach((entry) => {
    Object.values(entry.locales).forEach(({ content }) => {
      Object.entries(content).forEach(([keyPath, value]) => {
        // Pre-filter: most values are not URLs, so skip them before the field lookup
        if (typeof value !== 'string' || !isLinkedURL(value)) {
          return;
        }

        const widgets = getFieldWidgets(entry, content, keyPath);

        // A YouTube video is played by its own page rather than being a file
        if (widgets.includes('video') && parseYouTubeVideo(value)) {
          return;
        }

        if (widgets.some((widget) => MEDIA_FIELD_TYPES.includes(widget)) && !assets.has(value)) {
          assets.set(value, createLinkedAsset(value, widgets.map(getMediaFieldKind).find(Boolean)));
        }
      });
    });
  });

  return [...assets.values()];
};

/**
 * Files linked from the File/Image fields of all the entries, recomputed whenever the entries
 * change.
 * @type {{ readonly current: ExternalAsset[] }}
 */
export const linkedAssets = createDerivedState(() => collectLinkedAssets(allEntries.current));

/**
 * Virtual media library service for the files linked from entries, so that they can be browsed in
 * the Asset Library like the files on a cloud storage service. The files live elsewhere, so they
 * can only be listed, not uploaded, renamed, replaced or deleted.
 * @type {MediaLibraryService}
 */
export const linkedFilesService = {
  serviceType: 'cloud_storage',
  serviceId: LINKED_FILES_SERVICE_ID,
  /**
   * Localized label.
   * @returns {string} Label.
   */
  get serviceLabel() {
    return _('linked_files');
  },
  serviceURL: '',
  showServiceLink: false,
  hotlinking: true,
  authType: 'none',
  /**
   * List the linked files. The files live on hosts the CMS knows nothing about, so whether each one
   * can still be loaded is checked in the background, and the result is reflected in the list.
   * @returns {Promise<ExternalAsset[]>} Assets.
   */
  list: async () => {
    const assets = linkedAssets.current;

    checkExternalAssetsAvailability(assets);

    return assets;
  },
};
