import { generateUUID } from '@sveltia/utils/crypto';
import { getPathInfo } from '@sveltia/utils/file';

import { customStringTransformationRegistry } from '$lib/services/api/registries';
import { slugify } from '$lib/services/common/slug';
import { UUID_TYPES } from '$lib/services/common/template/constants';
import { handleUuidTag } from '$lib/services/common/template/general';
import {
  handleDateTimeTag,
  handleFilePathTag,
  handleSlugTag,
} from '$lib/services/common/template/handlers';
import { processNestedTemplates } from '$lib/services/common/template/nested';
import {
  getFileNameLocaleSuffixes,
  stripFieldTagPrefix,
} from '$lib/services/common/template/utils';
import { applyTransformations, parseTransformations } from '$lib/services/common/transformations';
import { resolveDateTimeValue } from '$lib/services/contents/entry/date-time';
import { getField } from '$lib/services/contents/entry/fields';
import { getOrCreate } from '$lib/services/utils/cache';
import { sanitizePath } from '$lib/services/utils/file';

/**
 * @import { FillTemplateOptions, GetFieldArgs } from '$lib/types/private';
 * @import { Field, FieldKeyPath } from '$lib/types/public';
 */

/**
 * @typedef {object} ReplaceSubContextBase
 * @property {string} identifierField Field name to identify the title.
 * @property {string | undefined} basePath Base path for the entry file.
 * @property {RegExp} [fullPathRegEx] Entry path matcher of the entry collection.
 */

/**
 * @typedef {FillTemplateOptions & ReplaceSubContextBase} ReplaceSubContext
 */

/**
 * @typedef {object} ReplaceContext
 * @property {ReplaceSubContext} replaceSubContext Context for `replaceSub`.
 * @property {GetFieldArgs} getFieldArgs Arguments for `getField`.
 */

/**
 * Get a random value, reusing the one generated earlier for the same key if the context carries a
 * cache of them. A new entry’s slug is filled while it’s being edited to show what it will be, so a
 * random ID has to stay the same from one fill to the next, and until the entry is saved.
 * @param {ReplaceSubContext} context Replacement context.
 * @param {string} key What the value stands for, e.g. a tag in a locale.
 * @param {() => string} generate Function to generate a new value.
 * @returns {string} Value.
 */
const getRandomValue = ({ randomValues }, key, generate) => {
  if (!randomValues) {
    return generate();
  }

  return getOrCreate(randomValues, key, generate);
};

/**
 * Get the field a template tag refers to, along with where its value is, which differs for a
 * DateTime field with the `fields` option.
 * @param {string} keyPath Key path named by the tag.
 * @param {ReplaceSubContext} context Context.
 * @returns {{ fieldConfig: Field | undefined, keyPath: FieldKeyPath }} Field configuration, in the
 * time zone stored next to a date, and key path of the value.
 */
const getDateTimeTagTarget = (keyPath, { collection, collectionFile, content, isIndexFile }) =>
  resolveDateTimeValue({
    fieldConfig: collection
      ? getField({
          collectionName: collection.name,
          fileName: collectionFile?.name,
          keyPath,
          valueMap: content,
          isIndexFile,
        })
      : undefined,
    keyPath,
    valueMap: content,
  });

/**
 * Template tag replacer subroutine.
 * @param {string} tag Field name or special tag.
 * @param {ReplaceSubContext} context Replacement context.
 * @returns {any} Replaced value.
 */
export const replaceTemplateTag = (tag, context) => {
  const {
    type,
    collection,
    collectionFile,
    content,
    entryFilePath,
    locale,
    dateTimeParts,
    basePath,
    fullPathRegEx,
    assetFileName,
  } = context;

  // Handle date-time fields. Parts are pre-calculated in `fillTemplate` to avoid redundant
  // calculations for multiple date-time tags in the same template.
  const _dateTimeParts = /** @type {Record<string, string>} */ (dateTimeParts);
  const dateTimeValue = handleDateTimeTag(tag, _dateTimeParts);

  if (dateTimeValue !== undefined) {
    return dateTimeValue;
  }

  // Handle slug tag
  const slugValue = handleSlugTag(tag, context);

  if (slugValue !== undefined) {
    return slugValue;
  }

  // Handle UUID tags
  if (Object.hasOwn(UUID_TYPES, tag)) {
    return getRandomValue(
      context,
      `${locale}:${tag}`,
      () => /** @type {string} */ (handleUuidTag(tag)),
    );
  }

  // Handle the original file name tags when naming an asset file
  if (assetFileName !== undefined && (tag === 'filename' || tag === 'extension')) {
    return getPathInfo(assetFileName)[tag] ?? '';
  }

  // Handle locale tag for preview path
  if (type === 'preview_path' && tag === 'locale') {
    return locale;
  }

  // Handle file path related tags. A collection file can be localized differently from its
  // collection, e.g. as multiple files, so its own i18n configuration decides the locale suffix
  if (type === 'preview_path' || type === 'media_folder') {
    const filePathValue = handleFilePathTag(
      tag,
      entryFilePath,
      basePath,
      getFileNameLocaleSuffixes(collectionFile ?? collection),
      fullPathRegEx,
    );

    if (filePathValue !== undefined) {
      return filePathValue;
    }

    // `{{fields.*}}` tags are supported in the preview path template, but not in the media folder
    // path template, so we return `undefined` instead of the field value there to avoid generating
    // invalid paths.
    if (type === 'media_folder') {
      return undefined;
    }
  }

  const keyPath = stripFieldTagPrefix(tag);
  // Handle field values. A field named after an `Object.prototype` member, e.g. `constructor`,
  // mustn’t resolve to that member when the content lacks the field
  const value = Object.hasOwn(content, keyPath) ? content[keyPath] : undefined;

  if (value !== undefined && value !== null) {
    return value;
  }

  // A DateTime field with the `fields` option has its date in a subfield
  const valueKeyPath = getDateTimeTagTarget(keyPath, context).keyPath;

  return valueKeyPath !== keyPath && Object.hasOwn(content, valueKeyPath)
    ? content[valueKeyPath]
    : value;
};

