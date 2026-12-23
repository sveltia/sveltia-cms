import { isAutoNowField } from '$lib/services/contents/fields/date-time/auto-now';

/**
 * @import { Field } from '$lib/types/public';
 */

/**
 * Field types whose value isn’t entered by the user.
 */
const AUTO_FILLED_FIELD_TYPES = ['compute', 'hidden', 'uuid'];

/**
 * Check whether the value of a field is filled in by the CMS or the configuration rather than
 * entered by the user, so the field can’t be left unset.
 * @param {Field} fieldConfig Field configuration.
 * @returns {boolean} Result.
 */
export const isAutoFilledField = (fieldConfig) =>
  AUTO_FILLED_FIELD_TYPES.includes(fieldConfig.widget ?? 'string') ||
  isAutoNowField(fieldConfig) ||
  !!(/** @type {{ auto_increment?: unknown }} */ (fieldConfig).auto_increment);
