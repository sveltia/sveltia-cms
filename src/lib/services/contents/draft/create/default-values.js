/**
 * Default values of new entries given by the providers registered with the
 * `CMS.registerDefaultValueProvider()` API.
 */

import { normalizeContent } from '$lib/services/contents/draft/create/normalize';
import {
  applyPartialContent,
  copyMirroredValues,
  copyMissingTypes,
  getDynamicKeyPaths,
  getOrderedLocales,
  getReplacedKeyPaths,
  getSharedKeyPaths,
  getTypeKeyPath,
  isInMissingObject,
  isMirroredKeyPath,
} from '$lib/services/contents/draft/create/partial-content';
import {
  fillDuplicatedHiddenValues,
  fillUuidValues,
} from '$lib/services/contents/draft/create/unique-values';
import { getDefaultValues } from '$lib/services/contents/draft/defaults';
import { getField, hasRootField } from '$lib/services/contents/entry/fields';
import {
  getAncestorKeyPaths,
  getTopLevelKey,
  hasKeyPath,
  hasObject,
  isKeyPathWithin,
  ITEM_INDEX_SUFFIX_REGEX,
} from '$lib/services/contents/entry/key-paths';
import {
  deleteNullAncestors,
  deleteSubtree,
  pickSubtree,
} from '$lib/services/contents/entry/subtree';
import { getListFieldInfo } from '$lib/services/contents/fields/list/helpers';
import { getFlatSubFields } from '$lib/services/contents/fields/list/subfields';
import { readTemplateValues } from '$lib/services/contents/templates/values';

/**
 * @import { ProviderValues } from '$lib/services/contents/draft/create/default-value-providers';
 * @import {
 * FlattenedEntryContent,
 * GetFieldArgs,
 * InternalLocaleCode,
 * LocaleContentMap,
 * } from '$lib/types/private';
 * @import {
 * Field,
 * FieldKeyPath,
 * ListField,
 * ObjectFieldWithTypes,
 * } from '$lib/types/public';
 */

/**
 * @typedef {Omit<GetFieldArgs, 'keyPath' | 'valueMap'>} DefaultValueFieldArgs
 */

/**
 * Check whether a value can be set at the given key path: that of a field, or a part of the value
 * of a field, e.g. a list item or a property of a custom field’s object.
 * @param {DefaultValueFieldArgs} getFieldArgs Arguments for {@link getField}.
 * @param {FlattenedEntryContent} valueMap Values, which tell the variable types apart.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {boolean} Result.
 */
const isSettableKeyPath = (getFieldArgs, valueMap, keyPath) => {
  const field = getField({ ...getFieldArgs, keyPath, valueMap });

  if (field) {
    // A Compute field is derived from the other fields
    return field.widget !== 'compute';
  }

  // The type of a variable type object or list item. The key path of an item can lead to the type
  // the item is of, so look up the list instead
  const ancestorKeyPaths = getAncestorKeyPaths(keyPath).reverse();

  const containerKeyPath = ancestorKeyPaths.find(
    (ancestor) => !ITEM_INDEX_SUFFIX_REGEX.test(ancestor),
  );

  const lastKey = keyPath.slice(keyPath.lastIndexOf('.') + 1);

  const { types, typeKey = 'type' } = /** @type {ObjectFieldWithTypes} */ (
    getField({
      ...getFieldArgs,
      // There is one, as the key path starts with the name of a field
      keyPath: /** @type {FieldKeyPath} */ (containerKeyPath),
      valueMap,
    }) ?? {}
  );

  if (types && lastKey === typeKey) {
    return true;
  }

  // There is one, as the key path starts with the name of a field
  const owner = /** @type {Field} */ (
    ancestorKeyPaths
      .map((ancestor) => getField({ ...getFieldArgs, keyPath: ancestor, valueMap }))
      .find(Boolean)
  );

  return !(
    owner.widget === 'object' ||
    (owner.widget === 'list' && getListFieldInfo(/** @type {ListField} */ (owner)).hasSubFields)
  );
};

