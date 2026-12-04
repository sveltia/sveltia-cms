import { isObject } from '@sveltia/utils/object';
import { sanitize } from 'isomorphic-dompurify';

import { assetUpdatesToast } from '$lib/services/assets/data';
import { getStoredFocalPoint, normalizeFocalPoint } from '$lib/services/assets/focal-point';
import { assetsLocked, hasReadonlyAsset } from '$lib/services/assets/folders';
import { getAssetMetadataFile, getAssetMetadataPath } from '$lib/services/assets/metadata';
import { createMetadataWriteChange } from '$lib/services/assets/metadata-changes';
import { isPublishingCommit } from '$lib/services/backends/git/shared/integration';
import { saveChanges } from '$lib/services/backends/save';
import { cmsConfig } from '$lib/services/config';
import { UPDATE_TOAST_DEFAULT_STATE } from '$lib/services/contents/collection/data';
import { DEFAULT_LOCALE_KEY } from '$lib/services/contents/i18n/config/constants';
import { getDefaultMediaLibraryOptions } from '$lib/services/integrations/media-libraries/default';
import { isHttpURL, LINK_SANITIZE_OPTIONS } from '$lib/services/utils/string';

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
  getDefaultMediaLibraryOptions().config.metadata === true &&
  !assetsLocked.current &&
  !hasReadonlyAsset([asset]);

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
 * Set the text keyed by locale at the given key of the given metadata, such as the alternative
 * text, keeping the text in a locale the site no longer has. Empty text is left out, and so is the
 * key once nothing is left.
 * @param {Record<string, any>} data Metadata, changed in place.
 * @param {string} key Key, e.g. `alt`.
 * @param {Record<string, string>} values New text keyed by locale.
 */
const setLocalizedText = (data, key, values) => {
  const entries = Object.entries({ ...(isObject(data[key]) ? data[key] : {}), ...values }).filter(
    ([, value]) => typeof value === 'string' && !!value.trim(),
  );

  if (entries.length) {
    data[key] = Object.fromEntries(entries.map(([locale, value]) => [locale, value.trim()]));
  } else {
    delete data[key];
  }
};

/**
 * Set the values of the custom properties in the given metadata, keeping the other properties. A
 * string is trimmed, and an empty one removes the value, and so does a localized value with no text
 * left. The `fields` object goes once nothing is left in it.
 * @param {Record<string, any>} data Metadata, changed in place.
 * @param {Record<string, any>} values Values keyed by property name.
 */
const setCustomFieldValues = (data, values) => {
  /** @type {Record<string, any>} */
  const fields = isObject(data.fields) ? { ...data.fields } : {};

  Object.entries(values).forEach(([name, value]) => {
    if (typeof value === 'number' || typeof value === 'boolean') {
      fields[name] = value;

      return;
    }

    if (isObject(value)) {
      setLocalizedText(fields, name, value);

      return;
    }

    const text = typeof value === 'string' ? value.trim() : '';

    if (text) {
      fields[name] = text;
    } else {
      delete fields[name];
    }
  });

  if (Object.keys(fields).length) {
    data.fields = fields;
  } else {
    delete data.fields;
  }
};

/**
 * Create the text of an asset metadata file with the given values. The properties of the file the
 * CMS doesn’t edit, such as the source of a stock photo, or anything added outside the CMS, are
 * kept as they are, and so is the alternative text in a locale the site no longer has.
 * @param {object} args Arguments.
 * @param {string} [args.text] Text of the current file, if any.
 * @param {EditableAssetMetadata} args.values New values. Empty values are left out.
 * @returns {string | undefined} Text of the file, or `undefined` if there’s nothing left to keep.
 */
export const createAssetMetadataText = ({
  text,
  values: { credit, alt, description, license, fields, tags, focus },
}) => {
  /** @type {Record<string, any>} */
  let data = {};

  try {
    const parsed = text ? JSON.parse(text) : {};

    if (isObject(parsed)) {
      data = parsed;
    }
  } catch {
    // A file that can’t be read is written anew
  }

  const sanitizedCredit = sanitize(credit.trim(), LINK_SANITIZE_OPTIONS).trim();

  if (sanitizedCredit) {
    data.credit = sanitizedCredit;
  } else {
    delete data.credit;
  }

  setLocalizedText(data, 'alt', alt);

  if (description) {
    setLocalizedText(data, 'description', description);
  }

  if (license) {
    const name = license.name.trim();
    const url = license.url.trim();

    if (name) {
      // Only a web page can be linked to
      data.license = { name, ...(isHttpURL(url) ? { url } : {}) };
    } else {
      delete data.license;
    }
  }

  if (fields) {
    setCustomFieldValues(data, fields);
  }

  if (tags) {
    // A tag from a collection can be a number, e.g. an entry ID
    const tagList = [...new Set(tags.map((tag) => String(tag).trim()).filter(Boolean))];

    if (tagList.length) {
      data.tags = tagList;
    } else {
      delete data.tags;
    }
  }

  if (focus !== undefined) {
    // The center is where the focal point is when none is set, so it isn’t written
    const point = focus ? getStoredFocalPoint(normalizeFocalPoint(focus)) : undefined;

    if (point) {
      data.focus = point;
    } else {
      delete data.focus;
    }
  }

  return Object.keys(data).length ? `${JSON.stringify(data, null, 2)}\n` : undefined;
};

/**
 * Get the change that writes the given metadata values to the metadata file of the given asset.
 * @param {Pick<Asset, 'path'>} asset Asset.
 * @param {EditableAssetMetadata} values New values.
 * @returns {FileChange | undefined} Change, or `undefined` if there’s nothing to change.
 */
export const getAssetMetadataUpdate = (asset, values) => {
  const file = getAssetMetadataFile(asset.path);

  return createMetadataWriteChange(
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
  const change = getAssetMetadataUpdate(asset, values);

  if (!change) {
    return;
  }

  /** @type {CommitOptions} */
  const options = { commitType: 'updateMedia' };

  await saveChanges({ changes: [change], options });

  assetUpdatesToast.current = {
    ...UPDATE_TOAST_DEFAULT_STATE,
    saved: true,
    published: isPublishingCommit(options),
    count: 1,
  };
};
