import { normalizeContent } from '$lib/services/contents/draft/create/normalize';
import { isArrayItemKeyPath } from '$lib/services/contents/draft/defaults';
import { getField } from '$lib/services/contents/entry/fields';
import {
  getAncestorKeyPaths,
  getListItemKeyPaths,
  hasObject,
  isKeyPathWithin,
} from '$lib/services/contents/entry/key-paths';
import { deleteSubtree } from '$lib/services/contents/entry/subtree';
import { isPairedList } from '$lib/services/contents/fields/list/pairing';
import { getLocalizedFieldValue } from '$lib/services/contents/fields/locale';
import { isFieldMirrored } from '$lib/services/contents/i18n/fields';
import { getInheritedI18nOption, isFieldInLocale } from '$lib/services/contents/i18n/shared-values';
import { getEntryTemplate } from '$lib/services/contents/templates';
import { readTemplateValues } from '$lib/services/contents/templates/values';

/**
 * @import {
 * EntryTemplate,
 * FlattenedEntryContent,
 * GetFieldArgs,
 * InternalCollection,
 * InternalLocaleCode,
 * LocaleContentMap,
 * } from '$lib/types/private';
 * @import { Field, FieldKeyPath } from '$lib/types/public';
 */

/**
 * @typedef {Omit<GetFieldArgs, 'keyPath' | 'valueMap'>} TemplateFieldArgs
 */

/**
 * Get the template a new entry of an entry collection starts with.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection that the entry belongs to.
 * @param {string} [args.templateId] Requested template ID. `undefined` for the collection’s
 * `default_template`, if any, and an empty string for a blank entry.
 * @param {boolean} [args.isIndexFile] Whether the entry is the collection’s index file, which never
 * takes a template.
 * @returns {EntryTemplate | undefined} Template, or `undefined` for a blank entry.
 */
export const getNewEntryTemplate = ({ collection, templateId, isIndexFile = false }) => {
  if (collection._type !== 'entry' || isIndexFile) {
    return undefined;
  }

  const id = templateId ?? collection.default_template;

  if (!id) {
    return undefined;
  }

  const template = getEntryTemplate(collection.name, id);

  if (!template) {
    // eslint-disable-next-line no-console
    console.warn(
      `The entry template “${id}” of the “${collection.name}” collection doesn’t exist.`,
    );
  }

  return template;
};

/**
 * Check whether the field at the given key path holds the same value in every locale.
 * @param {TemplateFieldArgs} getFieldArgs Arguments for {@link getField}.
 * @param {FlattenedEntryContent} valueMap Values, which tell the variable types apart.
 * @param {FieldKeyPath} keyPath Key path.
 * @returns {boolean} Result.
 */
