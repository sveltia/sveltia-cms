import { processNestedTemplates } from '$lib/services/common/template/nested';
import { replaceTemplateTags } from '$lib/services/common/template/tags';
import { stripFieldTagPrefix } from '$lib/services/common/template/utils';
import { parseTransformations } from '$lib/services/common/transformations';
import { getFieldDisplayValue } from '$lib/services/contents/entry/values';
import { flattenKeys } from '$lib/services/utils/object';

/**
 * @import { InternalLocaleCode, UnlistedEntry } from '$lib/types/private';
 * @import { Field, FieldKeyPath, RawEntryContent } from '$lib/types/public';
 */

/**
 * @typedef {object} ComponentFieldArgs
 * @property {string} collectionName Collection name.
 * @property {string} [fileName] Collection file name. File/singleton collection only.
 * @property {boolean} [isIndexFile] Whether the entry is the collection’s index file.
 * @property {string} componentName Editor component name.
 * @property {UnlistedEntry[]} [pendingEntries] Entries not yet among the saved ones.
 */

/**
 * Format the summary template of a rich text editor component, replacing `{{fieldName}}`
 * placeholders with the component’s values. Nested properties, references like `{{author.@name}}`
 * and transformations are supported like the summary of an Object field, and values are displayed
 * the same way, e.g. a Select field option by its label. The values are looked up in the
 * component’s own values rather than in the entry draft, so there is no key path to resolve.
 * @param {object} args Arguments.
 * @param {string} [args.template] Summary template, e.g. `{{title}} - {{linkType.url | upper}}`.
 * @param {RawEntryContent} [args.values] Current values (unflattened).
 * @param {ComponentFieldArgs} [args.fieldArgs] Where the component is, to find its field
 * definitions.
 * @param {InternalLocaleCode} [args.locale] Locale code.
 * @returns {string | null} Formatted summary, or `null` if the template is blank or every
 * placeholder resolved to an empty value. A template without placeholders is returned as is.
 */
export const formatComponentSummary = ({
  template,
  values,
  fieldArgs = { collectionName: '', componentName: '' },
  locale = '_default',
}) => {
  if (!template) {
    return null;
  }

  const strippedTemplate = replaceTemplateTags(template, () => '');

  // A template without placeholders is plain text, shown as is unless it’s blank
  if (strippedTemplate === template) {
    return template.trim() || null;
  }

  if (!values) {
    return null;
  }

  /** @type {Record<string, any>} */
  const flatValues = flattenKeys(values);

  /**
   * Resolve a template tag of the summary template.
   * @param {string} placeholder Tag content, e.g. `title | upper`.
   * @returns {string} Resolved value.
   */
  const resolvePlaceholder = (placeholder) => {
    const { value: tag, transformations: parsedTransformations } =
      parseTransformations(placeholder);

    return getFieldDisplayValue({
      ...fieldArgs,
      valueMap: flatValues,
      keyPath: /** @type {FieldKeyPath} */ (stripFieldTagPrefix(tag)),
      locale,
      // Tags in the arguments are resolved too, e.g. `ternary('{{url}}', '{{title}}')`
      transformations: processNestedTemplates(parsedTransformations, resolvePlaceholder),
      plainText: true,
    });
  };

  const result = replaceTemplateTags(template, (__, placeholder) =>
    resolvePlaceholder(placeholder),
  );

  // Return `null` if the result (after stripping all placeholder-based content) is empty. This
  // handles the case where all field values are empty but literal text (e.g. ' — ') remains.
  if (result !== strippedTemplate && result.trim()) {
    return result.trim();
  }

  return null;
};

/**
 * Get the values to display in the placeholder (`dialog` mode) or collapsed block (`block` mode) of
 * a rich text editor component: the values stored in the entry draft, or the values parsed from
 * the document while the draft has no field values yet, e.g. on the initial render.
 * @param {object} args Arguments.
 * @param {RawEntryContent} [args.currentValues] Values stored in the entry draft.
 * @param {RawEntryContent} [args.values] Values parsed from the document.
 * @param {Field[]} args.fields Field definitions of the component.
 * @returns {RawEntryContent | undefined} Values.
 */
export const getComponentDisplayValues = ({ currentValues, values, fields }) =>
  fields.some((f) => currentValues?.[f.name] !== undefined) ? currentValues : values;

/**
 * Get the summary of a rich text editor component: the formatted summary template if it produces
 * anything, or the value of the first string or text field otherwise. Unlike the placeholder text
 * in `dialog` mode, there is no label fallback, because the header of a collapsed `block` mode
 * component shows the label already.
 * @param {object} args Arguments.
 * @param {string} [args.template] Summary template, e.g. `{{title}}`.
 * @param {RawEntryContent} [args.currentValues] Values stored in the entry draft.
 * @param {RawEntryContent} [args.values] Values parsed from the document, used while the entry
 * draft has no field values yet, e.g. on the initial render.
 * @param {Field[]} args.fields Field definitions of the component.
 * @param {ComponentFieldArgs} [args.fieldArgs] Where the component is.
 * @param {InternalLocaleCode} [args.locale] Locale code.
 * @returns {string} Summary, which can be empty.
 */
export const getComponentSummary = ({
  template,
  currentValues,
  values,
  fields,
  fieldArgs,
  locale,
}) => {
  const _values = getComponentDisplayValues({ currentValues, values, fields });
  const formatted = formatComponentSummary({ template, values: _values, fieldArgs, locale });

  if (formatted) {
    return formatted;
  }

  const displayField = fields.find(
    (f) => f.widget === 'string' || f.widget === 'text' || !f.widget,
  );

  if (displayField && _values) {
    const value = _values[displayField.name];

    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }

  return '';
};
