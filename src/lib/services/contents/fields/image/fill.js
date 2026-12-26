import { getStoredFocalPoint } from '$lib/services/assets/focal-point';
import { updateFieldValue } from '$lib/services/contents/draft/update';
import { addObjectFields, removeObjectFields } from '$lib/services/contents/draft/update/object';
import { getKeysByPrefix, hasChildKeyPaths } from '$lib/services/contents/entry/key-paths';
import { getAltTextForLocale } from '$lib/services/contents/fields/file/alt';
import { getFilePropertyValue } from '$lib/services/contents/fields/image/info';
import { getAffectedLocales } from '$lib/services/contents/fields/image/locales';
import {
  FILE_IMAGE_PROPERTY_NAMES,
  getEmptyImagePropertyValue,
  getImageKeyPathPrefix,
  getImageProperty,
} from '$lib/services/contents/fields/image/properties';
import {
  getImageField,
  getImageKeyPath,
  getImageSubFields,
  isImageComponentSource,
} from '$lib/services/contents/fields/image/target';
import { isFieldLeftUnset, isUnsetOptionEnabled } from '$lib/services/contents/fields/unset';
import { isFieldMirrored, isFieldTranslatable } from '$lib/services/contents/i18n/fields';

/**
 * @import { AssetMetadata, InternalLocaleCode } from '$lib/types/private';
 * @import { ObjectField } from '$lib/types/public';
 * @import { ImageInfo } from '$lib/services/contents/fields/image/info';
 * @import { ImageTarget } from '$lib/services/contents/fields/image/target';
 */

/**
 * Get the arguments to add or remove the properties of an image with the functions for an Object
 * field.
 * @param {ImageTarget} target Target, whose image is held by an Object field.
 * @returns {Omit<Parameters<typeof addObjectFields>[0], 'locale'>} Arguments, without the locale.
 */
const getObjectFieldArgs = (target) => ({
  draft: target.draft,
  valueStoreKey: target.valueStoreKey,
  keyPath: getImageKeyPath(target),
  fieldConfig: /** @type {ObjectField} */ (/** @type {unknown} */ (getImageField(target))),
});

/**
 * Add the properties of an image to the draft with their default values, unless they’re there
 * already. An optional field without an image holds `null`, which would otherwise win over the
 * properties on save, also in the other locales affected.
 * @param {ImageTarget} target Target.
 */
export const addImageProperties = (target) => {
  // The fields of a component are always there
  if (isImageComponentSource(target)) {
    return;
  }

  const { draft, locale, valueStoreKey } = target;
  const prefix = `${getImageKeyPath(target)}.`;
  const added = getKeysByPrefix(draft[valueStoreKey][locale], prefix, { live: true }).length > 0;
  const args = getObjectFieldArgs(target);

  [...(added ? [] : [locale]), ...getAffectedLocales(target, 'add')].forEach((code) => {
    addObjectFields({ ...args, locale: code });
  });
};

/**
 * Remove an image with its properties from the draft, also from the other locales affected.
 * @param {ImageTarget} target Target, whose image is held by an Object field.
 */
export const removeImageProperties = (target) => {
  const args = getObjectFieldArgs(target);

  [target.locale, ...getAffectedLocales(target, 'remove')].forEach((code) => {
    removeObjectFields({ ...args, locale: code });
  });
};

/**
 * Get the text a property is filled in with from the metadata of an image.
 * @param {string} property Property name.
 * @param {AssetMetadata | undefined} metadata Metadata.
 * @param {InternalLocaleCode} locale Locale.
 * @returns {string} Text. Empty if there’s none.
 */
const getMetadataText = (property, metadata, locale) =>
  (property === 'credit'
    ? metadata?.credit
    : getAltTextForLocale(property === 'alt' ? metadata?.alt : metadata?.description, locale)) ??
  '';

