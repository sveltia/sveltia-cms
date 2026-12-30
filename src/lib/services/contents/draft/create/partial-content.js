/**
 * Partial content applied to a new entry on top of the default values in the configuration: that of
 * an entry template, or the values given by the default value providers.
 */

import { normalizeContent } from '$lib/services/contents/draft/create/normalize';
import { getField } from '$lib/services/contents/entry/fields';
import {
  getAncestorKeyPaths,
  getListItemKeyPaths,
  getTopLevelKey,
  hasKeyPath,
  hasObject,
  isArrayItemKeyPath,
  isInRemovedObject,
  isKeyPathWithin,
  ITEM_INDEX_SUFFIX_REGEX,
} from '$lib/services/contents/entry/key-paths';
import { deleteNullAncestors, deleteSubtree } from '$lib/services/contents/entry/subtree';
import { isPairedList } from '$lib/services/contents/fields/list/pairing';
import { getLocalizedFieldValue } from '$lib/services/contents/fields/locale';
import {
  findDuplicateIfEmptyField,
  getPairedKeyPath,
} from '$lib/services/contents/i18n/duplicate-if-empty';
import { isFieldMirrored } from '$lib/services/contents/i18n/fields';
import { getInheritedI18nOption, isFieldInLocale } from '$lib/services/contents/i18n/shared-values';

/**
 * @import {
 * FlattenedEntryContent,
 * GetFieldArgs,
 * InternalLocaleCode,
 * LocaleContentMap,
 * } from '$lib/types/private';
 * @import { Field, FieldKeyPath, ObjectFieldWithTypes } from '$lib/types/public';
 */

/**
 * @typedef {Omit<GetFieldArgs, 'keyPath' | 'valueMap'>} PartialContentFieldArgs
 */

/**
 * Get the key paths of the dynamic default values given in the URL that take effect: a blank value
 * and one for a list item are ignored.
 * @param {Record<string, string>} dynamicValues Dynamic default values.
 * @returns {FieldKeyPath[]} Key paths.
 */
export const getDynamicKeyPaths = (dynamicValues) =>
  Object.entries(dynamicValues)
    .filter(([keyPath, value]) => value.trim() && !isArrayItemKeyPath(keyPath))
    .map(([keyPath]) => keyPath);

/**
 * Get the locales of the given content, the default locale first, as the others take some of its
 * values.
 * @param {LocaleContentMap} contentMap Flattened content of each locale.
 * @param {InternalLocaleCode} defaultLocale Default locale.
 * @returns {InternalLocaleCode[]} Locales.
 */
export const getOrderedLocales = (contentMap, defaultLocale) =>
  Object.keys(contentMap).sort((a, b) => Number(b === defaultLocale) - Number(a === defaultLocale));

/**
 * Check whether the field at the given key path holds the same value in every locale.
 * @param {PartialContentFieldArgs} getFieldArgs Arguments for {@link getField}.
 * @param {FlattenedEntryContent} valueMap Values, which tell the variable types apart.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {boolean} Result.
 */
export const isMirroredKeyPath = (getFieldArgs, valueMap, keyPath) => {
  const args = { ...getFieldArgs, keyPath, valueMap };

  // A value without a field of its own, e.g. `tags.0`, takes the option of its nearest ancestor
  return isFieldMirrored(
    getInheritedI18nOption({
      fieldConfig: getField(args) ?? /** @type {Field} */ ({}),
      getFieldArgs: args,
    }),
  );
};

/**
 * Check whether the items of the list at the given key path are the same in every locale: a
 * mirrored list, or a translatable list whose items are paired by their position.
 * @param {PartialContentFieldArgs} getFieldArgs Arguments for {@link getField}.
 * @param {FlattenedEntryContent} valueMap Values, which tell the variable types apart.
 * @param {FieldKeyPath} keyPath Key path of the list.
 * @returns {boolean} Result.
 */
const isAlignedList = (getFieldArgs, valueMap, keyPath) =>
  isMirroredKeyPath(getFieldArgs, valueMap, keyPath) ||
  isPairedList(getField({ ...getFieldArgs, keyPath, valueMap }) ?? /** @type {Field} */ ({}));

