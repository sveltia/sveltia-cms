import { isObject } from '@sveltia/utils/object';

import { addMessage } from '$lib/services/config/parser/utils/validator';
import { getSeoItemProperty, isOrdinaryField } from '$lib/services/config/seo-fields';
import { isLengthRange } from '$lib/services/contents/fields/seo/length';
import {
  AI_SEO_PROPERTY_NAMES,
  isExpandedSeoField,
} from '$lib/services/contents/fields/seo/properties';

/**
 * @import { FieldParserArgs } from '$lib/types/private';
 */

/**
 * Check the `fields` option of an SEO field, which has been expanded into an Object field by now.
 * Any other field is skipped. An unknown property given as a string, and an item of another type,
 * are reported against the JSON schema, and a duplicate name along with the subfields.
 * @param {FieldParserArgs} args Arguments.
 */
export const checkSeoProperties = ({ config, context, collectors }) => {
  if (!isExpandedSeoField(config)) {
    return;
  }

  /** @type {Set<string>} */
  const properties = new Set();

  /**
   * Report an error.
   * @param {string} strKey Key of the message.
   * @param {string} name Name of the property.
   */
  const addError = (strKey, name) => {
    addMessage({ strKey, values: { name }, context, collectors });
  };

  config._seoFields.forEach((/** @type {unknown} */ item) => {
    // Checked along with the subfields
    if (isOrdinaryField(item)) {
      return;
    }

    const options = /** @type {Record<string, unknown>} */ (isObject(item) ? item : {});
    const property = getSeoItemProperty(item);

    if (!property) {
      // A missing name is reported against the JSON schema, and so is an unknown `property`
      if (options.property === undefined && typeof options.name === 'string') {
        addError('seo_unknown_property', options.name);
      }

      return;
    }

    if (properties.has(property)) {
      addError('seo_duplicate_property', property);
    }

    properties.add(property);

    if (options.use_ai === true && !AI_SEO_PROPERTY_NAMES.includes(property)) {
      addMessage({
        type: 'warning',
        strKey: 'seo_ai_unsupported_property',
        values: { name: property },
        context,
        collectors,
      });
    }

    if (Array.isArray(options.length) && !isLengthRange(options.length)) {
      addError('seo_invalid_length', property);
    }
  });
};