/**
 * Work out the default values of a new entry given by the providers, as they appear in the content
 * of each locale, taking the i18n configuration into account. A field that doesn’t exist, and a
 * Compute field, are ignored with a warning.
 * @param {object} args Arguments.
 * @param {ProviderValues} args.providerValues Values returned by the providers.
 * @param {Field[]} args.fields Fields of the entry.
 * @param {InternalLocaleCode[]} args.locales Every locale of the collection or file.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @param {DefaultValueFieldArgs} args.getFieldArgs Arguments for {@link getField}.
 * @returns {LocaleContentMap} Flattened values of each locale.
 */
export const processDefaultValues = ({
  providerValues,
  fields,
  locales,
  defaultLocale,
  getFieldArgs,
}) => {
  const fieldNames = fields.map(({ name }) => name);
  const rootField = hasRootField(fields, 'list') || hasRootField(fields, 'keyvalue');
  /** @type {Set<FieldKeyPath>} */
  const ignoredKeyPaths = new Set();

  const contentMap = Object.fromEntries(
    locales.map((locale) => [locale, getDefaultValues({ fields, locale, defaultLocale })]),
  );

  const partials = Object.fromEntries(
    locales.map((locale) => {
      const rawContent = providerValues[locale];

      Object.keys(rawContent)
        .filter((name) => !fieldNames.includes(name))
        .forEach((name) => ignoredKeyPaths.add(name));

      const { values } = readTemplateValues(
        rootField ? rawContent[fields[0].name] : rawContent,
        fields,
      );

      const valueMap = { ...contentMap[locale], ...values };

      Object.keys(values)
        .filter((keyPath) => !isSettableKeyPath(getFieldArgs, valueMap, keyPath))
        .forEach((keyPath) => {
          ignoredKeyPaths.add(keyPath);
          delete values[keyPath];
        });

      const replacedKeyPaths = getReplacedKeyPaths({
        values,
        getFieldArgs,
        content: contentMap[locale],
      });

      const names = [...new Set(replacedKeyPaths.map((keyPath) => getTopLevelKey(keyPath)))];

      return [locale, { names, values, replacedKeyPaths }];
    }),
  );

  ignoredKeyPaths.forEach((keyPath) => {
    // eslint-disable-next-line no-console
    console.warn(`A default value provider gave a value for an unsupported field: ${keyPath}`);
  });

  const { replacedKeyPaths: defaultKeyPaths, values: defaultValues } = partials[defaultLocale];

  const sharedKeyPaths = getSharedKeyPaths({
    keyPaths: defaultKeyPaths,
    values: { ...contentMap[defaultLocale], ...defaultValues },
    getFieldArgs,
  });

  const affectedNames = new Set(Object.values(partials).flatMap(({ names }) => names));

  applyPartialContent({
    contentMap,
    partials,
    sharedKeyPaths,
    affectedFields: fields.filter(({ name }) => affectedNames.has(name)),
    defaultLocale,
    getFieldArgs,
  });

  fillUuidValues({ contentMap, defaultLocale, getFieldArgs });
  fillDuplicatedHiddenValues({ contentMap, defaultLocale, getFieldArgs });

  return Object.fromEntries(
    locales.map((locale) => {
      const keyPaths = [
        ...partials[locale].replacedKeyPaths,
        ...(locale === defaultLocale ? [] : sharedKeyPaths),
      ];

      return [
        locale,
        Object.fromEntries(
          Object.entries(contentMap[locale]).filter(([keyPath]) =>
            keyPaths.some((root) => isKeyPathWithin(keyPath, root)),
          ),
        ),
      ];
    }),
  );
};

/**
 * Check whether the variable type objects a field is in are of the type the providers gave the
 * value for. The user can have picked another type, which can have a field of the same name.
 * @param {object} args Arguments.
 * @param {GetFieldArgs} args.getFieldArgs Arguments for {@link getField}, with the key path of the
 * field and the content the value is applied to.
 * @param {FlattenedEntryContent} args.defaultValues Values given by the providers.
 * @returns {boolean} Result.
 */
export const isSameVariableType = ({ getFieldArgs, defaultValues }) => {
  const { keyPath, valueMap = {} } = getFieldArgs;

  return getAncestorKeyPaths(keyPath).every((ancestor) => {
    const typeKeyPath = getTypeKeyPath({ getFieldArgs, valueMap, keyPath: ancestor });

    // The type can come from the default value of the object instead of the providers
    return (
      !typeKeyPath ||
      !(typeKeyPath in defaultValues) ||
      defaultValues[typeKeyPath] === valueMap[typeKeyPath]
    );
  });
};