/**
 * Get the key paths whose values are replaced by the given partial content: the outermost field
 * that isn’t an Object field, so the subfields of an object that the content leaves out are kept,
 * while a list is replaced as a whole. An object of another variable type is replaced as a whole as
 * well.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.values Flattened partial content.
 * @param {PartialContentFieldArgs} args.getFieldArgs Arguments for {@link getField}.
 * @param {FlattenedEntryContent} [args.content] Content the values are applied to, which tells the
 * variable types apart.
 * @returns {FieldKeyPath[]} Key paths.
 */
export const getReplacedKeyPaths = ({ values, getFieldArgs, content = {} }) => {
  const valueMap = { ...content, ...values };

  return [
    ...new Set(
      Object.keys(values).map(
        (keyPath) =>
          getAncestorKeyPaths(keyPath).find((ancestor) => {
            const field = getField({ ...getFieldArgs, keyPath: ancestor, valueMap });

            return (
              field?.widget !== 'object' ||
              ('types' in field && `${ancestor}.${field.typeKey ?? 'type'}` in values)
            );
          }) ?? keyPath,
      ),
    ),
  ];
};

/**
 * Keep the key paths whose value in the default locale replaces that of every other locale:
 * mirrored fields and paired lists.
 * @param {object} args Arguments.
 * @param {FieldKeyPath[]} args.keyPaths Key paths given by the default locale.
 * @param {FlattenedEntryContent} args.values Values of the default locale.
 * @param {PartialContentFieldArgs} args.getFieldArgs Arguments for {@link getField}.
 * @returns {FieldKeyPath[]} Key paths.
 */
export const getSharedKeyPaths = ({ keyPaths, values, getFieldArgs }) =>
  keyPaths.filter((keyPath) => isAlignedList(getFieldArgs, values, keyPath));

/**
 * Get the key path holding the variable type of the given object or list item.
 * @param {object} args Arguments.
 * @param {PartialContentFieldArgs} args.getFieldArgs Arguments for {@link getField}.
 * @param {FlattenedEntryContent} args.valueMap Values, which tell the variable types apart.
 * @param {FieldKeyPath} args.keyPath Key path of the object or list item.
 * @returns {FieldKeyPath | undefined} Key path, or `undefined` if it has no variable types.
 */
export const getTypeKeyPath = ({ getFieldArgs, valueMap, keyPath }) => {
  const { types, typeKey = 'type' } = /** @type {ObjectFieldWithTypes} */ (
    // The key path of an item leads to the type the item is of, if any, so look up the list instead
    getField({
      ...getFieldArgs,
      keyPath: keyPath.replace(ITEM_INDEX_SUFFIX_REGEX, ''),
      valueMap,
    }) ??
      // A part of a value has no field of its own, e.g. an object held by a custom field
      {}
  );

  return types ? `${keyPath}.${typeKey}` : undefined;
};

/**
 * Give the objects and list items that lack their variable type the one they have in other content.
 * Their subfields mean nothing without it.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.content Content, modified in place.
 * @param {FlattenedEntryContent} args.sourceContent Content to take the types from.
 * @param {Iterable<FieldKeyPath>} args.keyPaths Key paths of the objects and list items. Any other
 * key path is ignored.
 * @param {PartialContentFieldArgs} args.getFieldArgs Arguments for {@link getField}.
 */
export const copyMissingTypes = ({ content, sourceContent, keyPaths, getFieldArgs }) => {
  [...keyPaths].forEach((keyPath) => {
    const typeKeyPath = getTypeKeyPath({ getFieldArgs, valueMap: sourceContent, keyPath });

    if (typeKeyPath && typeKeyPath in sourceContent && !(typeKeyPath in content)) {
      content[typeKeyPath] = sourceContent[typeKeyPath];
    }
  });
};

/**
 * Check whether a field holding the same value in every locale is in an object or list item that is
 * of another variable type in the default locale, where the key path leads to another field.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.content Content of the locale.
 * @param {FlattenedEntryContent} args.defaultContent Content of the default locale.
 * @param {FlattenedEntryContent} args.valueMap Values, which tell the variable types apart.
 * @param {FieldKeyPath} args.keyPath Key path of the field or one of its values.
 * @param {PartialContentFieldArgs} args.getFieldArgs Arguments for {@link getField}.
 * @returns {boolean} Result.
 */
