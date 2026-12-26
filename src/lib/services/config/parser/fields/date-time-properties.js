import { isObject } from '@sveltia/utils/object';

import { getDateTimeItemProperty } from '$lib/services/config/date-time-fields';
import { validateTimeZone } from '$lib/services/config/parser/fields/datetime';
import { addMessage } from '$lib/services/config/parser/utils/validator';
import { isExpandedDateTimeField } from '$lib/services/contents/fields/date-time/properties';

/**
 * @import { FieldParserArgs } from '$lib/types/private';
 */

/**
 * Check the time zone names in the `options` option of a time zone property. A value of another
 * type is reported against the JSON schema.
 * @param {Record<string, unknown>} item Item of the `fields` option.
 * @param {FieldParserArgs} args Arguments.
 */
const checkTimeZoneOptions = ({ options }, { context, collectors }) => {
  if (!Array.isArray(options)) {
    return;
  }

  options.forEach((timeZone) => {
    if (typeof timeZone === 'string' && !validateTimeZone(timeZone)) {
      addMessage({ strKey: 'invalid_timezone', values: { timeZone }, context, collectors });
    }
  });
};

/**
 * Check the `fields` option of a DateTime field. The field has been expanded into an Object field
 * by now. Any other field is skipped. An unknown property given as a string, and an item of another
 * type, are reported against the JSON schema, and a duplicate name along with the subfields.
 * @param {FieldParserArgs} args Arguments.
 */
export const checkDateTimeProperties = (args) => {
  const { config, context, collectors } = args;

  if (!isExpandedDateTimeField(config)) {
    return;
  }

  /** @type {Set<string>} */
  const properties = new Set();

  config._dateTimeFields.forEach((/** @type {unknown} */ item) => {
    const property = getDateTimeItemProperty(item);
    const options = /** @type {Record<string, unknown>} */ (isObject(item) ? item : {});

    if (!property) {
      // A missing name is reported against the JSON schema, and so is an unknown `property`
      if (options.property === undefined && typeof options.name === 'string') {
        addMessage({
          strKey: 'date_time_unknown_property',
          values: { name: options.name },
          context,
          collectors,
        });
      }

      return;
    }

    if (properties.has(property)) {
      addMessage({
        strKey: 'date_time_duplicate_property',
        values: { name: property },
        context,
        collectors,
      });
    }

    properties.add(property);

    if (property === 'timezone') {
      checkTimeZoneOptions(options, args);
    }
  });

  if (!properties.has('datetime')) {
    addMessage({ strKey: 'date_time_missing_datetime', context, collectors });
  }

  // The option stays with the expanded field, where nothing acts on it
  if (/** @type {Record<string, any>} */ (config).auto_now) {
    addMessage({ strKey: 'date_time_auto_now_unsupported', context, collectors });
  }
};
