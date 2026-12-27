import { getDateTimeParts } from '@sveltia/utils/datetime';
import dayjs from 'dayjs';
import dayjsCustomParseFormat from 'dayjs/plugin/customParseFormat';
import dayjsLocalizedFormat from 'dayjs/plugin/localizedFormat';
import dayjsUTC from 'dayjs/plugin/utc';

import { backend } from '$lib/services/backends';
import { getSlugTimeZone } from '$lib/services/common/slug';
import { fillTemplate } from '$lib/services/common/template';
import { DATE_TIME_TEMPLATE_REGEX } from '$lib/services/common/template/constants';
import { cmsConfig } from '$lib/services/config';
import { isShowingPreviewLinks } from '$lib/services/config/preview-links';
import { getEntryFields } from '$lib/services/contents/collection/entries/field-holder';
import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';
import { findDateTimeField, resolveDateTimeValue } from '$lib/services/contents/entry/date-time';
import { getSlugKey, getUrlSlug } from '$lib/services/contents/entry/slug-key';
import { isZonePicked, parseDateTimeConfig } from '$lib/services/contents/fields/date-time/config';
import { getDate, isValidDate } from '$lib/services/contents/fields/date-time/parse';
import { omitLocalePlaceholder } from '$lib/services/contents/i18n/placeholder';
import { addSharedValues } from '$lib/services/contents/i18n/shared-values';
import { encodePathSegments } from '$lib/services/utils/url';

/**
 * @import {
 * Entry,
 * FlattenedEntryContent,
 * InternalCollection,
 * InternalCollectionFile,
 * InternalEntryCollection,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import { DateTimeField, Field } from '$lib/types/public';
 */

dayjs.extend(dayjsCustomParseFormat);
dayjs.extend(dayjsLocalizedFormat);
dayjs.extend(dayjsUTC);

/**
 * Determine date and time parts from the given entry content.
 * @param {object} args Arguments.
 * @param {string} [args.dateFieldName] Date field name.
 * @param {Field[]} args.fields Fields.
 * @param {FlattenedEntryContent} args.content Entry content.
 * @param {InternalLocaleCode} [args.locale] Locale of the content.
 * @param {boolean} [args.inSlugTimeZone] Whether to read a date/time value in the time zone of the
 * slug template tags instead of the field’s own. See `getSlugTimeZone()`. A date-only value is
 * always read as written.
 * @returns {Record<string, string> | undefined} Date and time parts.
 */
export const extractDateTime = ({ dateFieldName, fields, content, locale, inSlugTimeZone }) => {
  const field = findDateTimeField(fields, dateFieldName);

  if (!field) {
    return undefined;
  }

  const { fieldConfig, keyPath } = resolveDateTimeValue({
    fieldConfig: field,
    keyPath: field.name,
    valueMap: content,
  });

  const fieldValue = content[keyPath];

  if (!fieldValue) {
    return undefined;
  }

  const config = /** @type {DateTimeField} */ (/** @type {unknown} */ (fieldConfig));
  const date = getDate(fieldValue, config, locale);

  if (!isValidDate(date)) {
    return undefined;
  }

  const { format, dateOnly, utc, outputUTC, singleCustomTimeZone } = parseDateTimeConfig(config);

  // Read the parts in the time zone `getDate()` parsed the value in: a date without a custom format
  // is UTC midnight, while one in a custom format is the browser’s midnight, and a date/time is
  // shown in the field’s custom time zone if any, like in the input
  // A time zone picked for the date is the one to show it in, even if it’s stored in UTC
  const fieldTimeZone =
    utc || (outputUTC && !isZonePicked(config)) || (dateOnly && !format)
      ? 'UTC'
      : dateOnly
        ? undefined
        : singleCustomTimeZone;

  if (inSlugTimeZone && !dateOnly) {
    return getDateTimeParts({ date, timeZone: getSlugTimeZone() });
  }

  return getDateTimeParts({ date, timeZone: fieldTimeZone });
};

