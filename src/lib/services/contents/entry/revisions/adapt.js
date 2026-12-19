import {
  normalizeContent,
  normalizeContentMap,
} from '$lib/services/contents/draft/create/normalize';
import { getTopLevelKey, isKeyPathWithin } from '$lib/services/contents/entry/key-paths';
import { isFieldMirrored, isFieldTranslatable } from '$lib/services/contents/i18n/fields';
import { isValueEmpty } from '$lib/services/utils/object';

/**
 * @import {
 * Entry,
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * LocaleContentMap,
 * } from '$lib/types/private';
 * @import { Field, FieldKeyPath } from '$lib/types/public';
 */

/**
 * What restoring a revision does for each locale, where the configuration has changed since.
 * @typedef {object} RevisionAdaptation
 * @property {LocaleContentMap} contentMap Content to restore, for each locale the revision has.
 * @property {Record<InternalLocaleCode, string[]>} kept Names of the fields the revision doesn’t
 * have, as they were added since, whose current value is kept.
 * @property {Record<InternalLocaleCode, string[]>} unconverted Names of the fields whose value in
 * the revision can’t be converted to the current field type, whose current value is kept.
 * @property {Record<InternalLocaleCode, string[]>} dropped Names of the properties in the revision
 * that no field describes now, e.g. a field removed or renamed since, which aren’t restored. A
 * property of an object or list item comes with the names it’s under, e.g. `authors.twitter`.
 */

/**
 * Get the flattened content of each locale an entry has.
 * @param {Entry | undefined} entry Entry.
 * @returns {Record<InternalLocaleCode, Record<string, any>>} Content, or an empty object without an
 * entry.
 */
export const getEntryContentMap = (entry) =>
  Object.fromEntries(
    Object.entries(entry?.locales ?? {})
      .filter(([, { content }]) => !!content)
      .map(([locale, { content }]) => [locale, content]),
  );

/**
 * Group the key paths of a flattened content by their top-level property name.
 * @param {FlattenedEntryContent} content Content.
 * @returns {Map<string, FlattenedEntryContent>} Content of each top-level property.
 */
export const groupByTopKey = (content) => {
  /** @type {Map<string, FlattenedEntryContent>} */
  const groups = new Map();

  Object.entries(content).forEach(([keyPath, value]) => {
    const key = getTopLevelKey(keyPath);
    const group = groups.get(key) ?? {};

    group[keyPath] = value;
    groups.set(key, group);
  });

  return groups;
};

/**
 * Check if a flattened subtree holds any value.
 * @param {FlattenedEntryContent | undefined} group Subtree.
 * @returns {boolean} Result.
 */
const hasValue = (group) => !!group && Object.values(group).some((value) => !isValueEmpty(value));

/**
 * List the key paths of the fields holding the same value in every locale, including those in a
 * translatable object.
 * @param {Field[]} fields Field list.
 * @param {string} [prefix] Key path of the object the fields are in, followed by a dot.
 * @returns {FieldKeyPath[]} Key paths.
 */
const getMirroredKeyPaths = (fields, prefix = '') =>
  fields.flatMap((field) => {
    const keyPath = `${prefix}${field.name}`;

    if (isFieldMirrored(field.i18n)) {
      return [keyPath];
    }

    return field.widget === 'object' && 'fields' in field && isFieldTranslatable(field.i18n)
      ? getMirroredKeyPaths(/** @type {Field[]} */ (field.fields), `${keyPath}.`)
      : [];
  });

/**
 * Check if a field describes the value at a key path in an object or list. A value whose shape the
 * configuration doesn’t tell, e.g. a pair of a KeyValue field, or an item of a variable type that
 * is gone, counts as described, as there is no telling whether it’s still in use.
 * @param {object} args Arguments.
 * @param {any} args.field Top-level field the value is in.
 * @param {FieldKeyPath} args.keyPath Key path.
 * @param {FlattenedEntryContent} args.content Content, which tells the variable types.
 * @returns {boolean} Result.
 */