/**
 * Give the given fields, or the subfields of an object, that hold the same value in every locale
 * the default locale’s current values. They can differ from what the providers gave for the locale.
 * A field that one of the locales has no place for, as the object it’s in is removed or of another
 * variable type there, is left alone.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.content Content of the locale, modified in place.
 * @param {FlattenedEntryContent} args.defaultContent Content of the default locale, as plain values
 * that can be cloned.
 * @param {FieldKeyPath[]} args.keyPaths Key paths of the fields.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @param {DefaultValueFieldArgs} args.getFieldArgs Arguments for {@link getField}.
 */
export const syncMirroredValues = ({
  content,
  defaultContent,
  keyPaths: fieldKeyPaths,
  locale,
  defaultLocale,
  getFieldArgs,
}) => {
  const valueMap = { ...defaultContent, ...content };
  /** @type {Set<FieldKeyPath>} */
  const mirroredKeyPaths = new Set();
  /**
   * Check whether an object, or a field to be copied as a whole, is there in a locale.
   * @param {FlattenedEntryContent} map Content of the locale.
   * @param {FieldKeyPath} keyPath Key path.
   * @returns {boolean} Result.
   */
  const isPresent = (map, keyPath) => map[keyPath] !== null && hasKeyPath(map, keyPath);

  Object.keys(valueMap).forEach((keyPath) => {
    const fieldKeyPath = fieldKeyPaths.find((path) => isKeyPathWithin(keyPath, path));

    // The outermost one, so a list is copied as a whole
    const mirrored =
      fieldKeyPath === undefined
        ? undefined
        : [...getAncestorKeyPaths(keyPath), keyPath].find(
            (path) =>
              isKeyPathWithin(path, fieldKeyPath) &&
              isMirroredKeyPath(getFieldArgs, valueMap, path),
          );

    if (mirrored) {
      mirroredKeyPaths.add(mirrored);
    }
  });

  // A mirrored object is copied as a whole, which must not clear what only this locale has in it
  const ownValues = Object.fromEntries(
    Object.entries(content).filter(([keyPath]) =>
      isInMissingObject({ defaultContent, valueMap, keyPath, getFieldArgs }),
    ),
  );

  const previousContent = { ...content };

  copyMirroredValues({
    content,
    defaultContent,
    names: [...mirroredKeyPaths].filter(
      (keyPath) =>
        // An object can have no type in the default locale, so its subfields are unknown there
        isMirroredKeyPath(getFieldArgs, defaultContent, keyPath) &&
        (!fieldKeyPaths.includes(keyPath) || isPresent(defaultContent, keyPath)) &&
        getAncestorKeyPaths(keyPath).every(
          (path) => isPresent(defaultContent, path) && isPresent(content, path),
        ) &&
        isSameVariableType({
          getFieldArgs: { ...getFieldArgs, keyPath, valueMap: content },
          defaultValues: defaultContent,
        }),
    ),
    locale,
    defaultLocale,
    getFieldArgs,
  });

  Object.assign(content, ownValues);

  // The translatable subfields of an object the default locale doesn’t have are still there
  copyMissingTypes({
    content,
    sourceContent: previousContent,
    keyPaths: new Set(Object.keys(content).flatMap(getAncestorKeyPaths)),
    getFieldArgs,
  });
};

/**
 * Get the key paths of a new entry whose values take precedence over those of the providers: the
 * values given by the entry template and the URL.
 * @param {object} args Arguments.
 * @param {LocaleContentMap} [args.templateValues] Values the entry template gives each locale.
 * @param {Record<string, string>} [args.dynamicValues] Dynamic default values.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @param {DefaultValueFieldArgs} args.getFieldArgs Arguments for {@link getField}.
 * @returns {FieldKeyPath[]} Key paths.
 */
