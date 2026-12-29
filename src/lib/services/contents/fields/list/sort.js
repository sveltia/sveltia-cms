/**
 * Work out the order of the items of a List field with the `sort_by` option.
 */

import { isObject } from '@sveltia/utils/object';

import { stripFieldTagPrefix } from '$lib/services/common/template/utils';
import { getSubFields } from '$lib/services/config/parser/utils/fields';
import { getDate } from '$lib/services/contents/fields/date-time/parse';
import {
  getDateTimeSubFields,
  isExpandedDateTimeField,
} from '$lib/services/contents/fields/date-time/properties';
import { resolveDateTimeFieldConfig } from '$lib/services/contents/fields/date-time/zoned';
import { getCanonicalLocale } from '$lib/services/contents/i18n';
import { getOrCreate } from '$lib/services/utils/cache';
import { isNumeric } from '$lib/services/utils/number';

/**
 * @import { InternalLocaleCode } from '$lib/types/private';
 * @import { DateTimeField, Field, ListField, ListFieldSortOptions } from '$lib/types/public';
 */

/**
 * Locale used to compare text when i18n is disabled, or the content locale isn’t supported, so the
 * order doesn’t depend on the browser’s language.
 */
const FALLBACK_LOCALE = 'en-US';
/**
 * Cache of {@link Intl.Collator} instances, keyed by content locale.
 * @type {Map<InternalLocaleCode, Intl.Collator>}
 */
const collatorCache = new Map();

/**
 * Get the collator for a content locale.
 * @param {InternalLocaleCode} locale Locale.
 * @returns {Intl.Collator} Collator.
 */
const getCollator = (locale) =>
  getOrCreate(
    collatorCache,
    locale,
    () =>
      new Intl.Collator([getCanonicalLocale(locale) ?? FALLBACK_LOCALE, FALLBACK_LOCALE], {
        numeric: true,
        sensitivity: 'base',
      }),
  );

/**
 * Get the subfields of a field as they apply to a value, which tells the variable type.
 * @param {any} fieldConfig Field configuration.
 * @param {any} value Value of the field, or a list item.
 * @returns {Field[] | undefined} Subfields.
 */
const getValueFields = (fieldConfig, value) => {
  const { types, typeKey = 'type' } = fieldConfig;

  return types
    ? types.find((/** @type {any} */ type) => type.name === value?.[typeKey])?.fields
    : getSubFields(fieldConfig);
};

/**
 * Get what a list item is sorted by, along with the configuration of the field holding it.
 * @param {ListField} fieldConfig List field configuration.
 * @param {any} item List item.
 * @returns {{ value: any, field: any }} Value and field. The field can be `undefined`.
 */
const getSortTarget = (fieldConfig, item) => {
  const { field: subField } = /** @type {{ field?: Field }} */ (fieldConfig);

  const { field: keyPath } = /** @type {ListFieldSortOptions} */ (
    /** @type {any} */ (fieldConfig).sort_by
  );

  /** @type {any} */
  let field = subField;
  let value = item;
  /**
   * Object holding the value, which has the time zone of a date, if any.
   * @type {any}
   */
  let owner;

  // A list without subfields, or with a single one, is sorted by its items
  if (keyPath) {
    /** @type {any} */
    let parent = fieldConfig;

    stripFieldTagPrefix(keyPath)
      .split('.')
      // `*` stands for the item itself, and an explicit variable type, e.g. `author<person>`, isn’t
      // part of the subfield name
      .filter((segment) => segment !== '*')
      .map((segment) => segment.replace(/<[^>]+>$/, ''))
      .forEach((segment) => {
        if (isNumeric(segment)) {
          value = value?.[Number(segment)];

          return;
        }

        field = getValueFields(parent, value)?.find(({ name }) => name === segment);
        parent = field ?? {};
        owner = value;
        value = value?.[segment];
      });
  }

  // A DateTime field with the `fields` option holds an object with the date in it
  if (isExpandedDateTimeField(field)) {
    const { dateTimeField } = getDateTimeSubFields(field);

    field = dateTimeField;
    owner = value;
    value = value?.[dateTimeField.name];
  }

  return {
    value,
    field: resolveDateTimeFieldConfig({
      fieldConfig: field,
      keyPath: field?.name,
      valueMap: owner ?? {},
    }),
  };
};

/**
 * Get the value to compare for a list item: a number for a number, boolean or date, a string for
 * anything else, or `undefined` if there’s nothing to compare.
 * @param {object} args Arguments.
 * @param {ListField} args.fieldConfig List field configuration.
 * @param {any} args.item List item.
 * @param {InternalLocaleCode} args.locale Locale of the content.
 * @returns {number | string | undefined} Value.
 */
const getSortKey = ({ fieldConfig, item, locale }) => {
  const { value, field } = getSortTarget(fieldConfig, item);

  if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) {
    return undefined;
  }

  if (field?.widget === 'datetime') {
    return getDate(value, /** @type {DateTimeField} */ (field), locale)?.getTime();
  }

  // A Number field can store its value as a string
  if (field?.widget === 'number' || typeof value === 'number' || typeof value === 'boolean') {
    const number = Number(value);

    return Number.isNaN(number) || isObject(value) ? undefined : number;
  }

  return typeof value === 'string' ? value : undefined;
};

/**
 * Get the order the items of a List field with the `sort_by` option are to be in. Items with an
 * empty, missing or unreadable value go last in either direction, and items with the same value
 * keep their order, so sorting a sorted list changes nothing.
 * @param {object} args Arguments.
 * @param {ListField} args.fieldConfig List field configuration.
 * @param {any[]} args.items List items.
 * @param {InternalLocaleCode} args.locale Locale of the content, which text is compared in.
 * @returns {number[] | undefined} Current indexes of the items in the new order, or `undefined` if
 * the list isn’t sorted by the option, or is in order already.
 */
export const getSortedOrder = ({ fieldConfig, items, locale }) => {
  const { sort_by: sortBy } = /** @type {{ sort_by?: ListFieldSortOptions }} */ (fieldConfig);

  if (!isObject(sortBy) || items.length < 2) {
    return undefined;
  }

  const sign = sortBy.direction === 'descending' ? -1 : 1;
  const collator = getCollator(locale);
  const keys = Array.from(items, (item) => getSortKey({ fieldConfig, item, locale }));

  const order = [...keys.keys()].sort((indexA, indexB) => {
    const a = keys[indexA];
    const b = keys[indexB];

    if (a === undefined || b === undefined) {
      return Number(a === undefined) - Number(b === undefined);
    }

    if (typeof a === 'string') {
      return sign * (typeof b === 'string' ? collator.compare(a, b) : 1);
    }

    return sign * (typeof b === 'number' ? a - b : -1);
  });

  return order.every((index, position) => index === position) ? undefined : order;
};
