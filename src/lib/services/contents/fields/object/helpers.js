import { processNestedTemplates } from '$lib/services/common/template/nested';
import { replaceTemplateTags } from '$lib/services/common/template/tags';
import { stripFieldTagPrefix } from '$lib/services/common/template/utils';
import { parseTransformations } from '$lib/services/common/transformations';
import { getField } from '$lib/services/contents/entry/fields';
import { getContentByPrefix } from '$lib/services/contents/entry/key-paths';
import { transformToString } from '$lib/services/contents/entry/reference';
import {
  getFieldDisplayValue,
  getVisibleFieldDisplayValue,
} from '$lib/services/contents/entry/values';

/**
 * @import {
 * FlattenedEntryContent,
 * GetFieldArgs,
 * InternalLocaleCode,
 * StringTransformation,
 * TypedFieldKeyPath,
 * UnlistedEntry,
 * } from '$lib/types/private';
 * @import { Field, FieldKeyPath, ListField, VariableFieldType } from '$lib/types/public';
 */

/**
 * Format the summary template of an Object field, or of a List field item when `itemKeyPath` is
 * given.
 * @param {object} args Arguments.
 * @param {string} args.collectionName Collection name.
 * @param {string} [args.fileName] Collection file name. File/singleton collection only.
 * @param {FieldKeyPath} args.keyPath Field key path.
 * @param {FieldKeyPath} [args.itemKeyPath] Key path of the value to summarize, e.g. `images.0` for
 * the first item of a List field. Defaults to `keyPath`.
 * @param {FlattenedEntryContent} args.valueMap Entry content.
 * @param {boolean} [args.isIndexFile] Whether the corresponding entry is the collection’s special
 * index file used specifically in Hugo.
 * @param {InternalLocaleCode} args.locale Locale code.
 * @param {string} [args.summaryTemplate] Summary template, e.g. `{{fields.slug}}`.
 * @param {boolean} [args.hasSingleSubField] Whether the field is a List field with a single `field`
 * instead of multiple `fields`, so the item is the value itself.
 * @param {UnlistedEntry[]} [args.pendingEntries] Entries not yet among the saved ones, which a
 * Relation field value can refer to.
 * @param {string} [args.componentName] Name of the rich text editor component the field belongs to.
 * @param {(keyPath: FieldKeyPath) => boolean} [args.isFieldHidden] Function to check whether the
 * field at a key path, as given in the arguments, is hidden because of its `condition` option. The
 * value of a hidden field is treated as missing.
 * @returns {string} Formatted summary.
 */
export const formatSummary = ({
  collectionName,
  fileName,
  componentName = undefined,
  keyPath: draftKeyPath,
  itemKeyPath: draftItemKeyPath = draftKeyPath,
  valueMap: draftValueMap,
  isIndexFile = false,
  locale,
  summaryTemplate,
  hasSingleSubField = false,
  pendingEntries = undefined,
  isFieldHidden = undefined,
}) => {
  // The values of an editor component’s fields are stored under the component’s key path prefix,
  // e.g. `body:c1:meta`, while the field definitions are found without it
  const prefix = componentName ? draftKeyPath.slice(0, draftKeyPath.lastIndexOf(':') + 1) : '';
  const keyPath = /** @type {FieldKeyPath} */ (draftKeyPath.slice(prefix.length));
  const itemKeyPath = /** @type {FieldKeyPath} */ (draftItemKeyPath.slice(prefix.length));
  const valueMap = prefix ? getContentByPrefix(draftValueMap, prefix) : draftValueMap;

  /** @type {GetFieldArgs & { pendingEntries?: UnlistedEntry[] }} */
  const getFieldArgs = {
    collectionName,
    fileName,
    componentName,
    keyPath: '',
    valueMap,
    isIndexFile,
    pendingEntries,
  };

  /**
   * Check whether the field at a key path without the component prefix is hidden.
   * @param {FieldKeyPath} _keyPath Key path.
   * @returns {boolean} Result.
   */
  const isHidden = (_keyPath) => !!isFieldHidden?.(`${prefix}${_keyPath}`);

  if (!summaryTemplate) {
    if (hasSingleSubField) {
      if (isHidden(itemKeyPath)) {
        return '';
      }

      return getFieldDisplayValue({
        ...getFieldArgs,
        keyPath: itemKeyPath,
        locale,
        plainText: true,
      });
    }

    return getVisibleFieldDisplayValue({
      valueMap,
      locale,
      keyPath: itemKeyPath,
      keyPathPrefix: `${itemKeyPath}.`,
      getFieldArgs,
      plainText: true,
      isFieldHidden: isHidden,
    });
  }

  /**
   * Get the display value of the subfield a template tag refers to.
   * @param {string} tag Template tag without transformations, e.g. `fields.slug`.
   * @param {StringTransformation[]} [parsedTransformations] Transformations to apply, which may
   * contain nested template tags. Omitted for a nested tag, which can’t have transformations.
   * @returns {string} Display value.
   */
  const getDisplayValue = (tag, parsedTransformations) => {
    const fieldName = stripFieldTagPrefix(tag);
    // The name of the field itself, before any `.@` reaching into what it refers to
    const [ownFieldName] = fieldName.split('.@');

    if (hasSingleSubField) {
      // For single-field lists, check if the requested field name matches the actual field name
      const listFieldConfig = /** @type {ListField} */ (getField({ ...getFieldArgs, keyPath }));

      if (!('field' in listFieldConfig) || listFieldConfig.field.name !== ownFieldName) {
        return '';
      }
    }

    const tagKeyPath = hasSingleSubField
      ? `${itemKeyPath}${fieldName.slice(ownFieldName.length)}`
      : `${itemKeyPath}.${fieldName}`;

    const transformations = parsedTransformations
      ? processNestedTemplates(parsedTransformations, (innerTag) =>
          getDisplayValue(parseTransformations(innerTag).value),
        )
      : undefined;

    // A hidden value isn’t saved, so it’s treated as missing, e.g. for `default()`
    if (isHidden(tagKeyPath)) {
      return transformations?.length
        ? transformToString('', transformations, {
            fieldConfig: getField({ ...getFieldArgs, keyPath: tagKeyPath }),
            locale,
          })
        : '';
    }

    return getFieldDisplayValue({
      ...getFieldArgs,
      keyPath: tagKeyPath,
      locale,
      plainText: true,
      transformations,
    });
  };

  /**
   * Replacer function for template tags in the summary template. It extracts the field value based
   * on the placeholder, applies any transformations, and returns the display value to replace the
   * tag.
   * @param {string} _match The entire matched template tag, e.g. `{{fields.slug | upper}}`. Unused
   * in the function but required by the `replace` method.
   * @param {string} placeholder The content inside the template tag, e.g. `fields.slug | upper`.
   * @returns {string} The display value to replace the template tag.
   */
  const replacer = (_match, placeholder) => {
    const { value: tag, transformations } = parseTransformations(placeholder);

    return getDisplayValue(tag, transformations);
  };

  return replaceTemplateTags(summaryTemplate, replacer);
};

