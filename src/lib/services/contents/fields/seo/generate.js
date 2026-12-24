import { getIdentifierFieldName } from '$lib/services/contents/collection/identifier';
import { updateFieldValue } from '$lib/services/contents/draft/update';
import { RICH_TEXT_FIELD_TYPES } from '$lib/services/contents/fields';
import { getValueWithLocaleFallback } from '$lib/services/contents/fields/seo/fallback';
import { isLengthRange } from '$lib/services/contents/fields/seo/length';
import { getPlainText } from '$lib/services/utils/string';

/**
 * @import {
 * EntryDraft,
 * InternalLocaleCode,
 * SeoPropertyField,
 * } from '$lib/types/private';
 * @import { Field, FieldKeyPath } from '$lib/types/public';
 * @import { SeoGenerationRequest } from '$lib/services/integrations/ai/seo-generation';
 */

/**
 * Name of the field holding the body of an entry, which is preferred to any other field with
 * Markdown, if it’s filled in.
 */
const BODY_FIELD_NAME = 'body';

/**
 * Get the text of a top-level field of the entry in a locale.
 * @param {EntryDraft} draft Entry draft.
 * @param {InternalLocaleCode} locale Locale.
 * @param {FieldKeyPath} keyPath Key path of the field.
 * @returns {string} Text, which is empty if there’s none.
 */
const getFieldText = (draft, locale, keyPath) => {
  const value = getValueWithLocaleFallback(draft, locale, keyPath);

  return typeof value === 'string' ? value.trim() : getPlainText(value);
};

/**
 * Get what an AI model writes the title and description from: the entry’s title, which is the
 * value of the field the collection’s `identifier_field` option gives, and its body, which is the
 * `body` field or any other Markdown or RichText field, as long as it’s filled in. Nothing else is
 * ever sent.
 * @param {object} args Arguments.
 * @param {EntryDraft | null | undefined} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale to write in.
 * @returns {Pick<SeoGenerationRequest, 'title' | 'body'> | undefined} Title and body, or
 * `undefined` if either is missing or empty, so there’s nothing to send.
 */
export const getSeoGenerationSource = ({ draft, locale }) => {
  if (!draft) {
    return undefined;
  }

  const { fields } = draft;

  const titleName = getIdentifierFieldName(
    /** @type {{ identifier_field?: string }} */ (draft.collection),
  );

  const titleField = fields.find(
    ({ name, widget }) => name === titleName && widget !== 'hidden' && widget !== 'seo',
  );

  const title = titleField ? getPlainText(getFieldText(draft, locale, titleField.name)) : '';

  if (!title) {
    return undefined;
  }

  /** @type {Field[]} */
  const bodyFields = fields
    .filter(({ widget }) => RICH_TEXT_FIELD_TYPES.includes(widget ?? 'string'))
    .sort((a, b) => Number(b.name === BODY_FIELD_NAME) - Number(a.name === BODY_FIELD_NAME));

  const body = bodyFields.map(({ name }) => getFieldText(draft, locale, name)).find(Boolean);

  return body ? { title, body } : undefined;
};

/**
 * Get what’s requested from an AI model for a property.
 * @param {SeoPropertyField} fieldConfig Subfield holding the property.
 * @param {InternalLocaleCode} locale Locale being edited.
 * @param {Pick<SeoGenerationRequest, 'title' | 'body'>} source Title and body.
 * @returns {SeoGenerationRequest} Request.
 */
export const getSeoGenerationRequest = ({ _seoProperty: property, length }, locale, source) => ({
  property: /** @type {'title' | 'description'} */ (property),
  locale,
  ...source,
  ...(isLengthRange(length) ? { length } : {}),
});

/**
 * Write a generated text to the draft.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale being edited.
 * @param {FieldKeyPath} args.keyPath Key path of the property.
 * @param {Field} args.fieldConfig Subfield holding the property.
 * @param {string} args.text Generated text.
 */
export const applyGeneratedSeoText = ({ draft, locale, keyPath, fieldConfig, text }) => {
  updateFieldValue({
    draft,
    valueStoreKey: 'currentValues',
    locale,
    keyPath,
    i18n: fieldConfig.i18n,
    value: text,
  });
};
