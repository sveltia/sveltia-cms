import {
  checkLocaleTag,
  checkUnsupportedTags,
} from '$lib/services/config/parser/utils/template-tags';

/**
 * @import { FieldParserArgs } from '$lib/types/private';
 * @import { HiddenField } from '$lib/types/public';
 */

/**
 * Parse and validate a Hidden field configuration. The `{{locale}}` tag in the `default` option is
 * replaced with the locale of the content, which a collection or file without i18n doesn’t have,
 * so the value would be the key the CMS uses internally for such content instead. A tag the field
 * doesn’t support, in the `default` or `default_localized` option, is replaced with an empty
 * string.
 * @param {FieldParserArgs} args Arguments.
 */
export const parseHiddenFieldConfig = ({ config, context, collectors }) => {
  const { default: defaultValue, default_localized: localizedValues } = /** @type {HiddenField} */ (
    config
  );

  checkLocaleTag({
    template: defaultValue,
    strKey: 'hidden_field_locale_without_i18n',
    context,
    collectors,
  });

  checkUnsupportedTags({
    widget: 'Hidden',
    templates: [
      ['default', defaultValue],
      ...Object.values(localizedValues ?? {}).map(
        (value) => /** @type {[string, any]} */ (['default_localized', value]),
      ),
    ],
    context,
    collectors,
  });
};
