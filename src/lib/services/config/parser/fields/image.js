import { isObject } from '@sveltia/utils/object';

import { getItemProperty } from '$lib/services/config/image-fields';
import { checkMultipleDefault } from '$lib/services/config/parser/utils/defaults';
import { addMessage } from '$lib/services/config/parser/utils/validator';
import {
  AI_IMAGE_PROPERTY_NAMES,
  isExpandedImageField,
} from '$lib/services/contents/fields/image/properties';

/**
 * @import { FieldParserArgs } from '$lib/types/private';
 * @import { ListField } from '$lib/types/public';
 */

/**
 * Check a list of image properties: the `fields` option of the Image field, or the `image_fields`
 * option of the RichText and Markdown fields. An unknown property given as a string, and an item of
 * another type, are reported against the JSON schema.
 * @param {object} args Arguments.
 * @param {unknown[]} args.items Option value.
 * @param {string} args.option Option name.
 * @param {(item: unknown) => string | undefined} args.getProperty Function to get the property an
 * item refers to, or `undefined` if there’s no such property.
 * @param {FieldParserArgs['context']} args.context Context.
 * @param {FieldParserArgs['collectors']} args.collectors Collectors.
 */
export const checkPropertyList = ({ items, option, getProperty, context, collectors }) => {
  /** @type {Set<string>} */
  const properties = new Set();

  items.forEach((item) => {
    const property = getProperty(item);

    if (!property) {
      const { property: givenProperty, name } = /** @type {Record<string, unknown>} */ (
        isObject(item) ? item : {}
      );

      // A missing name is reported against the JSON schema, and so is an unknown `property`
      if (givenProperty === undefined && typeof name === 'string') {
        addMessage({
          strKey: 'image_unknown_property',
          values: { option, name },
          context,
          collectors,
        });
      }

      return;
    }

    if (properties.has(property)) {
      addMessage({
        strKey: 'image_duplicate_property',
        values: { option, name: property },
        context,
        collectors,
      });
    }

    properties.add(property);

    if (
      isObject(item) &&
      /** @type {Record<string, unknown>} */ (item).use_ai === true &&
      !(/** @type {string[]} */ (AI_IMAGE_PROPERTY_NAMES).includes(property))
    ) {
      addMessage({
        type: 'warning',
        strKey: 'image_ai_unsupported_property',
        values: { name: property },
        context,
        collectors,
      });
    }
  });

  if (!properties.has('src')) {
    addMessage({ strKey: 'image_missing_src', values: { option }, context, collectors });
  }
};

/**
 * Check the `fields` option of an Image field, and the shape of its `default` option. The field has
 * been expanded into an Object or List field by now. Any other field is skipped. An unknown
 * property given as a string, and an item of another type, are reported against the JSON schema,
 * and a duplicate name along with the subfields.
 * @param {FieldParserArgs} args Arguments.
 */
export const checkImageProperties = ({ config, context, collectors }) => {
  if (!isExpandedImageField(config)) {
    return;
  }

  checkPropertyList({
    items: config._imageFields,
    option: 'fields',
    getProperty: getItemProperty,
    context,
    collectors,
  });

  // The default has been converted for the expanded field, but a list is still a list
  checkMultipleDefault({
    defaultValue: /** @type {ListField} */ (config).default,
    multiple: config.widget === 'list',
    context,
    collectors,
  });
};
