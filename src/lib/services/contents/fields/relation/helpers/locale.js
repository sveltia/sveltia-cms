import {
  getRelationTargets,
  isRelationTarget,
} from '$lib/services/contents/fields/relation/helpers/targets';

/**
 * @import { InternalLocaleCode } from '$lib/types/private';
 * @import { Field, RelationField } from '$lib/types/public';
 */

/**
 * Localize a field value copied from another locale. This supports a special case for the Relation
 * field: if the `value_field` option is something like `{{locale}}/{{slug}}`, the stored value is
 * prefixed with a locale code, which has to be replaced with the target locale. With the
 * `collections` option, the locale can also follow the collection name, as in
 * `{{collection}}/{{locale}}/{{slug}}`. Any other value is returned as is.
 * @param {object} args Arguments.
 * @param {Field} args.fieldConfig Field configuration.
 * @param {any} args.value Value copied from the source locale.
 * @param {InternalLocaleCode} args.sourceLocale Source locale.
 * @param {InternalLocaleCode} args.targetLocale Target locale.
 * @returns {any} Localized value.
 */
export const getLocalizedRelationValue = ({ fieldConfig, value, sourceLocale, targetLocale }) => {
  if (typeof value !== 'string') {
    return value;
  }

  // Check the option rather than the widget: the Relation editor renders its options with the
  // Select editor, passing on its own configuration with the `widget` changed to `select`
  const prefix = getRelationTargets(/** @type {RelationField} */ (fieldConfig))
    .flatMap((target) => {
      const { collection, value_field: valueField } = target;

      if (typeof valueField !== 'string') {
        return [];
      }

      if (valueField.startsWith('{{locale}}/')) {
        return [''];
      }

      return isRelationTarget(target) && valueField.startsWith('{{collection}}/{{locale}}/')
        ? [`${collection}/`]
        : [];
    })
    .find((_prefix) => value.startsWith(`${_prefix}${sourceLocale}/`));

  if (prefix === undefined) {
    return value;
  }

  return `${prefix}${targetLocale}/${value.slice(prefix.length + sourceLocale.length + 1)}`;
};