const getPrecedingKeyPaths = ({
  templateValues = {},
  dynamicValues = {},
  locale,
  defaultLocale,
  getFieldArgs,
}) => {
  const values = templateValues[locale] ?? {};
  const defaultValues = templateValues[defaultLocale] ?? {};

  return [
    ...getReplacedKeyPaths({ values, getFieldArgs }),
    ...getSharedKeyPaths({
      keyPaths: getReplacedKeyPaths({ values: defaultValues, getFieldArgs }),
      values: defaultValues,
      getFieldArgs,
    }),
    ...getDynamicKeyPaths(dynamicValues),
  ];
};

/**
 * Give the subfields of an object added to hold a value their default values, as when the user adds
 * the object, except where there is a value already.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.content Content of the locale, modified in place.
 * @param {FieldKeyPath} args.keyPath Key path of the object.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @param {DefaultValueFieldArgs} args.getFieldArgs Arguments for {@link getField}.
 * @param {FlattenedEntryContent} [args.defaultLocaleContent] Content of the default locale. If
 * omitted for another locale, the caller syncs the locales afterwards.
 */
const fillAddedObject = ({
  content,
  keyPath,
  locale,
  defaultLocale,
  getFieldArgs,
  defaultLocaleContent,
}) => {
  const field = /** @type {Field} */ (getField({ ...getFieldArgs, keyPath, valueMap: content }));

  const fields = (getFlatSubFields(field, content, keyPath) ?? []).filter(
    ({ name }) =>
      !hasKeyPath(content, `${keyPath}.${name}`) &&
      // A field holding the same value in every locale follows the default locale instead, unless
      // the object isn’t there
      (locale === defaultLocale ||
        !defaultLocaleContent ||
        !hasObject(defaultLocaleContent, keyPath) ||
        !isMirroredKeyPath(getFieldArgs, content, `${keyPath}.${name}`)),
  );

  Object.entries(getDefaultValues({ fields, locale, defaultLocale })).forEach(([key, value]) => {
    content[`${keyPath}.${key}`] = value;
  });
};

/**
 * Apply the default values given by the providers to the content of a locale, replacing the values
 * it has, except where something else takes precedence. A variable type object takes the type the
 * providers give along with the subfields nothing else gives a value for.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.content Content of the locale, modified in place.
 * @param {FlattenedEntryContent} args.defaultValues Values of the locale. See
 * {@link processDefaultValues}.
 * @param {Field[]} args.fields Fields of the entry.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @param {DefaultValueFieldArgs} args.getFieldArgs Arguments for {@link getField}.
 * @param {FieldKeyPath[]} [args.precedingKeyPaths] Key paths to leave alone. See
 * {@link getPrecedingKeyPaths}.
 * @param {FlattenedEntryContent} [args.defaultLocaleContent] Content of the default locale, which
 * the fields holding the same value in every locale follow. Given for another locale.
 * @param {FlattenedEntryContent} [args.defaultLocaleValues] Values the providers give the default
 * locale. Given for another locale.
 */