const isMirroredKeyPath = (getFieldArgs, valueMap, keyPath) => {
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
 * @param {TemplateFieldArgs} getFieldArgs Arguments for {@link getField}.
 * @param {FlattenedEntryContent} valueMap Values, which tell the variable types apart.
 * @param {FieldKeyPath} keyPath Key path of the list.
 * @returns {boolean} Result.
 */
const isAlignedList = (getFieldArgs, valueMap, keyPath) =>
  isMirroredKeyPath(getFieldArgs, valueMap, keyPath) ||
  isPairedList(getField({ ...getFieldArgs, keyPath, valueMap }) ?? /** @type {Field} */ ({}));

/**
 * Get the values a template gives a locale, ready to be applied to a new entry.
 * @param {object} args Arguments.
 * @param {any} args.rawContent Content of the locale in the template.
 * @param {Field[]} args.fields Collection fields.
 * @param {TemplateFieldArgs} args.getFieldArgs Arguments for {@link getField}.
 * @returns {{ names: string[], values: FlattenedEntryContent }} Names of the fields given, and
 * their flattened values. The UUID and Compute values are emptied, so every entry gets its own.
 */
const getTemplateValues = ({ rawContent, fields, getFieldArgs }) => {
  const { names, values } = readTemplateValues(rawContent, fields);

  Object.keys(values).forEach((keyPath) => {
    const { widget } = getField({ ...getFieldArgs, keyPath, valueMap: values }) ?? {};

    // A Compute field is resolved again, but would keep a UUID found in its current value
    if (widget === 'uuid' || widget === 'compute') {
      values[keyPath] = '';
    }
  });

  return { names, values };
};

/**
 * Give a locale other than the default the values of the default locale for the fields that hold
 * the same value in every locale.
 * @param {object} args Arguments.
 * @param {FlattenedEntryContent} args.content Content of the locale, modified in place.
 * @param {FlattenedEntryContent} args.defaultContent Content of the default locale.
 * @param {string[]} args.names Names of the fields given by the template.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @param {TemplateFieldArgs} args.getFieldArgs Arguments for {@link getField}.
 */
const copyMirroredValues = ({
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
        isMirroredKeyPath(getFieldArgs, valueMap, keyPath),
    )
    .forEach((keyPath) => {
      delete content[keyPath];
    });

  Object.entries(defaultContent).forEach(([keyPath, value]) => {
    if (
      !names.some((name) => isKeyPathWithin(keyPath, name)) ||
      !isMirroredKeyPath(getFieldArgs, defaultContent, keyPath) ||
      !isFieldInLocale({
        getFieldArgs: { ...getFieldArgs, valueMap: defaultContent },
        locale,
        defaultLocale,
        keyPath,
      }) ||
      // A `null` value means the optional object is collapsed
      getAncestorKeyPaths(keyPath).some((_keyPath) => content[_keyPath] === null)
    ) {
      return;
    }

    content[keyPath] = getLocalizedFieldValue({
      fieldConfig:
        getField({ ...getFieldArgs, keyPath, valueMap: defaultContent }) ??
        /** @type {Field} */ ({}),
      value: structuredClone(value),
      sourceLocale: defaultLocale,
      targetLocale: locale,
    });
  });
};

/**
 * Pre-fill the content of a new entry with a template. The values of a field given by the template
 * replace the field’s default values, except for the dynamic default values given in the URL.
 * @param {object} args Arguments.
 * @param {EntryTemplate} args.template Template.
 * @param {LocaleContentMap} args.contentMap Flattened default values of each locale, modified in
 * place.
 * @param {Field[]} args.fields Collection fields.
 * @param {InternalLocaleCode} args.defaultLocale Default locale.
 * @param {Record<string, string>} [args.dynamicValues] Dynamic default values.
 * @param {TemplateFieldArgs} args.getFieldArgs Arguments for {@link getField}.
 */
export const applyEntryTemplate = ({
  template,
  contentMap,
  fields,
  defaultLocale,
  dynamicValues = {},
  getFieldArgs,
}) => {
  const templateValues = Object.fromEntries(
    Object.keys(contentMap).map((locale) => [
      locale,
      getTemplateValues({ rawContent: template.content[locale], fields, getFieldArgs }),
    ]),
  );

  const affectedNames = new Set(Object.values(templateValues).flatMap(({ names }) => names));
  const affectedFields = fields.filter(({ name }) => affectedNames.has(name));
  const defaultNames = templateValues[defaultLocale]?.names ?? [];

  // Fields whose value in the default locale replaces that of every other locale
  const sharedNames = affectedFields
    .filter(
      (field) =>
        defaultNames.includes(field.name) && (isFieldMirrored(field.i18n) || isPairedList(field)),
    )
    .map(({ name }) => name);

  const dynamicKeyPaths = Object.entries(dynamicValues)
    .filter(([keyPath, value]) => value.trim() && !isArrayItemKeyPath(keyPath))
    .map(([keyPath]) => keyPath);

  // The default locale goes first, as the others mirror some of its values
  const locales = Object.keys(contentMap).sort(
    (a, b) => Number(b === defaultLocale) - Number(a === defaultLocale),
  );

  locales.forEach((locale) => {
    const content = contentMap[locale];
    const isDefault = locale === defaultLocale;
    const defaultContent = contentMap[defaultLocale];
    const { names, values } = templateValues[locale];

    const dynamicEntries = dynamicKeyPaths.map(
      (dynamicKeyPath) =>
        /** @type {[string, [string, any][]]} */ ([
          dynamicKeyPath,
          Object.entries(content).filter(([keyPath]) => isKeyPathWithin(keyPath, dynamicKeyPath)),
        ]),
    );

    (isDefault ? names : [...names, ...sharedNames]).forEach((name) => {
      deleteSubtree(content, name);
    });

    Object.entries(values).forEach(([keyPath, value]) => {
      if (
        !isFieldInLocale({
          getFieldArgs: { ...getFieldArgs, valueMap: values },
          locale,
          defaultLocale,
          keyPath,
        }) ||
        (!isDefault &&
          (isMirroredKeyPath(getFieldArgs, values, keyPath) ||
            // A list with the same items in every locale has none the default locale doesn’t have
            (!!defaultContent &&
              defaultNames.includes(keyPath.split('.')[0]) &&
              getListItemKeyPaths(keyPath).some(
                ({ listKeyPath, itemKeyPath }) =>
                  isAlignedList(getFieldArgs, values, listKeyPath) &&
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
        names: [...affectedNames],
        locale,
        defaultLocale,
        getFieldArgs,
      });
    }

    dynamicEntries.forEach(([dynamicKeyPath, entries]) => {
      if (entries.length) {
        deleteSubtree(content, dynamicKeyPath);
        // An optional object the template leaves out is needed to hold the value
        getAncestorKeyPaths(dynamicKeyPath).forEach((keyPath) => {
          if (content[keyPath] === null) {
            delete content[keyPath];
          }
        });
        Object.assign(content, Object.fromEntries(entries));
      }
    });

    // Fill in what the template omits from objects and list items, as when an entry is opened
    normalizeContent({
      fields: affectedFields,
      content,
      locale,
      defaultLocale,
      defaultLocaleContent: isDefault ? undefined : defaultContent,
    });
  });
};
