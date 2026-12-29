/**
 * Apply the changes to a whole parsed file, according to how it holds the locales.
 */

import { applyChanges } from '$lib/services/config/editor/migration/apply';
import { getFillValue } from '$lib/services/config/editor/migration/fill';
import { isPlainObject, isValueEmpty } from '$lib/services/utils/object';

/**
 * @import { KeyPathMove } from '$lib/services/config/editor/migration/apply';
 * @import {
 * ContentFieldChange,
 * InternalI18nOptions,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 */

/**
 * @typedef {object} DocumentResult
 * @property {any} content New content. It’s the content given if nothing has changed.
 * @property {boolean} changed Whether anything has changed.
 * @property {boolean} conflict Whether a value would be overwritten.
 * @property {boolean} bodyField Whether a change involves the text below the front matter.
 * @property {KeyPathMove[]} moves How key paths have moved.
 * @property {{ path: string[], change: ContentFieldChange }[]} filled Properties added.
 */

/**
 * @typedef {object} DocumentOptions
 * @property {ContentFieldChange[]} changes Changes to the fields of the file.
 * @property {InternalI18nOptions} i18n I18n configuration of the collection or collection file.
 * @property {InternalLocaleCode} [locale] Locale of the file, for a file per locale.
 * @property {boolean} isToml Whether the file is written as TOML.
 * @property {string} [bodyKey] Property written below the front matter rather than in it, if any.
 */

/**
 * Check whether the changes would move or remove the body text, and leave out the ones that have
 * nothing to do with it.
 * @param {any} content Content at the top of the file.
 * @param {ContentFieldChange[]} changes Changes.
 * @param {string} bodyKey Property holding the body text.
 * @returns {{ changes: ContentFieldChange[], bodyField: boolean }} Changes to apply, and whether
 * one of them involves the body.
 */
const excludeBodyChanges = (content, changes, bodyKey) => {
  let bodyField = false;

  const otherChanges = changes.filter(({ type, key, newKey, path }) => {
    if (path.length || type === 'fill' || (key !== bodyKey && newKey !== bodyKey)) {
      return true;
    }

    bodyField ||=
      isPlainObject(content) &&
      Object.hasOwn(content, key) &&
      (key !== bodyKey || !isValueEmpty(content[key]));

    return false;
  });

  return { changes: otherChanges, bodyField };
};

/**
 * Apply the changes to the content of a file, or of an item in a file storing all the entries of a
 * collection.
 * @param {object} args Arguments.
 * @param {any} args.content Parsed content.
 * @param {string[]} [args.basePath] Segments of the content in the file.
 * @param {DocumentOptions} args.options Options.
 * @returns {DocumentResult} Result.
 */
export const applyToDocument = ({ content, basePath = [], options }) => {
  const { changes, i18n, locale: fileLocale, isToml, bodyKey } = options;

  const {
    i18nEnabled,
    allLocales,
    defaultLocale,
    structureMap: { i18nSingleFile, i18nSingleFileDefaultRoot } = {},
  } = i18n;

  /** @type {DocumentResult} */
  const result = {
    content,
    changed: false,
    conflict: false,
    bodyField: false,
    moves: [],
    filled: [],
  };

  /**
   * Apply the changes to one locale.
   * @param {object} args Arguments.
   * @param {any} args.value Content of the locale.
   * @param {InternalLocaleCode} args.locale Locale.
   * @param {string[]} args.path Segments of the content.
   * @param {string[]} [args.skipKeys] Properties left alone.
   * @param {ContentFieldChange[]} [args.localeChanges] Changes.
   * @returns {any} New content.
   */
  const apply = ({ value, locale, path, skipKeys, localeChanges = changes }) => {
    const applied = applyChanges({
      content: value,
      changes: localeChanges,
      basePath: path,
      skipKeys,
      /**
       * Get the value to add.
       * @param {ContentFieldChange} change Change.
       * @returns {{ value: any } | undefined} Value.
       */
      getFillValue: ({ field }) =>
        field ? getFillValue({ field, locale, defaultLocale, isToml }) : undefined,
    });

    result.conflict ||= applied.conflict;
    result.changed ||= applied.changed;
    result.moves.push(...applied.moves);
    result.filled.push(...applied.filled);

    return applied.content;
  };

  /**
   * Apply the changes to the content at the top of the file, leaving out the body text.
   * @param {string} locale Locale.
   * @param {string[]} [skipKeys] Properties left alone.
   * @returns {any} New content.
   */
  const applyToRoot = (locale, skipKeys) => {
    const excluded = bodyKey
      ? excludeBodyChanges(content, changes, bodyKey)
      : { changes, bodyField: false };

    result.bodyField ||= excluded.bodyField;

    return apply({
      value: content,
      locale,
      path: basePath,
      skipKeys,
      localeChanges: excluded.changes,
    });
  };

  if (!i18nEnabled) {
    result.content = applyToRoot('_default');
  } else if (i18nSingleFileDefaultRoot) {
    const otherLocales = allLocales.filter((locale) => locale !== defaultLocale);
    // The `lang` property is written by the CMS, not by a field
    const root = applyToRoot(defaultLocale, [...otherLocales, 'lang']);

    result.content = isPlainObject(root)
      ? Object.fromEntries(
          Object.entries(root).map(([key, value]) => [
            key,
            otherLocales.includes(key)
              ? apply({ value, locale: key, path: [...basePath, key] })
              : value,
          ]),
        )
      : root;
  } else if (i18nSingleFile) {
    result.content = isPlainObject(content)
      ? Object.fromEntries(
          Object.entries(content).map(([key, value]) => [
            key,
            allLocales.includes(key)
              ? apply({ value, locale: key, path: [...basePath, key] })
              : value,
          ]),
        )
      : content;
  } else {
    result.content = applyToRoot(/** @type {InternalLocaleCode} */ (fileLocale));
  }

  // Keep the content given if nothing has changed
  if (!result.changed) {
    result.content = content;
  }

  return result;
};