/**
 * Fill the given path template with an entry’s values, the way the `preview_path` option is filled:
 * besides field values, it supports the `{{slug}}`, `{{locale}}`, `{{dirname}}`, `{{filename}}`
 * and date/time tags. It’s also used for a path given as the `thumbnail` option.
 * @param {object} args Arguments.
 * @param {string} args.pathTemplate Path template.
 * @param {string} [args.dateFieldName] Name of the DateTime field to fill the date/time tags from.
 * If omitted, the first DateTime field is used.
 * @param {Field[]} args.fields Fields of the collection or collection file.
 * @param {InternalCollection} args.collection Collection.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file. File/singleton collection
 * only. Its fields and i18n configuration are used instead of the collection’s.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {string} [args.slug] Entry slug for the locale.
 * @param {string} args.entryFilePath Entry file path for the locale.
 * @param {FlattenedEntryContent} args.content Entry content for the locale.
 * @param {boolean} [args.isIndexFile] Whether the corresponding entry is the collection’s special
 * index file used specifically in Hugo.
 * @returns {string | undefined} Filled path, or `undefined` if it cannot be determined because the
 * date/time parts are not available or a tag cannot be resolved.
 */
export const fillEntryPathTemplate = ({
  pathTemplate,
  dateFieldName,
  fields,
  collection,
  collectionFile,
  locale,
  slug,
  entryFilePath,
  content,
  isIndexFile = false,
}) => {
  /** @type {Record<string, string> | undefined} */
  let dateTimeParts;

  if (DATE_TIME_TEMPLATE_REGEX.test(pathTemplate)) {
    dateTimeParts = extractDateTime({ dateFieldName, fields, content, locale });

    // Cannot generate a path if the date and time parts are not available
    if (!dateTimeParts) {
      return undefined;
    }
  }

  try {
    return fillTemplate(pathTemplate, {
      type: 'preview_path',
      collection,
      collectionFile,
      content,
      locale,
      currentSlug: slug,
      entryFilePath,
      dateTimeParts,
      isIndexFile,
    });
  } catch {
    return undefined;
  }
};

/**
 * Get the given entry’s path on the live site, based on the `preview_path` option defined on the
 * collection or collection file. The result is not normalized, so it may or may not have a leading
 * slash, depending on the template.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection.
 * @param {InternalCollectionFile} [args.collectionFile] Collection file. File/singleton collection
 * only.
 * @param {InternalLocaleCode} args.locale Locale.
 * @param {string} [args.slug] Entry slug for the locale.
 * @param {string} [args.path] Entry file path for the locale.
 * @param {FlattenedEntryContent} [args.content] Entry content for the locale.
 * @param {FlattenedEntryContent} [args.defaultContent] Entry content for the default locale. A
 * field that isn’t translated, like a date, is only stored in the default locale, so its value is
 * taken from there unless the locale’s content has one.
 * @param {boolean} [args.isIndexFile] Whether the corresponding entry is the collection’s special
 * index file used specifically in Hugo.
 * @param {'preview_path' | 'link_path'} [args.option] Option to read the template from. The
 * `link_path` option is the one used to suggest links in a rich text editor.
 * @returns {string | undefined} Path on the live site, or `undefined` if it cannot be determined,
 * typically because the option is not defined.
 */
