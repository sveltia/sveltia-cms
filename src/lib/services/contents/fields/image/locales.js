import {
  getAncestorKeyPaths,
  hasChildKeyPaths,
  hasObject,
} from '$lib/services/contents/entry/key-paths';
import { getImageField, getImageKeyPath } from '$lib/services/contents/fields/image/target';
import { isFieldUnset, isUnsetOptionEnabled } from '$lib/services/contents/fields/unset';
import {
  isFieldI18nDisabled,
  isFieldMirrored,
  isFieldTranslatable,
} from '$lib/services/contents/i18n/fields';

/**
 * @import { InternalLocaleCode } from '$lib/types/private';
 * @import { ImageTarget } from '$lib/services/contents/fields/image/target';
 */

/**
 * Get the other locales affected by an operation on an image, besides the locale being edited. How
 * the source is localized decides which locales depend on it:
 * - `true`: none, as each locale has an image of its own.
 * - `duplicate` and `sync`: all, as they show the same image. The image as a whole is added to and
 * removed from them automatically, but their own text has to be filled in.
 * - `duplicate_if_empty`: those without an image of their own, if the image is in the default
 * locale.
 * - `false`: those with the text alone, if the image is in the default locale. They have no source
 * to be filled in along with.
 *
 * The values of a rich text editor component live in the document of the locale, so no other locale
 * is affected.
 * @param {ImageTarget} target Target.
 * @param {'add' | 'fill' | 'remove'} operation Operation: adding the properties before an image is
 * selected, filling them in once it’s been selected, or removing the image.
 * @returns {InternalLocaleCode[]} Locales.
 */
export const getAffectedLocales = (target, operation) => {
  const { draft, locale, valueStoreKey, keyPath: srcKeyPath, fieldConfig } = target;

  if (valueStoreKey !== 'currentValues') {
    return [];
  }

  const { currentValues, defaultLocale } = draft;
  const i18n = fieldConfig?.i18n;
  const keyPath = getImageKeyPath(target);
  const isDefaultLocale = locale === defaultLocale;
  const isFallback = isDefaultLocale && i18n === 'duplicate_if_empty';

  const affected =
    operation === 'fill'
      ? isFieldMirrored(i18n) || isFallback
      : (isFallback || (isDefaultLocale && isFieldI18nDisabled(i18n))) &&
        isFieldTranslatable(getImageField(target).i18n);

  if (!affected) {
    return [];
  }

  return Object.keys(currentValues).filter((code) => {
    const content = currentValues[code];

    if (code === locale) {
      return false;
    }

    // An optional field without an image
    if (operation === 'add') {
      return (
        content[keyPath] === null ||
        // With the `unset_optional_fields` output option, the image can be left unset, but an
        // object it’s in that has been left unset or removed isn’t added along with it
        (isUnsetOptionEnabled() &&
          isFieldUnset(content, keyPath) &&
          getAncestorKeyPaths(keyPath).every((path) => hasObject(content, path)))
      );
    }

    const isSameImage = content[srcKeyPath] === currentValues[locale][srcKeyPath];

    return operation === 'fill'
      ? isSameImage
      : hasChildKeyPaths(content, keyPath) && (isSameImage || !content[srcKeyPath]);
  });
};
