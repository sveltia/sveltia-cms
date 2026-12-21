import { assetUpdatesToast } from '$lib/services/assets/data';
import { assetsLocked, hasReadonlyAsset } from '$lib/services/assets/folders';
import { getAssetMetadataFile, getAssetMetadataPath } from '$lib/services/assets/metadata';
import { createMetadataWriteChanges } from '$lib/services/assets/metadata-changes';
import { createAssetMetadataText } from '$lib/services/assets/metadata-text';
import { createLocalizedError } from '$lib/services/backends/git/shared/errors';
import { isPublishingCommit } from '$lib/services/backends/git/shared/integration';
import { saveChanges } from '$lib/services/backends/save';
import { cmsConfig } from '$lib/services/config';
import { UPDATE_TOAST_DEFAULT_STATE } from '$lib/services/contents/collection/data';
import { DEFAULT_LOCALE_KEY } from '$lib/services/contents/i18n/config/constants';
import { getAssetMetadataOptions } from '$lib/services/integrations/media-libraries/default';
import { getAssetReview } from '$lib/services/workflow/asset-branch';
import { isAssetReviewRequired } from '$lib/services/workflow/asset-review';
import { saveAssetRequest } from '$lib/services/workflow/operations';

/**
 * @import {
 * Asset,
 * CommitOptions,
 * EditableAssetMetadata,
 * FileChange,
 * } from '$lib/types/private';
 * @import { LocaleCode } from '$lib/types/public';
 */

/**
 * Check whether the metadata of the given asset can be edited, which takes the `metadata` option of
 * the default media library. The metadata already in the repository is shown either way. Like any
 * other change to an asset, it’s committed straight to the configured branch, so it can’t be made
 * by an Open Authoring contributor or a user who can’t push to the branch, nor to an asset in a
 * read-only folder.
 * @param {Asset} asset Asset.
 * @returns {boolean} Result.
 */
export const canEditAssetMetadata = (asset) =>
  getAssetMetadataOptions().enabled && !assetsLocked.current && !hasReadonlyAsset([asset]);

/**
 * Get the locales the alternative text of an asset is written in: the site’s locales, or
 * {@link DEFAULT_LOCALE_KEY} for a monolingual site.
 * @returns {(LocaleCode | typeof DEFAULT_LOCALE_KEY)[]} Locales.
 */
export const getAssetMetadataLocales = () => {
  const locales = cmsConfig.current?.i18n?.locales;

  return Array.isArray(locales) && locales.length ? locales : [DEFAULT_LOCALE_KEY];
};

/**
 * Get the locale the alternative text of an asset is written in first, which an entry without i18n
 * falls back to: the site’s default locale, or {@link DEFAULT_LOCALE_KEY} for a monolingual site.
 * @returns {LocaleCode | typeof DEFAULT_LOCALE_KEY} Locale.
 */
export const getAssetMetadataDefaultLocale = () => {
  const locales = getAssetMetadataLocales();
  const defaultLocale = cmsConfig.current?.i18n?.default_locale;

  return defaultLocale && locales.includes(defaultLocale) ? defaultLocale : locales[0];
};

/**
 * Get the changes that write the given metadata values to the metadata file of the given asset.
 * @param {Pick<Asset, 'path'>} asset Asset.
 * @param {EditableAssetMetadata} values New values.
 * @returns {FileChange[]} Changes, empty if there’s nothing to change.
 */
export const getAssetMetadataUpdates = (asset, values) => {
  const file = getAssetMetadataFile(asset.path);

  return createMetadataWriteChanges(
    file,
    getAssetMetadataPath(asset.path),
    createAssetMetadataText({ text: file?.text, values }),
  );
};

/**
 * Save the given metadata values of the given asset to its metadata file, creating the file if
 * needed, or deleting it once nothing is left in it.
 * @param {Asset} asset Asset.
 * @param {EditableAssetMetadata} values New values.
 */
export const saveAssetMetadata = async (asset, values) => {
  const changes = getAssetMetadataUpdates(asset, values);

  if (!changes.length) {
    return;
  }

  /** @type {CommitOptions} */
  const options = { commitType: 'updateMedia' };

  if (isAssetReviewRequired(asset.folder)) {
    // The metadata of a file that is about to be deleted isn’t edited
    if (getAssetReview(asset)?.kind === 'delete') {
      throw createLocalizedError(
        'The file has changes waiting for review.',
        'assets_pending_change',
      );
    }

    await saveAssetRequest({ changes, savingAssets: [], options });
    assetUpdatesToast.current = { ...UPDATE_TOAST_DEFAULT_STATE, submitted: true, count: 1 };

    return;
  }

  await saveChanges({ changes, options });

  assetUpdatesToast.current = {
    ...UPDATE_TOAST_DEFAULT_STATE,
    saved: true,
    published: isPublishingCommit(options),
    count: 1,
  };
};