/**
 * Get the message logged when an Object field value or a List field item doesn’t have a type that
 * the field defines, so the developer can fix the content or the configuration.
 * @param {object} args Arguments.
 * @param {'object' | 'list'} args.fieldType Type of the field holding the value.
 * @param {string | undefined} args.type Type the value has, if any.
 * @param {string} args.typeKey Property holding the type.
 * @param {{ name: string }[]} args.types Types the field defines.
 * @returns {string} Message.
 */
export const getUnknownTypeMessage = ({ fieldType, type, typeKey, types }) => {
  const target = fieldType === 'list' ? 'list item' : 'object';

  return type
    ? `The “${type}” type is not defined for the ${fieldType} field.`
    : `The type key is not found in the ${target}. The item must include the “${typeKey}” ` +
        `property with one of the defined types: ${types.map((t) => t.name).join(', ')}`;
};

/**
 * Log a warning about an Object field value or a List field item that doesn’t have a type the field
 * defines, so the developer can fix the content or the configuration.
 * @param {object} args Arguments.
 * @param {'object' | 'list'} args.fieldType Type of the field holding the value.
 * @param {FieldKeyPath} args.keyPath Key path of the Object field or the List field item.
 * @param {string | undefined} args.type Type the value has, if any.
 * @param {string} args.typeKey Property holding the type.
 * @param {{ name: string }[]} args.types Types the field defines.
 */
export const warnUnknownType = ({ fieldType, keyPath, ...args }) => {
  const target = fieldType === 'list' ? 'List item' : 'Object field';

  // eslint-disable-next-line no-console
  console.warn(`${target} ${keyPath}: ${getUnknownTypeMessage({ fieldType, ...args })}`);
};

/**
 * Resolve the type of an Object field value or a List field item, along with the subfields and the
 * summary template that apply to it.
 * @param {object} args Arguments.
 * @param {VariableFieldType[]} [args.types] Types the field defines. `undefined` if the field
 * doesn’t have variable types.
 * @param {Field[]} [args.fields] Subfields of a field without variable types.
 * @param {string} [args.summary] Summary template of the field.
 * @param {string} [args.type] Type the value has, if any.
 * @returns {{
 * typeConfig: VariableFieldType | undefined,
 * unknownType: boolean,
 * subFields: Field[],
 * summaryTemplate: string | undefined,
 * }} Configuration of the type, if found; whether the field has variable types but the value
 * doesn’t have one of them; the subfields to show; and the summary template, which a type can
 * override.
 */
export const resolveVariableType = ({ types, fields, summary, type }) => {
  if (!types) {
    return {
      typeConfig: undefined,
      unknownType: false,
      subFields: fields ?? [],
      summaryTemplate: summary,
    };
  }

  const typeConfig = type ? types.find(({ name }) => name === type) : undefined;

  return {
    typeConfig,
    unknownType: !typeConfig,
    subFields: typeConfig?.fields ?? [],
    summaryTemplate: typeConfig?.summary || summary,
  };
};

/**
 * Get the typed key path of a value that can have a variable type, such as an Object field or a
 * List field item, with the type it has.
 * @param {TypedFieldKeyPath} typedKeyPath Typed key path of the value, e.g. `hero` or
 * `sections.*`.
 * @param {string} [type] Type of the value, if the field has variable types.
 * @returns {TypedFieldKeyPath} Typed key path, e.g. `sections.*<banner>`.
 */
export const getTypedKeyPath = (typedKeyPath, type) =>
  type ? `${typedKeyPath}<${type}>` : typedKeyPath;

/**
 * Get the typed key path of a subfield of a value that can have a variable type.
 * @param {object} args Arguments.
 * @param {TypedFieldKeyPath} args.typedKeyPath Typed key path of the value, e.g. `sections.*`.
 * @param {string} [args.type] Type of the value, if the field has variable types.
 * @param {string} args.subFieldName Name of the subfield.
 * @returns {TypedFieldKeyPath} Typed key path, e.g. `sections.*<banner>.title`.
 */
export const getTypedSubKeyPath = ({ typedKeyPath, type, subFieldName }) =>
  `${getTypedKeyPath(typedKeyPath, type)}.${subFieldName}`;
