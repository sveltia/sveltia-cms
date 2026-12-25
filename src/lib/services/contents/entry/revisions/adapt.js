import {
  normalizeContent,
  normalizeContentMap,
} from '$lib/services/contents/draft/create/normalize';
import { getTopLevelKey, isKeyPathWithin } from '$lib/services/contents/entry/key-paths';
import { dropUnknownProperties } from '$lib/services/contents/entry/revisions/unknown-properties';
import { deleteSubtree } from '$lib/services/contents/entry/subtree';
import { isExpandedDateTimeField } from '$lib/services/contents/fields/date-time/properties';
import { isExpandedImageField } from '$lib/services/contents/fields/image/properties';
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
 * Find the fields whose value can’t be converted to the current field type. Without the defaults
 * filled in, the normalization reports such a value or removes it, e.g. along with the list items
 * that aren’t objects now.
 * @param {object} args Arguments.
 * @param {Map<string, FlattenedEntryContent>} args.groups Content of each top-level property of
 * the revision.
 * @param {Field[]} args.fields Field list of the entry.
 * @param {InternalLocaleCode} args.locale Locale of the content.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @returns {{ unconverted: string[], unconvertible: Set<FieldKeyPath> }} Names of the top-level
 * fields, and key paths of every value reported, which can be in an object.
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

  const unconverted = fields
    .filter(
      ({ name }) =>
        hasValue(groups.get(name)) &&
        (unconvertible.has(name) || !hasValue(convertedGroups.get(name))),
    )
    .map(({ name }) => name);

  return { unconverted, unconvertible };
};

/**
 * Check whether a property missing from an object in a revision may have been added to the
 * configuration since. The properties of an SEO field, or of an Image field with the `fields`
 * option, are left out of the file when they’re empty, so a missing one is taken as empty.
 * @param {any} field Field.
 * @returns {boolean} Result.
 */
const hasOwnSubfields = (field) =>
  field.widget === 'object' &&
  Array.isArray(field.fields) &&
  !field._omitEmpty &&
  !isExpandedImageField(field) &&
  // A date saved before the field had a time zone is restored without one
  !isExpandedDateTimeField(field);

/**
 * Keep the current value of the subfields of an object that the revision doesn’t have, or whose
 * value in the revision can’t be converted, as is done for the top-level fields. The items of a
 * list are left alone, as there is no telling which of them is which.
 * @param {object} args Arguments.
 * @param {any} args.field Object field.
 * @param {FieldKeyPath} args.keyPath Key path of the object.
 * @param {FlattenedEntryContent} args.content Content to restore, modified in place.
 * @param {FlattenedEntryContent} args.currentContent Current content.
 * @param {Set<FieldKeyPath>} args.unconvertible Key paths of the values that can’t be converted.
 * @param {(keyPath: FieldKeyPath) => boolean} args.isShared Function to check whether the value at
 * a key path is taken from the default locale.
 * @param {string[]} args.kept Names of the fields the revision doesn’t have, modified in place.
 * @param {string[]} args.unconverted Names of the fields that can’t be converted, modified in
 * place.
 */
const keepSubfields = ({ field, keyPath: parentKeyPath, ...args }) => {
  const { content, currentContent, unconvertible, isShared, kept, unconverted } = args;

  // An object that hasn’t been added, or has nothing set, is restored as such
  if (!hasOwnSubfields(field) || Object.hasOwn(content, parentKeyPath)) {
    return;
  }

  field.fields.forEach((/** @type {Field} */ subField) => {
    const keyPath = `${parentKeyPath}.${subField.name}`;

    if (unconvertible.has(keyPath)) {
      // An object or list has a value for each key path below it
      deleteSubtree(content, keyPath);
      unconverted.push(keyPath);
    } else if (Object.keys(content).some((path) => isKeyPathWithin(path, keyPath))) {
      keepSubfields({ field: subField, keyPath, ...args });

      return;
    }

    const current = Object.fromEntries(
      Object.entries(currentContent).filter(([path]) => isKeyPathWithin(path, keyPath)),
    );

    if (hasValue(current) && !isShared(keyPath)) {
      Object.assign(content, structuredClone(current));

      if (!unconvertible.has(keyPath)) {
        kept.push(keyPath);
      }
    }
  });
};

/**
 * Keep the current content of a locale the revision doesn’t have, leaving out the values it takes
 * from the default locale.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.currentContent Current content of the locale.
 * @param {(keyPath: FieldKeyPath) => boolean} args.isShared Function to check whether the value at
 * a key path is taken from the default locale.
 * @returns {FlattenedEntryContent} Content, as a copy.
 */
const omitSharedValues = ({ currentContent, isShared }) =>
  Object.fromEntries(
    Object.entries(structuredClone(currentContent)).filter(([keyPath]) => !isShared(keyPath)),
  );

/**
 * List the properties in a revision that no top-level field describes and that differ from the
 * current ones.
 * @param {object} args Arguments.
 * @param {Map<string, FlattenedEntryContent>} args.revisionGroups Content of each top-level
 * property of the revision.
 * @param {Map<string, FlattenedEntryContent>} args.currentGroups Content of each top-level
 * property of the current entry.
 * @param {string[]} args.fieldNames Names of the top-level fields.
 * @returns {string[]} Property names.
 */
