import {
  DATE_TIME_FIELDS,
  FIELD_TAG_PREFIX_REGEX,
  GENERAL_TAGS,
  UUID_TYPES,
} from '$lib/services/common/template/constants';
import { getAllTagNames } from '$lib/services/common/template/tag-names';
import { getRootFields, hasField } from '$lib/services/config/parser/utils/fields';
import { addMessage } from '$lib/services/config/parser/utils/validator';
import { mergeI18nConfigs } from '$lib/services/contents/i18n/config/merge';

/**
 * @import { ConfigParserCollectors, ConfigParserContext } from '$lib/types/private';
 */

/**
 * Format of each date and time part for the `date` transformation, keyed by tag name.
 * @type {Record<string, string>}
 */
const DATE_PART_FORMATS = {
  year: 'YYYY',
  month: 'MM',
  day: 'DD',
  hour: 'HH',
  minute: 'mm',
  second: 'ss',
};

/**
 * Names of the tags both a Hidden and Compute field support.
 */
const SHARED_TAGS = new Set([...GENERAL_TAGS, ...Object.keys(UUID_TYPES)]);

/**
 * Report an error if the given template of a Hidden or Compute field uses the `{{locale}}` tag,
 * also in a transformation argument, in a collection or file without i18n, whose content has no
 * locale to fill it with.
 * @param {object} args Arguments.
 * @param {any} args.template Template. Anything other than a string is ignored.
 * @param {string} args.strKey Message key.
 * @param {ConfigParserContext} args.context Context.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
export const checkLocaleTag = ({ template, strKey, context, collectors }) => {
  const { cmsConfig, collection, collectionFile: file } = context;

  // The locale of an editor component’s content isn’t known here
  if (typeof template !== 'string' || !collection || !getAllTagNames(template).includes('locale')) {
    return;
  }

  if (!mergeI18nConfigs({ cmsConfig, collection, file })?.locales?.length) {
    addMessage({ strKey, context, collectors });
  }
};

/**
 * Report a template tag that a Hidden or Compute field doesn’t support, suggesting what to use
 * instead where there is something. A field tag is only suggested for a field the entry has, as one
 * for a missing field is a configuration error.
 * @param {object} args Arguments.
 * @param {'Hidden' | 'Compute'} args.widget Field type name.
 * @param {string} args.option Option name.
 * @param {string} args.name Tag name.
 * @param {ConfigParserContext} args.context Context.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
const addUnsupportedTagWarning = ({ widget, option, name, context, collectors }) => {
  let strKey = 'unsupported_template_tag';
  /** @type {string | undefined} */
  let suggestion;

  if (DATE_TIME_FIELDS.includes(name)) {
    suggestion = `{{datetime | date('${DATE_PART_FORMATS[name]}')}}`;
  } else if (widget === 'Compute' && hasField(getRootFields(context) ?? [], name)) {
    suggestion = `{{fields.${name}}}`;
  } else if (FIELD_TAG_PREFIX_REGEX.test(name)) {
    strKey = 'hidden_field_unsupported_field_tag';
  }

  if (suggestion) {
    strKey = 'unsupported_template_tag_suggestion';
  }

  addMessage({
    type: 'warning',
    strKey,
    values: { widget, option, tag: `{{${name}}}`, suggestion },
    context,
    collectors,
  });
};

/**
 * Report the template tags that a Hidden or Compute field doesn’t support, which resolve to
 * nothing, also in transformation arguments. A tag is reported once, even if it’s used repeatedly.
 * @param {object} args Arguments.
 * @param {'Hidden' | 'Compute'} args.widget Field type name.
 * @param {[option: string, template: any][]} args.templates Option names and their templates.
 * Anything other than a string is ignored.
 * @param {ConfigParserContext} args.context Context.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
export const checkUnsupportedTags = ({ widget, templates, context, collectors }) => {
  /** @type {Set<string>} */
  const reported = new Set();

  /**
   * Check whether the field supports the given tag.
   * @param {string} name Tag name.
   * @returns {boolean} Result.
   */
  const isSupported = (name) =>
    SHARED_TAGS.has(name) ||
    (widget === 'Compute' && (name === 'index' || FIELD_TAG_PREFIX_REGEX.test(name)));

  templates.forEach(([option, template]) => {
    if (typeof template !== 'string') {
      return;
    }

    getAllTagNames(template).forEach((name) => {
      if (!isSupported(name) && !reported.has(name)) {
        reported.add(name);
        addUnsupportedTagWarning({ widget, option, name, context, collectors });
      }
    });
  });
};
