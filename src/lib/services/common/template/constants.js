/**
 * Simple regex to check if a string contains template tags. This can be used for a quick check
 * before performing more expensive operations like regex replacement. The `g` flag should not be
 * used here because we only need to know if at least one match exists, and using `test()` with a
 * global regex can lead to unexpected results due to the internal state of the regex engine. A tag
 * escaped with a backslash, e.g. `\{{title}}`, isn’t matched; see `replaceTemplateTags()`.
 */
export const TEMPLATE_TAG_REGEX = /(?<!\\){{(.+?)}}/;

/**
 * Regex to match and replace template tags like {{slug}}.
 */
export const TEMPLATE_TAG_REPLACE_REGEX = new RegExp(TEMPLATE_TAG_REGEX.source, 'g');

/**
 * Placeholder standing in for a template tag in the literal text of a template; see
 * `splitTemplateTags()`. It can’t appear in a template.
 */
export const TAG_PLACEHOLDER = '\0';

/**
 * Date-time field names that are supported as template tags.
 */
export const DATE_TIME_FIELDS = ['year', 'month', 'day', 'hour', 'minute', 'second'];

/**
 * Regex to check if a template, such as an entry file path or the `preview_path` option, contains a
 * date and time tag, which can only be filled in from a DateTime field’s value.
 */
export const DATE_TIME_TEMPLATE_REGEX = /{{(?:year|month|day|hour|minute|second)}}/;

/**
 * Regex to match the prefix that marks a template tag as an explicit reference to an entry field,
 * e.g. `fields.` in `{{fields.title}}`.
 */
export const FIELD_TAG_PREFIX_REGEX = /^fields\./;

/**
 * Regex to match a `default` transformation, which supplies a value of its own when the tag
 * resolves to nothing, so an undefined field is no longer a problem.
 */
export const DEFAULT_TRANSFORMATION_REGEX = /\|\s*default\s*\(/;

/**
 * UUID tags, keyed by tag name, with the length argument of `generateUUID()` from
 * `@sveltia/utils/crypto` for each one and the source of a regular expression matching the value it
 * generates.
 * @type {Record<string, { length: 'short' | 'shorter' | undefined, pattern: string }>}
 */
export const UUID_TYPES = {
  uuid: {
    length: undefined,
    pattern: '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}',
  },
  uuid_short: { length: 'short', pattern: '[0-9a-f]{12}' },
  uuid_shorter: { length: 'shorter', pattern: '[0-9a-f]{8}' },
};

/**
 * Tags for the person editing the content.
 */
export const AUTHOR_TAGS = ['author-email', 'author-login', 'author-name'];

/**
 * Tags, besides the UUID tags, that the `default` option of a Hidden field and the `value` option
 * of a Compute field both support.
 */
export const GENERAL_TAGS = ['locale', 'datetime', ...AUTHOR_TAGS];

/**
 * General tags whose value depends on when and by whom the content is edited rather than on the
 * content. A Compute field using one is only updated in an existing entry when it’s saved.
 */
export const VOLATILE_TAGS = ['datetime', ...AUTHOR_TAGS];
