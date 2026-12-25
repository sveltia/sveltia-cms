import { hasTemplateTags } from '$lib/services/common/template/tags';
import { METADATA_KEYS } from '$lib/services/contents/collection/view/table-keys';
import { getField } from '$lib/services/contents/entry/fields';
import {
  getDateTimeSubFields,
  isExpandedDateTimeField,
} from '$lib/services/contents/fields/date-time/properties';

/**
 * Template tags for entry metadata that a template key can use, the same as in the `summary`
 * option, besides the special keys, which have localized labels of their own.
 */
export const METADATA_TEMPLATE_TAGS = ['dirname', 'filename', 'extension', 'locales'];

/**
 * Regular expression matching a template made of a single tag without transformations, e.g.
 * `{{locales}}` or `{{fields.date}}`, capturing the tag name.
 */
const SINGLE_TAG_REGEX = /^\{\{\s*(?:fields\.)?([^\s|{}]+)\s*\}\}$/;
/**
 * Regular expression matching the opening of a tag with the `fields.` prefix, which only refers to
 * a field, never to entry metadata.
 */
const PREFIXED_TAG_REGEX = /^\{\{\s*fields\./;

/**
 * Check whether a key of the `sortable_fields`, `view_groups`, `view_filters` or `table_columns`
 * option is a template, like a `summary` template, e.g. `{{locales}}` or
 * `{{dirname}}/{{filename}}.{{extension}}`, rather than a field name or a special key.
 * @param {string} key Key.
 * @returns {boolean} Result.
 */
export const isTemplateKey = (key) => hasTemplateTags(key);

/**
 * Get the name of the only tag of a template key, if it has no other content and no
 * transformations, e.g. `locales` for `{{locales}}` and `date` for `{{fields.date}}`.
 * @param {string} key Key.
 * @returns {string | undefined} Tag name.
 */
export const getSingleTagName = (key) => key.match(SINGLE_TAG_REGEX)?.[1];

/**
 * Get the plain key that a key of the `sortable_fields`, `view_groups` or `view_filters` option
 * stands for. A template made of a single tag without transformations, naming a metadata key or a
 * field of the collection, is the same as that key, so that `{{date}}` sorts chronologically and
 * `{{count}}` numerically, for example. Anything else is returned as is, including a template that
 * is formatted the way a `summary` template is, such as `{{dirname}}`.
 * @param {string} collectionName Collection name.
 * @param {string} key Key.
 * @returns {string} Plain key, or the given key.
 */
export const normalizeViewKey = (collectionName, key) => {
  if (!isTemplateKey(key)) {
    return key;
  }

  const name = getSingleTagName(key);

  // A reference like `author.@name` is read from another entry, so it has to stay a template
  if (!name || name.includes('.@')) {
    return key;
  }

  if (PREFIXED_TAG_REGEX.test(key)) {
    // A field named like a metadata key can’t be told apart from it in a plain key
    if (METADATA_KEYS.includes(name)) {
      return key;
    }
  } else if (METADATA_KEYS.includes(name)) {
    return name;
  } else if (METADATA_TEMPLATE_TAGS.includes(name)) {
    return key;
  }

  const field = getField({ collectionName, keyPath: name });

  if (!field) {
    return key;
  }

  // A DateTime field with the `fields` option stands for its date, the same as in a plain key,
  // which is pointed there when the configuration is loaded
  return isExpandedDateTimeField(field)
    ? `${name}.${getDateTimeSubFields(field).dateTimeField.name}`
    : name;
};