const isInOtherVariableType = ({ content, defaultContent, valueMap, keyPath, getFieldArgs }) =>
  getAncestorKeyPaths(keyPath)
    // An object mirrored as a whole takes the type as well
    .filter((ancestor) => !isMirroredKeyPath(getFieldArgs, valueMap, ancestor))
    .some((ancestor) => {
      const typeKeyPath = getTypeKeyPath({ getFieldArgs, valueMap, keyPath: ancestor });

      return (
        !!typeKeyPath &&
        typeKeyPath in content &&
        typeKeyPath in defaultContent &&
        content[typeKeyPath] !== defaultContent[typeKeyPath]
      );
    });

/**
 * Check whether a field holding the same value in every locale is in an object that the default
 * locale doesn’t have, although the object itself can differ from locale to locale. The items of a
 * list don’t count, as the default locale can have fewer of them.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.defaultContent Content of the default locale.
 * @param {FlattenedEntryContent} args.valueMap Values, which tell the variable types apart.
 * @param {FieldKeyPath} args.keyPath Key path of the field or one of its values.
 * @param {PartialContentFieldArgs} args.getFieldArgs Arguments for {@link getField}.
 * @returns {boolean} Result.
 */
export const isInMissingObject = ({ defaultContent, valueMap, keyPath, getFieldArgs }) => {
  // The outermost one
  const missing = getAncestorKeyPaths(keyPath).find(
    (ancestor) => defaultContent[ancestor] === null || !hasKeyPath(defaultContent, ancestor),
  );

  return (
    !!missing &&
    !ITEM_INDEX_SUFFIX_REGEX.test(missing) &&
    getField({ ...getFieldArgs, keyPath: missing, valueMap })?.widget === 'object' &&
    !isMirroredKeyPath(getFieldArgs, valueMap, missing)
  );
};

/**
 * Check whether a key path is that of the variable type of an item in a list whose items are the
 * same in every locale. An item needs its type in each locale, even if the list is translatable.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.valueMap Values, which tell the variable types apart.
 * @param {FieldKeyPath} args.keyPath Key path.
 * @param {PartialContentFieldArgs} args.getFieldArgs Arguments for {@link getField}.
 * @returns {boolean} Result.
 */
const isSharedItemType = ({ valueMap, keyPath, getFieldArgs }) =>
  getListItemKeyPaths(keyPath).some(
    ({ listKeyPath, itemKeyPath }) =>
      getTypeKeyPath({ getFieldArgs, valueMap, keyPath: itemKeyPath }) === keyPath &&
      isAlignedList(getFieldArgs, valueMap, listKeyPath),
  );

/**
 * Check whether a key path is that of a `duplicate_if_empty` field in an item of a list whose items
 * are the same in every locale. The locale can lack the item, which takes the value along with it.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.valueMap Values, which tell the variable types apart.
 * @param {FieldKeyPath} args.keyPath Key path.
 * @param {PartialContentFieldArgs} args.getFieldArgs Arguments for {@link getField}.
 * @returns {boolean} Result.
 */
const isSharedItemFallback = ({ valueMap, keyPath, getFieldArgs }) =>
  getListItemKeyPaths(keyPath).some(({ listKeyPath }) =>
    isAlignedList(getFieldArgs, valueMap, listKeyPath),
  ) &&
  !!findDuplicateIfEmptyField(keyPath, (path) =>
    getField({ ...getFieldArgs, keyPath: path, valueMap }),
  );

/**
 * Give a locale other than the default an empty object for each list item it lacks, in the lists
 * whose items are the same in every locale. A copied subfield adds the item, but there is none if
 * the default locale leaves it unset or has removed the object it’s in.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.content Content of the locale, modified in place.
 * @param {FlattenedEntryContent} args.defaultContent Content of the default locale.
 * @param {FieldKeyPath[]} args.names Names or key paths of the fields to check.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @param {PartialContentFieldArgs} args.getFieldArgs Arguments for {@link getField}.
 */
const addMissingItems = ({
  content,
  defaultContent,
  names,
  locale,
  defaultLocale,
  getFieldArgs,
}) => {
  const items = new Map(
    Object.keys(defaultContent)
      .flatMap(getListItemKeyPaths)
      .map(({ listKeyPath, itemKeyPath }) => [itemKeyPath, listKeyPath]),
  );

  items.forEach((listKeyPath, itemKeyPath) => {
    if (
      names.some((name) => isKeyPathWithin(itemKeyPath, name)) &&
      // A primitive item is a value of its own
      hasObject(defaultContent, itemKeyPath) &&
      // A Hidden field without a default value is `undefined`, which isn’t saved
      !Object.entries(content).some(
        ([keyPath, value]) => value !== undefined && isKeyPathWithin(keyPath, itemKeyPath),
      ) &&
      isAlignedList(getFieldArgs, defaultContent, listKeyPath) &&
      isFieldInLocale({
        getFieldArgs: { ...getFieldArgs, valueMap: defaultContent },
        locale,
        defaultLocale,
        keyPath: listKeyPath,
      }) &&
      !isInOtherVariableType({
        content,
        defaultContent,
        valueMap: defaultContent,
        keyPath: itemKeyPath,
        getFieldArgs,
      }) &&
      // A `null` value means the optional object is collapsed
      !isInRemovedObject(content, itemKeyPath)
    ) {
      content[itemKeyPath] = {};
    }
  });
};

