import { DATE_TIME_TEMPLATE_REGEX } from '$lib/services/common/template/constants';
import { checkFieldReferences } from '$lib/services/config/parser/utils/references';
import { addMessage } from '$lib/services/config/parser/utils/validator';
import { findDateTimeField } from '$lib/services/contents/entry/date-time';

/**
 * @import { ConfigParserCollectors, ConfigParserContext } from '$lib/types/private';
 * @import { EditorOptions, Field } from '$lib/types/public';
 */

/**
 * Check the date and time tags in the `preview_path` option. A template with such tags needs a
 * DateTime field to read them from, and without one the preview link is dropped without
 * explanation, which looks the same as a collection that has no preview link configured at all.
 * @param {object} args Arguments.
 * @param {string} args.pathTemplate The `preview_path` option value.
 * @param {string} [args.dateFieldName] The `preview_path_date_field` option value.
 * @param {Field[]} args.fields Fields the template can read a date from.
 * @param {'preview_path' | 'link_path'} args.option Option the template is from.
 * @param {ConfigParserContext} args.context Context.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
const checkDateTimeTags = ({
  pathTemplate,
  dateFieldName,
  fields,
  option,
  context,
  collectors,
}) => {
  if (!DATE_TIME_TEMPLATE_REGEX.test(pathTemplate)) {
    return;
  }

  // Mirrors how `extractDateTime()` looks the field up at runtime: a named field must be a DateTime
  // field, and without a name the first DateTime field is used
  if (findDateTimeField(fields, dateFieldName)) {
    return;
  }

  addMessage({
    type: 'warning',
    strKey: dateFieldName ? `${option}_date_field_not_found` : `${option}_no_date_field`,
    values: { name: dateFieldName },
    context,
    collectors,
  });
};

/**
 * Validate the `preview_path` option against the fields available to fill it in.
 *
 * Only the configuration can be checked here. A field that exists but holds no value produces the
 * same missing link, and that isn’t known until an entry is loaded.
 * @param {object} args Arguments.
 * @param {string} [args.pathTemplate] The `preview_path` option value.
 * @param {string} [args.dateFieldName] The `preview_path_date_field` option value.
 * @param {Field[]} args.fields Fields the template can read a value from.
 * @param {'preview_path' | 'link_path'} [args.option] Option the template is from.
 * @param {ConfigParserContext} args.context Context.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
export const checkPreviewPath = ({
  pathTemplate,
  dateFieldName,
  fields,
  option = 'preview_path',
  context,
  collectors,
}) => {
  if (!pathTemplate) {
    return;
  }

  checkDateTimeTags({ pathTemplate, dateFieldName, fields, option, context, collectors });
  // A tag that names no field can’t be filled in, and the preview link is dropped rather than
  // pointing at a URL built from a missing value, so the collection silently loses its link. Only
  // tags carrying the explicit `fields.` prefix are checked: a bare tag such as `{{title}}` may be
  // either a field or one of the special tags the replacer handles first, and telling the two apart
  // here would report the special ones as missing fields
  checkFieldReferences({
    option,
    template: pathTemplate,
    prefixedOnly: true,
    type: 'warning',
    strKey: `${option}_field_not_found`,
    fields,
    context,
    collectors,
  });
};

/**
 * Validate the `preview_path` and `link_path` options, which are filled in the same way.
 * @param {object} args Arguments.
 * @param {string} [args.previewPath] The `preview_path` option value.
 * @param {string} [args.linkPath] The `link_path` option value.
 * @param {string} [args.dateFieldName] The `preview_path_date_field` option value.
 * @param {Field[]} args.fields Fields the templates can read a value from.
 * @param {ConfigParserContext} args.context Context.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
export const checkPathOptions = ({ previewPath, linkPath, ...args }) => {
  checkPreviewPath({ ...args, pathTemplate: previewPath });
  checkPreviewPath({ ...args, pathTemplate: linkPath, option: 'link_path' });
};

/**
 * Warn if the `editor.live_preview` option is turned on where the `preview_path` option, which
 * tells the page to show, isn’t set, as the built-in preview is then used without explanation. Only
 * the level that sets the option is checked: an inherited value silently uses the built-in preview,
 * as not everything has a page, e.g. a data file.
 * @param {object} args Arguments.
 * @param {EditorOptions} [args.editor] The `editor` option at the level being checked.
 * @param {string} [args.previewPath] The `preview_path` option value, or one of those the level
 * covers.
 * @param {ConfigParserContext} args.context Context.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
export const checkLivePreview = ({ editor, previewPath, context, collectors }) => {
  if (editor?.live_preview === true && !previewPath) {
    addMessage({
      type: 'warning',
      strKey: 'live_preview_without_preview_path',
      context,
      collectors,
    });
  }
};
