/**
 * Fill the canonical slug of an entry, which links its localized files. Shared by saving an entry
 * and moving a nested one, so both take the date/time tags from the entry’s own date.
 */

import { fillTemplate } from '$lib/services/common/template';
import { extractDateTime } from '$lib/services/contents/entry';
import { isDateTimeField } from '$lib/services/contents/entry/date-time';

/**
 * @import {
 * FillTemplateOptions,
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import { Field } from '$lib/types/public';
 */

/**
 * Names of the DateTime field that holds an entry’s date, as inferred by Decap CMS.
 * @type {string[]}
 */
export const ENTRY_DATE_FIELD_NAMES = ['date', 'publishDate', 'publish_date'];

/**
 * Get the date/time parts of an entry’s date, which is the value of the first DateTime field named
 * as in {@link ENTRY_DATE_FIELD_NAMES}. A date/time is read in UTC, or in the browser’s time zone
 * with the `timezone` slug option set to `local`, while a date-only value is read as written.
 * @param {object} args Arguments.
 * @param {Field[]} [args.fields] Fields of the collection or collection file.
 * @param {() => FlattenedEntryContent | undefined} args.getContent Function returning the entry
 * content in the locale, which is only called if there is a date field.
 * @param {InternalLocaleCode} args.locale Default locale.
 * @returns {Record<string, string> | undefined} Date/time parts, or `undefined` if there is no such
 * field or it’s empty.
 */
export const getContentDateTimeParts = ({ fields = [], getContent, locale }) => {
  const dateFieldName = fields.find(
    (field) => isDateTimeField(field) && ENTRY_DATE_FIELD_NAMES.includes(field.name),
  )?.name;

  if (!dateFieldName) {
    return undefined;
  }

  return extractDateTime({
    dateFieldName,
    fields,
    content: getContent() ?? {},
    locale,
    inSlugTimeZone: true,
  });
};

/**
 * Fill the canonical slug template.
 * @param {object} args Arguments.
 * @param {string} args.template Canonical slug template, e.g. `{{slug}}`.
 * @param {string} args.slug Default locale’s entry slug.
 * @param {FillTemplateOptions} args.options Other options for {@link fillTemplate}.
 * @returns {string} Canonical slug.
 */
export const fillCanonicalSlug = ({ template, slug, options }) =>
  template === '{{slug}}' ? slug : fillTemplate(template, { ...options, currentSlug: slug });