const getDroppedTopKeys = ({ revisionGroups, currentGroups, fieldNames }) =>
  [...revisionGroups.keys()].filter(
    (name) =>
      !fieldNames.includes(name) &&
      hasValue(revisionGroups.get(name)) &&
      JSON.stringify(revisionGroups.get(name)) !== JSON.stringify(currentGroups.get(name)),
  );

/**
 * Fit the revision content of a locale to the current fields: take each field from the revision,
 * or keep its current value where the revision doesn’t have it or it can’t be converted. The
 * current entry’s properties no field describes are kept as well.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.revisionContent Revision content of the locale.
 * @param {FlattenedEntryContent} args.currentContent Current content of the locale.
 * @param {Field[]} args.fields Field list of the entry.
 * @param {InternalLocaleCode} args.locale Locale of the content.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @param {boolean} args.takesSharedValues Whether the locale takes the values shared across
 * locales from the default locale.
 * @param {(keyPath: FieldKeyPath) => boolean} args.isShared Function to check whether the value at
 * a key path is taken from the default locale.
 * @returns {{ content: FlattenedEntryContent, kept: string[], unconverted: string[],
 * dropped: string[] }} Content to restore, with what was done to fit it. See
 * {@link RevisionAdaptation}.
 */
const adaptLocaleContent = ({
  revisionContent,
  currentContent,
  fields,
  locale,
  defaultLocale,
  takesSharedValues,
  isShared,
}) => {
  const fieldNames = fields.map(({ name }) => name);
  const currentGroups = groupByTopKey(currentContent);
  const revisionGroups = groupByTopKey(revisionContent);

  const { unconverted, unconvertible } = getUnconvertedFields({
    groups: revisionGroups,
    fields,
    locale,
    defaultLocale,
  });

  /** @type {FlattenedEntryContent} */
  const content = {};
  /** @type {string[]} */
  const kept = [];

  fields.forEach((field) => {
    const { name, i18n } = field;
    const revisionGroup = unconverted.includes(name) ? undefined : revisionGroups.get(name);
    const currentGroup = currentGroups.get(name);

    if (revisionGroup) {
      const group = structuredClone(revisionGroup);

      keepSubfields({
        field,
        keyPath: name,
        content: group,
        currentContent: currentGroup ?? {},
        unconvertible,
        isShared,
        kept,
        unconverted,
      });
      Object.assign(content, group);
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

  const dropped = getDroppedTopKeys({ revisionGroups, currentGroups, fieldNames });

  return { content, kept, unconverted, dropped };
};

/**
 * Work out the content to restore from a revision, by the current field configuration rather than
 * the one the revision was saved with. A field the revision doesn’t have keeps its current value,
 * as the revision has nothing to say about it, and so does one whose value can’t be converted to
 * the field’s type now. The same goes for the subfields of an object. A property no field describes
 * now isn’t restored, because saving would write it back to the file; the current entry’s own such
 * properties, e.g. the canonical slug or the URL aliases, are kept. A field holding the same value
 * in every locale takes the one restored in the default locale where the revision doesn’t have it,
 * including in a locale added since, whose content is otherwise kept.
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
  const mirroredKeyPaths = getMirroredKeyPaths(fields);
  const sharesKeys = fields.some(({ i18n }) => i18n === 'duplicate_keys');
  /** @type {RevisionAdaptation} */
  const result = { contentMap: {}, kept: {}, unconverted: {}, dropped: {} };
  // There is nothing to take a shared value from without the default locale
  const hasDefaultLocale = !!(revisionContent[defaultLocale] ?? currentContent[defaultLocale]);
  const updatesOtherLocales = hasDefaultLocale && (!!mirroredKeyPaths.length || sharesKeys);

  locales.forEach((locale) => {
    const takesSharedValues = hasDefaultLocale && locale !== defaultLocale;

    /**
     * Check whether the value at a key path is taken from the default locale.
     * @param {FieldKeyPath} keyPath Key path.
     * @returns {boolean} Result.
     */
    const isShared = (keyPath) =>
      takesSharedValues && mirroredKeyPaths.some((path) => isKeyPathWithin(keyPath, path));

    if (!revisionContent[locale]) {
      if (currentContent[locale] && updatesOtherLocales) {
        result.contentMap[locale] = omitSharedValues({
          currentContent: currentContent[locale],
          isShared,
        });
        result.kept[locale] = [];
        result.unconverted[locale] = [];
        result.dropped[locale] = [];
      }

      return;
    }

    const { content, kept, unconverted, dropped } = adaptLocaleContent({
      revisionContent: revisionContent[locale],
      currentContent: currentContent[locale] ?? {},
      fields,
      locale,
      defaultLocale,
      takesSharedValues,
      isShared,
    });

    result.contentMap[locale] = content;
    result.kept[locale] = kept;
    result.unconverted[locale] = unconverted;
    result.dropped[locale] = dropped;
  });

  normalizeContentMap({ fields, contentMap: result.contentMap, defaultLocale });

  // Leave out the properties of an object or list item no subfield describes now either. This comes
  // last, as the normalization fills in the other subfields of an item that has nothing else
  Object.entries(result.contentMap).forEach(([locale, content]) => {
    result.dropped[locale].push(
      ...dropUnknownProperties({
        content,
        currentContent: currentContent[locale] ?? {},
        fields,
      }),
    );
  });

  return result;
};
