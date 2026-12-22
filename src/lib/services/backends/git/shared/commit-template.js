import { truncate } from '@sveltia/utils/string';

import { FIELD_TAG_PREFIX_REGEX, TAG_PLACEHOLDER } from '$lib/services/common/template/constants';
import { replaceTemplateTags } from '$lib/services/common/template/tags';
import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';
import { getCollectionFile } from '$lib/services/contents/collection/files';
import { createReplaceContext, replace } from '$lib/services/contents/entry/summary';

/**
 * @import { Entry, InternalCollection } from '$lib/types/private';
 */

/**
 * Markers that tell a CI/CD provider not to build a commit. GitHub Actions and Gitea Actions honour
 * `[skip ci]`, `[ci skip]`, `[no ci]`, `[skip actions]` and `[actions skip]`, GitLab CI honours
 * `[skip ci]` and `[ci skip]`, also with a hyphen or underscore, and Cloudflare Pages accepts the
 * same words hyphenated as well as `[cf-pages-skip]`. They all match case-insensitively anywhere in
 * the message, so this does too: the marker is written as a prefix here, but a commit made
 * elsewhere can carry it in the body.
 * @see https://docs.github.com/en/actions/managing-workflow-runs/skipping-workflow-runs
 * @see https://docs.gitlab.com/ee/ci/pipelines/#skip-a-pipeline
 * @see https://developers.cloudflare.com/pages/platform/branch-build-controls/#skip-builds
 */
export const SKIP_CI_REGEX =
  /\[(?:skip[ _-](?:ci|actions)|(?:ci|actions)[ _-]skip|no[ _-]ci|cf-pages-skip)\]/i;

/**
 * Maximum length of a field value inserted into a commit message.
 */
const MAX_FIELD_VALUE_LENGTH = 100;

/**
 * Cut the given text to the given length, ending it with an ellipsis if anything is left out.
 * @param {string} text Text.
 * @param {number} max Maximum length, including the ellipsis.
 * @returns {string} Text.
 */
export const truncateText = (text, max) =>
  text.length <= max ? text : truncate(text, max - 1, { ellipsis: '…' });

/**
 * Replace the `{{name}}` placeholders in the given commit message template with the given values,
 * in a single pass. The values are inserted as they are: `$&` and the like aren’t read as
 * replacement patterns, and a placeholder that happens to appear in a value, e.g. in a slug, isn’t
 * expanded. A placeholder without a value is left as it is.
 * @param {string} template Template.
 * @param {Record<string, string>} values Values keyed by placeholder name.
 * @returns {string} Filled message.
 */
export const fillTemplate = (template, values) =>
  template.replace(/\{\{([\w-]+)\}\}/g, (placeholder, key) =>
    Object.hasOwn(values, key) ? values[key] : placeholder,
  );

/**
 * Make a field value safe to insert into a commit message: keep it on one line, so it can’t add a
 * trailer like `Signed-off-by:`, and keep it short.
 * @param {string} value Value.
 * @returns {string} Cleaned value.
 */
const cleanFieldValue = (value) =>
  truncateText(value.replace(/[\s\p{Cc}]+/gu, ' ').trim(), MAX_FIELD_VALUE_LENGTH);

/**
 * Join the literal text and the field values of a message, removing the brackets of any skip-CI
 * marker that a value is part of, so an entry can’t stop a deployment. A marker can also be formed
 * with the text around a value, or by two values next to each other. One written in the template
 * is left as it is.
 * @param {string[]} literals Literal text, one more than the values.
 * @param {string[]} values Field values.
 * @returns {string} Message.
 */
const joinFieldValues = (literals, values) => {
  let message = literals[0];
  // `1` marks a character that comes from a field value
  let mask = '0'.repeat(message.length);

  values.forEach((value, index) => {
    message += value + literals[index + 1];
    mask += '1'.repeat(value.length) + '0'.repeat(literals[index + 1].length);
  });

  const regex = new RegExp(SKIP_CI_REGEX.source, 'gi');

  /**
   * Find a marker that a field value is part of.
   * @returns {RegExpExecArray | undefined} Match.
   */
  const findMarker = () =>
    [...message.matchAll(regex)].find(({ index, 0: marker }) =>
      mask.slice(index, index + marker.length).includes('1'),
    );

  // Removing the brackets can reveal another marker, as in `[[skip ci]]`
  for (let match = findMarker(); match; match = findMarker()) {
    const start = match.index;
    const end = start + match[0].length - 1;

    message = message.slice(0, start) + message.slice(start + 1, end) + message.slice(end + 1);
    mask = mask.slice(0, start) + mask.slice(start + 1, end) + mask.slice(end + 1);
  }

  return message;
};

/**
 * Fill the template of a commit message about an entry. Besides the `{{name}}` placeholders, it can
 * have field tags like `{{fields.title}}` or `{{fields.date | date('YYYY')}}`, which show the
 * entry’s values as its summary would, but as plain text. Any other tag is left as it is.
 * @param {object} args Arguments.
 * @param {string} args.template Template.
 * @param {Record<string, string>} args.values Values keyed by placeholder name.
 * @param {InternalCollection} [args.collection] Entry’s collection.
 * @param {Entry} [args.entry] Entry to take the field values from. Without it, the field tags are
 * empty.
 * @param {string} [args.fileName] Collection file name. File collection only.
 * @returns {string} Filled message.
 */
export const fillEntryTemplate = ({ template, values, collection, entry, fileName }) => {
  /** @type {string[]} */
  const fieldValues = [];
  /** @type {Parameters<typeof replace>[1] | undefined} */
  let context;

  /**
   * Get the value of a field tag, including the ones nested in its transformation arguments.
   * @param {string} placeholder Tag without the braces.
   * @returns {string} Value.
   */
  const resolve = (placeholder) => {
    if (!collection || !entry) {
      return '';
    }

    const collectionFile = fileName ? getCollectionFile(collection, fileName) : undefined;

    context ??= {
      ...createReplaceContext({
        collection,
        collectionFile,
        isIndexFile: !collectionFile && isCollectionIndexFile(collection, entry),
        entry,
      }),
      // A missing `title` is empty like any other field, and `default()` still applies to it
      fallbackSummary: '',
      /**
       * Resolve a tag nested in a transformation argument.
       * @param {string} tag Tag without the braces.
       * @returns {string} Value, or the tag itself if it’s not one a commit message can have.
       */
      resolveNestedTag: (tag) => {
        if (FIELD_TAG_PREFIX_REGEX.test(tag)) {
          return resolve(tag);
        }

        return Object.hasOwn(values, tag) ? values[tag] : `{{${tag}}}`;
      },
    };

    return replace(placeholder, context);
  };

  const literals = replaceTemplateTags(
    template,
    (match, placeholder) => {
      if (!FIELD_TAG_PREFIX_REGEX.test(placeholder.trim())) {
        return match;
      }

      fieldValues.push(cleanFieldValue(resolve(placeholder)));

      return TAG_PLACEHOLDER;
    },
    { unescape: false },
  )
    .split(TAG_PLACEHOLDER)
    .map((literal) => fillTemplate(literal, values));

  return joinFieldValues(literals, fieldValues);
};