const isDescribed = ({ field, keyPath, content }) => {
  const segments = keyPath.split('.');
  let { widget, field: itemField, fields, types, typeKey = 'type' } = field;

  for (let i = 1; i < segments.length; i += 1) {
    const isItem = widget === 'list' && /^\d+$/.test(segments[i]);

    if (widget !== 'object' && !isItem) {
      return true;
    }

    if (isItem && itemField) {
      ({ widget, field: itemField, fields, types, typeKey = 'type' } = itemField);
    } else {
      if (types) {
        const typeKeyPath = [...segments.slice(0, isItem ? i + 1 : i), typeKey].join('.');
        const type = types.find((/** @type {any} */ { name }) => name === content[typeKeyPath]);

        if (!type || keyPath === typeKeyPath) {
          return true;
        }

        // A type can have no fields of its own
        fields = type.fields ?? [];
        types = undefined;
      }

      if (!fields) {
        return true;
      }

      if (isItem) {
        widget = 'object';
      } else {
        const subField = fields.find((/** @type {Field} */ { name }) => name === segments[i]);

        if (!subField) {
          return false;
        }

        ({ widget, field: itemField, fields, types, typeKey = 'type' } = subField);
      }
    }
  }

  return true;
};

/**
 * Get a key path without the list indexes, to tell which property of an item it’s for.
 * @param {FieldKeyPath} keyPath Key path, e.g. `authors.0.twitter`.
 * @returns {string} Property, e.g. `authors.twitter`.
 */
const getPropertyPath = (keyPath) =>
  keyPath
    .split('.')
    .filter((segment) => !/^\d+$/.test(segment))
    .join('.');

/**
 * Find the fields whose value can’t be converted to the current field type. Without the defaults
 * filled in, the normalization reports such a value or removes it, e.g. along with the list items
 * that aren’t objects now.
 * @param {object} args Arguments.
 * @param {Map<string, FlattenedEntryContent>} args.groups Content of each top-level property of
 * the revision.
 * @param {Field[]} args.fields Field list of the entry.
 * @param {InternalLocaleCode} args.locale Locale of the content.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @returns {string[]} Field names.
 */
const getUnconvertedFields = ({ groups, fields, locale, defaultLocale }) => {
  /** @type {FlattenedEntryContent} */
  const content = Object.assign({}, ...structuredClone([...groups.values()]));
  /** @type {Set<FieldKeyPath>} */
  const unconvertible = new Set();

  normalizeContent({
    fields,
    content,
    locale,
    defaultLocale,
    fillDefaults: false,
    /**
     * Take note of the value.
     * @param {FieldKeyPath} keyPath Key path of the value.
     */
    onUnconvertible: (keyPath) => {
      unconvertible.add(keyPath);
    },
  });

  const convertedGroups = groupByTopKey(content);

  return fields
    .filter(
      ({ name }) =>
        hasValue(groups.get(name)) &&
        (unconvertible.has(name) || !hasValue(convertedGroups.get(name))),
    )
    .map(({ name }) => name);
};

/**
 * Work out the content to restore from a revision, by the current field configuration rather than
 * the one the revision was saved with. A field the revision doesn’t have keeps its current value,
 * as the revision has nothing to say about it, and so does one whose value can’t be converted to
 * the field’s type now. A property no field describes now isn’t restored, because saving would
 * write it back to the file; the current entry’s own such properties, e.g. the canonical slug or
 * the URL aliases, are kept. A field holding the same value in every locale takes the one restored
 * in the default locale where the revision doesn’t have it, including in a locale added since,
 * whose content is otherwise kept.
 * @param {object} args Arguments.
 * @param {Record<InternalLocaleCode, FlattenedEntryContent>} args.revisionContent Content of the
 * revision, for each locale it has.
 * @param {Record<InternalLocaleCode, FlattenedEntryContent>} args.currentContent Current content,
 * normalized, for each locale the entry has.
 * @param {Field[]} args.fields Field list of the entry.
 * @param {InternalLocaleCode[]} args.locales Locales configured for the entry.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @returns {RevisionAdaptation} Content to restore, with what was done to fit it.
 */
