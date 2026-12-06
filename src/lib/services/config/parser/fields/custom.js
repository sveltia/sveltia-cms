import { parseFieldMediaFolder } from '$lib/services/config/parser/media';

/**
 * @import { FieldParserArgs } from '$lib/types/private';
 */

/**
 * Parse a field configuration using a custom field type registered with `CMS.registerFieldType()`.
 * The options such a field accepts are validated against the registered schema, so the parser has
 * nothing else to check. A custom field control can still add files to the entry draft with the
 * `addFile` prop, though, and those files go to the field’s own `media_folder` if it has one, so
 * the option is collected and its template tags are checked the same way as for a File/Image
 * field.
 * @param {FieldParserArgs} args Arguments.
 */
export const parseCustomFieldConfig = (args) => {
  parseFieldMediaFolder(args);
};