/**
 * Give a locale other than the default the values of the default locale for the fields that hold
 * the same value in every locale, along with the variable types of the objects and list items they
 * are in, and the `duplicate_if_empty` values it lacks in the list items. A field in an object or
 * list item of another variable type is left alone.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.content Content of the locale, modified in place.
 * @param {FlattenedEntryContent} args.defaultContent Content of the default locale.
 * @param {FieldKeyPath[]} args.names Names or key paths of the fields to copy.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @param {PartialContentFieldArgs} args.getFieldArgs Arguments for {@link getField}.
 */
export const copyMirroredValues = ({
  content,
  defaultContent,
  names,
  locale,
  defaultLocale,
  getFieldArgs,
}) => {
  // The types of the items in a mirrored list haven’t been copied yet, so take the default locale’s
  // to find the fields of these items
  const valueMap = { ...defaultContent, ...content };

  // Clear the default values first, so a list doesn’t keep items the default locale doesn’t have
  Object.keys(content)
    .filter(
      (keyPath) =>
        names.some((name) => isKeyPathWithin(keyPath, name)) &&
        isMirroredKeyPath(getFieldArgs, valueMap, keyPath) &&
        !isInOtherVariableType({ content, defaultContent, valueMap, keyPath, getFieldArgs }),
    )
    .forEach((keyPath) => {
      delete content[keyPath];
    });

  // What the locale holds before anything is copied, as a date and its time zone are copied only if
  // it has neither
  const presentContent = { ...content };

  /**
   * Check whether the locale holds the value at the key path, or the other one of a date and its
   * time zone.
   * @param {FieldKeyPath} keyPath Key path.
   * @returns {boolean} Result.
   */
  const isPresent = (keyPath) => {
    const fieldConfig = getField({ ...getFieldArgs, keyPath, valueMap: defaultContent });
    const pairedKeyPath = fieldConfig && getPairedKeyPath(fieldConfig, keyPath);

    return keyPath in presentContent || (!!pairedKeyPath && pairedKeyPath in presentContent);
  };

  Object.entries(defaultContent).forEach(([keyPath, value]) => {
    if (
      !names.some((name) => isKeyPathWithin(keyPath, name)) ||
      !(
        isMirroredKeyPath(getFieldArgs, defaultContent, keyPath) ||
        isSharedItemType({ valueMap: defaultContent, keyPath, getFieldArgs }) ||
        (!isPresent(keyPath) &&
          isSharedItemFallback({ valueMap: defaultContent, keyPath, getFieldArgs }))
      ) ||
      isInOtherVariableType({
        content,
        defaultContent,
        valueMap: defaultContent,
        keyPath,
        getFieldArgs,
      }) ||
      !isFieldInLocale({
        getFieldArgs: { ...getFieldArgs, valueMap: defaultContent },
        locale,
        defaultLocale,
        keyPath,
      }) ||
      // A `null` value means the optional object is collapsed
      isInRemovedObject(content, keyPath)
    ) {
      return;
    }

    // The locale may have no such object yet
    copyMissingTypes({
      content,
      sourceContent: defaultContent,
      keyPaths: getAncestorKeyPaths(keyPath),
      getFieldArgs,
    });

    content[keyPath] = getLocalizedFieldValue({
      fieldConfig:
        getField({ ...getFieldArgs, keyPath, valueMap: defaultContent }) ??
        /** @type {Field} */ ({}),
      value: structuredClone(value),
      sourceLocale: defaultLocale,
      targetLocale: locale,
    });
  });

  addMissingItems({ content, defaultContent, names, locale, defaultLocale, getFieldArgs });
};