export const adaptRevision = ({
  revisionContent,
  currentContent,
  fields,
  locales,
  defaultLocale,
}) => {
  const fieldNames = fields.map(({ name }) => name);
  const mirroredKeyPaths = getMirroredKeyPaths(fields);
  const sharesKeys = fields.some(({ i18n }) => i18n === 'duplicate_keys');
  /** @type {RevisionAdaptation} */
  const result = { contentMap: {}, kept: {}, unconverted: {}, dropped: {} };
  // There is nothing to take a shared value from without the default locale
  const hasDefaultLocale = !!(revisionContent[defaultLocale] ?? currentContent[defaultLocale]);
  const updatesOtherLocales = hasDefaultLocale && (!!mirroredKeyPaths.length || sharesKeys);

  locales.forEach((locale) => {
    const takesSharedValues = hasDefaultLocale && locale !== defaultLocale;
    const currentGroups = groupByTopKey(currentContent[locale] ?? {});

    if (!revisionContent[locale]) {
      if (currentContent[locale] && updatesOtherLocales) {
        result.contentMap[locale] = Object.fromEntries(
          Object.entries(structuredClone(currentContent[locale])).filter(
            ([keyPath]) =>
              !takesSharedValues ||
              !mirroredKeyPaths.some((path) => isKeyPathWithin(keyPath, path)),
          ),
        );
        result.kept[locale] = [];
        result.unconverted[locale] = [];
        result.dropped[locale] = [];
      }

      return;
    }

    const revisionGroups = groupByTopKey(revisionContent[locale]);

    const unconverted = getUnconvertedFields({
      groups: revisionGroups,
      fields,
      locale,
      defaultLocale,
    });

    /** @type {FlattenedEntryContent} */
    const content = {};
    /** @type {string[]} */
    const kept = [];

    fields.forEach(({ name, i18n }) => {
      const revisionGroup = unconverted.includes(name) ? undefined : revisionGroups.get(name);
      const currentGroup = currentGroups.get(name);

      if (revisionGroup) {
        Object.assign(content, structuredClone(revisionGroup));
      } else if (currentGroup && !(takesSharedValues && isFieldMirrored(i18n))) {
        Object.assign(content, structuredClone(currentGroup));

        if (!revisionGroups.has(name) && hasValue(currentGroup)) {
          kept.push(name);
        }
      }
    });

    currentGroups.forEach((group, name) => {
      if (!fieldNames.includes(name)) {
        Object.assign(content, structuredClone(group));
      }
    });

    result.contentMap[locale] = content;
    result.kept[locale] = kept;
    result.unconverted[locale] = unconverted;
    result.dropped[locale] = [...revisionGroups.keys()].filter(
      (name) =>
        !fieldNames.includes(name) &&
        hasValue(revisionGroups.get(name)) &&
        JSON.stringify(revisionGroups.get(name)) !== JSON.stringify(currentGroups.get(name)),
    );
  });

  normalizeContentMap({ fields, contentMap: result.contentMap, defaultLocale });

  // Leave out the properties of an object or list item no subfield describes now either. This comes
  // last, as the normalization fills in the other subfields of an item that has nothing else
  Object.entries(result.contentMap).forEach(([locale, content]) => {
    // A property that is still in use in the file, though not in the configuration, is restored
    // along with the object or item it belongs to
    const currentProperties = new Set(
      Object.keys(currentContent[locale] ?? {}).map(getPropertyPath),
    );

    /** @type {Set<string>} */
    const dropped = new Set();

    Object.keys(content)
      .filter((keyPath) => {
        const field = fields.find(({ name }) => name === getTopLevelKey(keyPath));

        return (
          field &&
          !isDescribed({ field, keyPath, content }) &&
          !currentProperties.has(getPropertyPath(keyPath))
        );
      })
      .forEach((keyPath) => {
        if (!isValueEmpty(content[keyPath])) {
          dropped.add(getPropertyPath(keyPath));
        }

        delete content[keyPath];
      });

    result.dropped[locale].push(...dropped);
  });

  return result;
};