export const getPreviewPath = ({
  collection,
  collectionFile,
  locale,
  slug,
  path: entryFilePath,
  content,
  defaultContent,
  isIndexFile = false,
  option = 'preview_path',
}) => {
  const config = collectionFile ?? /** @type {InternalEntryCollection} */ (collection);

  const {
    preview_path_date_field: dateFieldName,
    _i18n: { defaultLocale, omitDefaultLocaleFromPreviewPath },
  } = config;

  const pathTemplate = config[option];

  if (!entryFilePath || !content || !pathTemplate) {
    return undefined;
  }

  let template = pathTemplate;

  // Handle the case where the default locale is omitted from the preview path, ensuring that the
  // URL is correctly generated without the locale segment for the default locale.
  if (locale === defaultLocale && omitDefaultLocaleFromPreviewPath) {
    template = omitLocalePlaceholder(template) ?? template;
  }

  return fillEntryPathTemplate({
    pathTemplate: template,
    dateFieldName,
    fields: getEntryFields({ collection, collectionFile, isIndexFile }),
    collection,
    collectionFile,
    locale,
    // With the `slug_field` option, the URL has a slug of its own, unlike the file
    slug: getUrlSlug({ content, slugKey: getSlugKey({ collection, isIndexFile }), slug }),
    entryFilePath,
    // A field that isn’t translated has no value in another locale’s content
    content: addSharedValues({
      getFieldArgs: {
        collectionName: collection.name,
        fileName: collectionFile?.name,
        isIndexFile,
      },
      locale,
      defaultLocale,
      content,
      defaultContent,
    }),
    isIndexFile,
  });
};

/**
 * Get the given entry file’s web-accessible URL on the live site or a deploy preview.
 * @param {Entry} entry Entry.
 * @param {InternalLocaleCode} locale Locale.
 * @param {InternalCollection} collection Collection.
 * @param {InternalCollectionFile} [collectionFile] Collection file. File/singleton collection only.
 * @param {object} [options] Options.
 * @param {string} [options.baseURL] Base URL to use instead of the site’s own, typically the deploy
 * preview URL reported by a CI/CD provider for an Editorial Workflow pull request. It takes
 * precedence over the `site_url` option, which may be unset.
 * @param {boolean} [options.fallbackToRoot] Whether to link to the root of the site when the
 * collection or collection file has no `preview_path` option, as Decap CMS does. It’s meant for a
 * deploy preview, whose address changes with each pull request, so the CMS is the easiest place to
 * find it; a link to the home page of the live site isn’t worth offering on every entry.
 * @returns {string | undefined} URL on the live site or the deploy preview.
 * @see https://decapcms.org/docs/deploy-preview-links/
 */
export const getEntryPreviewURL = (entry, locale, collection, collectionFile, options = {}) => {
  const config = cmsConfig.current;
  const baseURL = options.baseURL || config?._baseURL;
  const { slug, path, content } = entry.locales[locale] ?? {};

  if (!baseURL || !isShowingPreviewLinks({ config, collection, collectionFile })) {
    return undefined;
  }

  const { preview_path: pathTemplate } =
    collectionFile ?? /** @type {InternalEntryCollection} */ (collection);

  // Only a missing option falls back to the root: a `preview_path` that can’t be filled in for this
  // entry still gives no link, as the page it names is somewhere else on the site
  if (options.fallbackToRoot && !pathTemplate) {
    return `${baseURL.replace(/\/$/, '')}/`;
  }

  const previewPath = getPreviewPath({
    collection,
    collectionFile,
    locale,
    slug,
    path,
    content,
    defaultContent: entry.locales[(collectionFile ?? collection)._i18n.defaultLocale]?.content,
    isIndexFile: isCollectionIndexFile(collection, entry),
  });

  if (previewPath === undefined) {
    return undefined;
  }

  return `${baseURL.replace(/\/$/, '')}/${previewPath.replace(/^\//, '')}`;
};

/**
 * Get the given entry file’s web-accessible URL on the repository.
 * @param {Entry} entry Entry.
 * @param {InternalLocaleCode} locale Locale.
 * @returns {string} URL on the repository.
 */
export const getEntryRepoBlobURL = (entry, locale) => {
  const path = entry.locales[locale]?.path;

  // A name can contain characters like `#` or `%` that have a meaning in a URL
  return `${backend.current?.repository?.blobBaseURL}/${path ? encodePathSegments(path) : ''}?plain=1`;
};