/**
 * Fill in the properties of an image that has just been selected. Those telling about the file
 * itself, like the size and the focal point, always follow the new image, or are cleared if
 * they’re unknown. A text taken from the metadata replaces an empty one, or the one taken from the
 * previous image, but never one the user has written. With an image shared by the locales, the text
 * is filled in for each of them. A property that can’t be edited in the locale, as it’s not
 * localized or follows the default locale, is left alone.
 * @param {ImageTarget} target Target, holding the new image by now.
 * @param {ImageInfo} info Result of {@link getImageInfo}.
 * @returns {boolean} Whether the credit of the new image, if any, is now one of its properties, so
 * the user doesn’t have to insert it by hand.
 */
export const fillImageProperties = (target, info) => {
  const { draft, locale, valueStoreKey, keyPath } = target;
  const { metadata, previousMetadata, previousCredit, credit } = info;
  const valueStore = draft[valueStoreKey];
  const inEditorComponent = valueStoreKey === 'extraValues';
  const otherLocales = getAffectedLocales(target, 'fill');
  const prefix = getImageKeyPathPrefix(keyPath);
  // With the `unset_optional_fields` output option, a locale with the image can lack a property
  const unsetAllowed = !inEditorComponent && isUnsetOptionEnabled();
  let creditFilled = false;

  const subFields = getImageSubFields(target).filter(
    ({ i18n }) =>
      inEditorComponent ||
      locale === draft.defaultLocale ||
      isFieldTranslatable(i18n) ||
      i18n === 'sync',
  );

  subFields.forEach((subField) => {
    const property = getImageProperty(subField);
    const propertyKeyPath = `${prefix}${subField.name}`;

    const locales = [
      locale,
      // A property with the same value in every locale is copied on its own, and a locale without
      // the property can’t have one
      ...(isFieldMirrored(subField.i18n)
        ? []
        : otherLocales.filter(
            (code) =>
              Object.hasOwn(valueStore[code], propertyKeyPath) ||
              hasChildKeyPaths(valueStore[code], propertyKeyPath) ||
              (unsetAllowed && hasChildKeyPaths(valueStore[code], prefix.slice(0, -1))),
          )),
    ];

    /**
     * Set the value of the property.
     * @param {any} value Value.
     * @param {InternalLocaleCode[]} [targetLocales] Locales.
     */
    const setValue = (value, targetLocales = locales) => {
      targetLocales.forEach((code) => {
        // An optional property isn’t added only to be left empty
        if (
          (value === null || value === '') &&
          !inEditorComponent &&
          isFieldLeftUnset({
            fieldConfig: subField,
            keyPath: propertyKeyPath,
            locale: code,
            valueMap: valueStore[code],
          })
        ) {
          return;
        }

        updateFieldValue({
          draft,
          valueStoreKey,
          locale: code,
          keyPath: propertyKeyPath,
          // The values of a component live in the document of the locale
          i18n: inEditorComponent ? undefined : subField.i18n,
          value,
        });
      });
    };

    if (property && FILE_IMAGE_PROPERTY_NAMES.includes(property)) {
      setValue(
        getFilePropertyValue(subField, info, locale) ?? getEmptyImagePropertyValue(property),
      );
    }

    if (property === 'focus') {
      const focus = getStoredFocalPoint(metadata?.focus);

      setValue(focus ? { ...focus } : null);
    }

    if (property === 'alt' || property === 'description' || property === 'credit') {
      const isCredit = property === 'credit';

      locales.forEach((code) => {
        const currentText = valueStore[code][propertyKeyPath] || '';

        const previousText =
          getMetadataText(property, previousMetadata, code) || (isCredit && previousCredit) || '';

        const text = getMetadataText(property, metadata, code) || (isCredit && credit) || '';

        if ((!currentText || currentText === previousText) && currentText !== text) {
          setValue(text, [code]);
        }

        if (isCredit && code === locale) {
          creditFilled = valueStore[code][propertyKeyPath] === text;
        }
      });
    }
  });

  return creditFilled;
};