/**
 * Template placeholder replacer.
 * @param {string} placeholder Field name or one of special tags. May contain transformations.
 * @param {ReplaceContext} context Context for replacement.
 * @returns {string} Replaced string.
 */
export const replaceTemplatePlaceholder = (placeholder, context) => {
  const { replaceSubContext, getFieldArgs } = context;
  const { value: tag, transformations: parsedTransformations } = parseTransformations(placeholder);
  let value = replaceTemplateTag(tag, replaceSubContext);

  // Process nested templates in transformation arguments
  const transformations = processNestedTemplates(parsedTransformations, (innerTag) =>
    String(replaceTemplateTag(innerTag, replaceSubContext) ?? ''),
  );

  // Fall back with a random ID unless the `default` or `ternary` transformation, or a custom one,
  // is defined, which may give a value for a missing one. `ternary` always gives one of its values,
  // so a missing value, e.g. of a Boolean field added after the entry was saved, gets the falsy one
  const hasValueTransformation = parsedTransformations.some(
    (tf) => tf.args.defaultValue !== undefined || tf.method === 'ternary',
  );

  const hasCustomTransformation = parsedTransformations.some((tf) =>
    customStringTransformationRegistry.has(tf.method),
  );

  // An empty number field holds `null`, which mustn’t become the word `null`
  const isMissingValue = value === undefined || value === null;
  const { type, locale } = replaceSubContext;

  // A random fallback keeps generated slugs and paths unique, but a `preview_path` is recomputed on
  // every render and its result feeds a URL that an effect watches, so a value that changes on each
  // pass sends the entry editor into an infinite render loop. There is nothing sensible to put in a
  // preview URL for a tag that resolves to nothing anyway, so give up on the path instead and let
  // `getPreviewPath()` render no link at all.
  // @see https://github.com/sveltia/sveltia-cms/issues/943
  /**
   * Give up on a preview path whose tag resolves to nothing, so the caller can drop the link
   * instead of building a URL around a value that changes on every render. A media library prefix
   * also needs the real value: a random one would scatter the files in folders of their own.
   * @throws {Error} If the template is a `preview_path` or a media library prefix.
   */
  const bailOnUnresolvableTag = () => {
    if (type === 'preview_path' || type === 'library_prefix') {
      throw new Error(`Unresolvable template tag: ${tag}`);
    }
  };

  /**
   * Get a random ID for an unresolvable tag, which is reused like the other random values.
   * @returns {string} Random ID.
   */
  const getFallbackValue = () => {
    bailOnUnresolvableTag();

    return getRandomValue(replaceSubContext, `${locale}:fallback:${placeholder}`, () =>
      generateUUID('short'),
    );
  };

  if (isMissingValue && !hasValueTransformation && !hasCustomTransformation) {
    return getFallbackValue();
  }

  if (transformations.length) {
    const fieldKeyPath = stripFieldTagPrefix(tag);

    value = applyTransformations({
      fieldConfig: resolveDateTimeValue({
        fieldConfig: getField({ ...getFieldArgs, keyPath: fieldKeyPath }),
        keyPath: fieldKeyPath,
        valueMap: replaceSubContext.content,
      }).fieldConfig,
      value,
      transformations,
      locale,
    });
  }

  // A custom transformation may give nothing for a missing value after all. The result of `default`
  // or `ternary` is kept as is, even if its nested template resolves to nothing
  if (isMissingValue && !hasValueTransformation && value === '') {
    return getFallbackValue();
  }

  // A value stands for a single folder of a media library prefix, so it can’t add path segments.
  // Unlike a slug, an empty value doesn’t get a random ID
  if (type === 'library_prefix') {
    const slug = slugify(sanitizePath(String(value)), {
      locale,
      maxLength: Infinity,
      fallback: false,
    });

    return slug || getFallbackValue();
  }

  // Sanitize path traversal attempts first by removing `.` and `..` segments to prevent writing
  // outside the intended directory structure. This must happen before slugification to ensure that
  // inputs like `../foo` don’t become `..-foo` (with `/` converted to `-`).
  value = sanitizePath(String(value));

  // Return the value as-is when generating the preview path or media folder path
  if (type) {
    return value;
  }

  // Slugify the value for a slug or filename. Don’t limit the length here; it will be handled later
  // in `fillTemplate`. A value that leaves nothing, e.g. an empty field, falls back to a random ID,
  // which is reused like the other random values
  return (
    slugify(value, { locale, maxLength: Infinity, fallback: false }) ||
    getRandomValue(replaceSubContext, `${locale}:fallback:${placeholder}`, () =>
      generateUUID('short'),
    )
  );
};