/**
 * Partial content of a locale to be applied to a new entry.
 * @typedef {object} PartialContent
 * @property {string[]} names Names of the fields given.
 * @property {FlattenedEntryContent} values Flattened values.
 * @property {FieldKeyPath[]} replacedKeyPaths Key paths whose values are replaced.
 */

/**
 * Apply partial content to each locale of a new entry, taking the i18n configuration into account:
 * a mirrored field takes the default locale’s value, a field with i18n disabled isn’t added to
 * other locales, and the items of a paired list follow the default locale’s. The dynamic default
 * values given in the URL are kept.
 * @param {object} args Arguments.
 * @param {LocaleContentMap} args.contentMap Flattened default values of each locale, modified in
 * place.
 * @param {Record<InternalLocaleCode, PartialContent>} args.partials Partial content of each locale.
 * @param {FieldKeyPath[]} args.sharedKeyPaths Key paths the default locale replaces in every other
 * locale.
 * @param {Field[]} args.affectedFields Top-level fields given by any locale.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @param {Record<string, string>} [args.dynamicValues] Dynamic default values.
 * @param {PartialContentFieldArgs} args.getFieldArgs Arguments for {@link getField}.
 */
export const applyPartialContent = ({
  contentMap,
  partials,
  sharedKeyPaths,
  affectedFields,
  defaultLocale,
  dynamicValues = {},
  getFieldArgs,
}) => {
  const affectedNames = affectedFields.map(({ name }) => name);
  const defaultNames = partials[defaultLocale]?.names ?? [];
  const dynamicKeyPaths = getDynamicKeyPaths(dynamicValues);

  getOrderedLocales(contentMap, defaultLocale).forEach((locale) => {
    const content = contentMap[locale];
    const isDefault = locale === defaultLocale;
    const defaultContent = contentMap[defaultLocale];
    const { values, replacedKeyPaths } = partials[locale];

    const dynamicEntries = dynamicKeyPaths.map(
      (dynamicKeyPath) =>
        /** @type {[string, [string, any][]]} */ ([
          dynamicKeyPath,
          Object.entries(content).filter(([keyPath]) => isKeyPathWithin(keyPath, dynamicKeyPath)),
        ]),
    );

    (isDefault ? replacedKeyPaths : [...replacedKeyPaths, ...sharedKeyPaths]).forEach(
      (replacedKeyPath) => {
        deleteSubtree(content, replacedKeyPath);
        // An optional object left out is needed to hold the value
        deleteNullAncestors(content, replacedKeyPath);
      },
    );

    // Tells the variable types apart
    const valueMap = { ...content, ...values };

    Object.entries(values).forEach(([keyPath, value]) => {
      if (
        !isFieldInLocale({
          getFieldArgs: { ...getFieldArgs, valueMap },
          locale,
          defaultLocale,
          keyPath,
        }) ||
        (!isDefault &&
          ((isMirroredKeyPath(getFieldArgs, valueMap, keyPath) &&
            !isInOtherVariableType({
              content: valueMap,
              defaultContent,
              valueMap,
              keyPath,
              getFieldArgs,
            })) ||
            // A list with the same items in every locale has none the default locale doesn’t have
            (!!defaultContent &&
              defaultNames.includes(getTopLevelKey(keyPath)) &&
              getListItemKeyPaths(keyPath).some(
                ({ listKeyPath, itemKeyPath }) =>
                  isAlignedList(getFieldArgs, valueMap, listKeyPath) &&
                  // A primitive item is a value of its own, not an object with keys under it
                  !Object.hasOwn(defaultContent, itemKeyPath) &&
                  !hasObject(defaultContent, itemKeyPath),
              ))))
      ) {
        return;
      }

      content[keyPath] = value;
    });

    if (!isDefault && defaultContent) {
      copyMirroredValues({
        content,
        defaultContent,
        names: affectedNames,
        locale,
        defaultLocale,
        getFieldArgs,
      });
    }

    dynamicEntries.forEach(([dynamicKeyPath, entries]) => {
      if (entries.length) {
        deleteSubtree(content, dynamicKeyPath);
        // An optional object left out is needed to hold the value
        deleteNullAncestors(content, dynamicKeyPath);
        Object.assign(content, Object.fromEntries(entries));
      }
    });

    // Fill in what is omitted from objects and list items, as when an entry is opened
    normalizeContent({
      fields: affectedFields,
      content,
      locale,
      defaultLocale,
      defaultLocaleContent: isDefault ? undefined : defaultContent,
    });
  });
};
