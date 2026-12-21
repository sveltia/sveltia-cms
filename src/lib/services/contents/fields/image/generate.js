import { _ } from '@sveltia/i18n';

import { getStoredFocalPoint } from '$lib/services/assets/focal-point';
import { getAssetBlob } from '$lib/services/assets/info';
import { updateFieldValue } from '$lib/services/contents/draft/update';
import { getImageProperty } from '$lib/services/contents/fields/image/properties';
import { getImageFile } from '$lib/services/contents/fields/image/target';

/**
 * @import {
 * AssetFocalPoint,
 * DraftValueStoreKey,
 * EntryDraft,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import { Field, FieldKeyPath } from '$lib/types/public';
 * @import { ImageTarget } from '$lib/services/contents/fields/image/target';
 * @import {
 * ImageAnalysisRequest,
 * ImageAnalysisResult,
 * } from '$lib/services/integrations/ai/image-analysis';
 */

/**
 * Get what’s requested from an AI model for a property.
 * @param {Field} fieldConfig Subfield holding the property.
 * @param {string} locale Locale being edited.
 * @returns {ImageAnalysisRequest} Request.
 */
export const getPropertyRequest = (fieldConfig, locale) => {
  const property = getImageProperty(fieldConfig);

  return property === 'focus'
    ? { property }
    : { property: /** @type {'alt' | 'description'} */ (property), locales: [locale] };
};

/**
 * Find the source of the image a property in the given locale describes. The source is in the
 * default locale if it’s not localized, as the other locales then have the text alone.
 * @param {object} args Arguments.
 * @param {EntryDraft | null | undefined} args.draft Entry draft.
 * @param {DraftValueStoreKey} args.valueStoreKey Value store key.
 * @param {InternalLocaleCode} args.locale Locale being edited.
 * @param {FieldKeyPath} args.keyPath Key path of the source.
 * @returns {{ src?: unknown, locale: InternalLocaleCode }} Source, if any, and its locale.
 */
export const getImageSource = ({ draft, valueStoreKey, locale, keyPath }) => {
  const valueStore = draft?.[valueStoreKey] ?? {};
  const { defaultLocale = locale } = draft ?? {};
  const srcLocale = keyPath in (valueStore[locale] ?? {}) ? locale : defaultLocale;

  return { src: valueStore[srcLocale]?.[keyPath], locale: srcLocale };
};

/**
 * Get the current value of a property, to tell whether it’s edited later.
 * @param {Pick<ImageTarget, 'draft' | 'locale' | 'valueStoreKey' | 'keyPath'>} target Target
 * holding the property itself.
 * @returns {unknown[]} Value, or the position if it’s a focal point.
 */
export const getPropertyValue = ({ draft, locale, valueStoreKey, keyPath }) => {
  const valueMap = draft[valueStoreKey][locale];

  return [valueMap[keyPath], valueMap[`${keyPath}.x`], valueMap[`${keyPath}.y`]];
};

/**
 * Get the image to generate a property from.
 * @param {ImageTarget} target Target holding the source of the image.
 * @param {unknown} src Source.
 * @returns {Promise<Blob>} Image.
 * @throws {Error} If the image can’t be retrieved, e.g. one on a server that doesn’t allow it.
 */
export const getImageBlob = async (target, src) => {
  const { file, asset, url } = getImageFile(target, src);

  try {
    if (file || asset) {
      return file ?? (await getAssetBlob(/** @type {any} */ (asset)));
    }

    // An asset that has been deleted has no URL
    if (!url) {
      throw new Error('The image was not found');
    }

    const response = await fetch(url);

    if (!response.ok) {
      throw new Error(`Failed to fetch the image: ${response.status}`);
    }

    return await response.blob();
  } catch (cause) {
    throw new Error(_('image_analysis.image_unavailable'), { cause });
  }
};

/**
 * Write a generated property to the draft.
 * @param {Pick<ImageTarget, 'draft' | 'locale' | 'valueStoreKey' | 'keyPath'>} target Target
 * holding the property itself.
 * @param {Field} fieldConfig Subfield holding the property.
 * @param {ImageAnalysisResult} result Text in the locale, or a focal point.
 */
export const applyGeneratedProperty = (target, fieldConfig, result) => {
  const { draft, locale, valueStoreKey, keyPath } = target;

  updateFieldValue({
    draft,
    valueStoreKey,
    locale,
    keyPath,
    // The values of a rich text editor component live in the document of the locale
    i18n: valueStoreKey === 'extraValues' ? undefined : fieldConfig.i18n,
    value:
      getImageProperty(fieldConfig) === 'focus'
        ? (getStoredFocalPoint(/** @type {AssetFocalPoint} */ (result)) ?? null)
        : /** @type {Record<string, string>} */ (result)[locale],
  });
};
