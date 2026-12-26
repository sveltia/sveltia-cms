import { checkCommonFieldOptions } from '$lib/services/config/parser/fields/common';
import { parseCustomFieldConfig } from '$lib/services/config/parser/fields/custom';
import { checkDateTimeProperties } from '$lib/services/config/parser/fields/date-time-properties';
import { checkImageProperties } from '$lib/services/config/parser/fields/image';
import { checkOnDemandOption } from '$lib/services/config/parser/fields/on-demand';
import { checkSeoProperties } from '$lib/services/config/parser/fields/seo';
import { forEachNamedItem } from '$lib/services/config/parser/utils/named-items';
import { addMessage } from '$lib/services/config/parser/utils/validator';
import { BUILTIN_FIELD_TYPES } from '$lib/services/contents/fields';

/**
 * @import { Field, VariableFieldType } from '$lib/types/public';
 * @import {
 * ConfigParserCollectors,
 * ConfigParserContext,
 * FieldParserArgs,
 * } from '$lib/types/private';
 */

/**
 * Parsers for each field type, keyed by field type. The built-in parsers are registered by the
 * `fields` index module rather than imported here, because the List and Object field parsers
 * recurse into their subfields with {@link parseFields}: importing them from this module would make
 * the module graph circular.
 * @type {Record<string, (args: FieldParserArgs) => void>}
 */
export const fieldParsers = {};

/**
 * Parse and validate a single field configuration.
 * @param {FieldParserArgs} args Arguments.
 */
export const parseFieldConfig = (args) => {
  const { config, context } = args;
  const { name, widget: fieldType = 'string' } = config;
  const { typedKeyPath } = context;

  const newArgs = {
    ...args,
    context: {
      ...context,
      typedKeyPath: typedKeyPath ? `${typedKeyPath}.${name}` : name,
    },
  };

  // A field type that isn’t built in is a custom one. It’s parsed whether or not it has been
  // registered, because the registration itself isn’t the parser’s concern.
  const isBuiltIn = /** @type {string[]} */ (BUILTIN_FIELD_TYPES).includes(fieldType);
  const parser = fieldParsers[fieldType] ?? (isBuiltIn ? undefined : parseCustomFieldConfig);

  checkCommonFieldOptions(newArgs);
  checkImageProperties(newArgs);
  checkDateTimeProperties(newArgs);
  checkSeoProperties(newArgs);
  checkOnDemandOption(newArgs);
  parser?.(newArgs);

  if (fieldType === 'date') {
    addMessage({ ...newArgs, strKey: 'date_field_type' });
  }
};

/**
 * Parse and validate multiple field configurations.
 * @param {Field[]} fields Array of field configs to parse.
 * @param {ConfigParserContext} context Context.
 * @param {ConfigParserCollectors} collectors Collectors.
 */
export const parseFields = (fields, context, collectors) => {
  forEachNamedItem(
    { items: fields, strKeyBase: 'field_name', collectors },
    () => context,
    (/** @type {Field} */ config) => parseFieldConfig({ config, context, collectors }),
  );
};

/**
 * Parse and validate the variable types of a List or Object field, with the subfields of each type.
 * @param {object} args Arguments.
 * @param {VariableFieldType[] | undefined} args.types Variable types.
 * @param {string} args.typeKeyPath Key path of the field’s value that the types apply to, e.g.
 * `blocks.*` for the items of a List field, to which `<name>` is appended for each type.
 * @param {ConfigParserContext} args.context Context of the field.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 * @param {(type: VariableFieldType, context: ConfigParserContext) => boolean} [args.checkType]
 * Additional check of each type with a valid name, before its subfields are parsed.
 */
export const parseVariableTypes = ({ types, typeKeyPath, context, collectors, checkType }) => {
  forEachNamedItem(
    { items: types, strKeyBase: 'variable_type', collectors },
    (/** @type {VariableFieldType} */ { name }) => ({
      ...context,
      typedKeyPath: `${typeKeyPath}<${name}>`,
    }),
    (/** @type {VariableFieldType} */ type, newContext) => {
      if ((checkType?.(type, newContext) ?? true) && type.fields) {
        parseFields(type.fields, newContext, collectors);
      }
    },
  );
};