export const applyDefaultValues = ({
  content,
  defaultValues,
  fields,
  locale,
  defaultLocale,
  getFieldArgs,
  precedingKeyPaths = [],
  defaultLocaleContent,
  defaultLocaleValues = {},
}) => {
  const valueMap = { ...content, ...defaultValues };
  /** @type {Map<FieldKeyPath, FlattenedEntryContent>} */
  const precedingSubfields = new Map();

  const keyPaths = getReplacedKeyPaths({ values: defaultValues, getFieldArgs, content }).filter(
    (keyPath) => {
      if (precedingKeyPaths.some((other) => isKeyPathWithin(keyPath, other))) {
        return false;
      }

      const subfields = precedingKeyPaths
        .filter((other) => isKeyPathWithin(other, keyPath))
        .map((other) => /** @type {const} */ ([other, pickSubtree(content, other)]))
        .filter(([, values]) => Object.keys(values).length);

      if (!subfields.length) {
        return true;
      }

      const { types, typeKey = 'type' } = /** @type {ObjectFieldWithTypes} */ (
        getField({ ...getFieldArgs, keyPath, valueMap })
      );

      // A variable type object is replaced as a whole, but only the subfields given elsewhere take
      // precedence, as long as the type has them
      if (
        !types ||
        !(`${keyPath}.${typeKey}` in defaultValues) ||
        !subfields.every(([other]) => getField({ ...getFieldArgs, keyPath: other, valueMap }))
      ) {
        return false;
      }

      subfields.forEach(([other, values]) => {
        precedingSubfields.set(other, values);
      });

      return true;
    },
  );

  // The objects the values add, or replace as a whole
  const addedObjectKeyPaths = [
    ...new Set(
      keyPaths.flatMap((keyPath) => [
        ...getAncestorKeyPaths(keyPath).filter(
          (ancestor) => content[ancestor] === null || !hasKeyPath(content, ancestor),
        ),
        ...(getField({ ...getFieldArgs, keyPath, valueMap })?.widget === 'object' &&
        defaultValues[keyPath] !== null
          ? [keyPath]
          : []),
      ]),
    ),
  ];

  keyPaths.forEach((keyPath) => {
    deleteSubtree(content, keyPath);
    // An optional object left out is needed to hold the value
    deleteNullAncestors(content, keyPath);
  });

  Object.entries(defaultValues).forEach(([keyPath, value]) => {
    if (keyPaths.some((root) => isKeyPathWithin(keyPath, root))) {
      content[keyPath] = structuredClone(value);
    }
  });

  precedingSubfields.forEach((values, keyPath) => {
    deleteSubtree(content, keyPath);
    deleteNullAncestors(content, keyPath);
    Object.assign(content, values);
  });

  addedObjectKeyPaths.forEach((keyPath) => {
    fillAddedObject({
      content,
      keyPath,
      locale,
      defaultLocale,
      getFieldArgs,
      defaultLocaleContent,
    });
  });

  // The precedence is worked out for each locale, so the default locale can have other values
  if (defaultLocaleContent) {
    syncMirroredValues({
      content,
      defaultContent: defaultLocaleContent,
      keyPaths: fields.map(({ name }) => name),
      locale,
      defaultLocale,
      getFieldArgs,
    });
  }

  const names = new Set(
    // The keys of a KeyValue field can come from the default locale, even if it’s not given here
    [...keyPaths, ...Object.keys(defaultLocaleValues)].map((keyPath) => getTopLevelKey(keyPath)),
  );

  normalizeContent({
    fields: fields.filter(({ name }) => names.has(name)),
    content,
    locale,
    defaultLocale,
    defaultLocaleContent,
  });
};

/**
 * Apply the values returned by the providers to each locale of a new entry, on top of the default
 * values in the configuration.
 * @param {object} args Arguments.
 * @param {ProviderValues} args.providerValues Values returned by the providers.
 * @param {LocaleContentMap} args.contentMap Flattened content of each enabled locale, modified in
 * place.
 * @param {Field[]} args.fields Fields of the entry.
 * @param {InternalLocaleCode[]} args.locales Every locale of the collection or file.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @param {LocaleContentMap} [args.templateValues] Values the entry template gives each locale.
 * @param {Record<string, string>} [args.dynamicValues] Dynamic default values.
 * @param {DefaultValueFieldArgs} args.getFieldArgs Arguments for {@link getField}.
 * @returns {LocaleContentMap} Values of every locale, to be kept on the draft. See
 * {@link processDefaultValues}.
 */
export const applyProviderValues = ({
  providerValues,
  contentMap,
  fields,
  locales,
  defaultLocale,
  templateValues,
  dynamicValues,
  getFieldArgs,
}) => {
  const defaultValues = processDefaultValues({
    providerValues,
    fields,
    locales,
    defaultLocale,
    getFieldArgs,
  });

  getOrderedLocales(contentMap, defaultLocale).forEach((locale) => {
    applyDefaultValues({
      content: contentMap[locale],
      defaultValues: defaultValues[locale],
      fields,
      locale,
      defaultLocale,
      getFieldArgs,
      precedingKeyPaths: getPrecedingKeyPaths({
        templateValues,
        dynamicValues,
        locale,
        defaultLocale,
        getFieldArgs,
      }),
      ...(locale === defaultLocale
        ? {}
        : {
            defaultLocaleContent: contentMap[defaultLocale],
            defaultLocaleValues: defaultValues[defaultLocale],
          }),
    });
  });

  return defaultValues;
};
