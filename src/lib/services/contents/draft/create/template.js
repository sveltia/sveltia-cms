import { isCompanionCollectionName } from '$lib/services/contents/collection/companion-names';
import { applyPartialContent } from '$lib/services/contents/draft/create/partial-content';
import { getField } from '$lib/services/contents/entry/fields';
import { isPairedList } from '$lib/services/contents/fields/list/pairing';
import { isFieldMirrored } from '$lib/services/contents/i18n/fields';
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
 * @import { Field } from '$lib/types/public';
 */

/**
 * @typedef {Omit<GetFieldArgs, 'keyPath' | 'valueMap'>} TemplateFieldArgs
 */

/**
 * Get the template a new entry of an entry collection starts with. A template only covers the main
 * file, so a companion file never takes one, even though its internal collection inherits the
 * `default_template` option.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection that the entry belongs to.
 * @param {string} [args.templateId] Requested template ID. `undefined` for the collection’s
 * `default_template`, if any, and an empty string for a blank entry.
 * @param {boolean} [args.isIndexFile] Whether the entry is the collection’s index file, which never
 * takes a template.
 * @returns {EntryTemplate | undefined} Template, or `undefined` for a blank entry.
 */
export const getNewEntryTemplate = ({ collection, templateId, isIndexFile = false }) => {
  if (collection._type !== 'entry' || isIndexFile || isCompanionCollectionName(collection.name)) {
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
 * Get the values a template gives a locale, ready to be applied to a new entry.
 * @param {object} args Arguments.
 * @param {any} args.rawContent Content of the locale in the template.
 * @param {Field[]} args.fields Collection fields.
 * @param {TemplateFieldArgs} args.getFieldArgs Arguments for {@link getField}.
 * @returns {{ names: string[], values: FlattenedEntryContent, givenValues:
 * FlattenedEntryContent }} Names of the fields given, and their flattened values. The UUID and
 * Compute values are emptied, so every entry gets its own, and are left out of `givenValues`.
 */
const getTemplateValues = ({ rawContent, fields, getFieldArgs }) => {
  const { names, values } = readTemplateValues(rawContent, fields);
  const givenValues = { ...values };

  Object.keys(values).forEach((keyPath) => {
    const { widget } = getField({ ...getFieldArgs, keyPath, valueMap: values }) ?? {};

    // A Compute field is resolved again, but would keep a UUID found in its current value
    if (widget === 'uuid' || widget === 'compute') {
      values[keyPath] = '';
      delete givenValues[keyPath];
    }
  });

  return { names, values, givenValues };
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
 * @returns {LocaleContentMap} Values the template gives each locale.
 */
export const applyEntryTemplate = ({
  template,
  contentMap,
  fields,
  defaultLocale,
  dynamicValues,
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
  const sharedKeyPaths = affectedFields
    .filter(
      (field) =>
        defaultNames.includes(field.name) && (isFieldMirrored(field.i18n) || isPairedList(field)),
    )
    .map(({ name }) => name);

  applyPartialContent({
    contentMap,
    partials: Object.fromEntries(
      Object.entries(templateValues).map(([locale, { names, values }]) => [
        locale,
        { names, values, replacedKeyPaths: names },
      ]),
    ),
    sharedKeyPaths,
    affectedFields,
    defaultLocale,
    dynamicValues,
    getFieldArgs,
  });

  return Object.fromEntries(
    Object.entries(templateValues).map(([locale, { givenValues }]) => [locale, givenValues]),
  );
};
