import { isObject } from '@sveltia/utils/object';

import { checkName } from '$lib/services/config/parser/utils/validator';

/**
 * @import { ConfigParserCollectors, ConfigParserContext } from '$lib/types/private';
 */

/**
 * Go through a list of named items, such as collections, collection files, fields or variable
 * types, and parse each one with a valid name that is not duplicated. Names are checked with
 * `checkName()`, which reports the invalid ones. Anything but a list, and an item that isn’t an
 * object, has been reported against the JSON schema, so it’s skipped here.
 * @template {Record<string, any>} T
 * @template {ConfigParserContext} C
 * @param {object} args Arguments.
 * @param {unknown} args.items Items.
 * @param {string} args.strKeyBase I18n string key for the name messages. See `checkName()`.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 * @param {boolean} [args.skipDividers] Whether to skip the dividers in the list, which have no
 * name, as in the collection and collection file lists.
 * @param {(item: T) => C} getContext Function to get the context of an item,
 * which goes with the messages about its name and to the parser.
 * @param {(item: T, context: C) => void} parse Function to parse an item.
 */
export const forEachNamedItem = (
  { items, strKeyBase, collectors, skipDividers = false },
  getContext,
  parse,
) => {
  if (!Array.isArray(items)) {
    return;
  }

  /** @type {Record<string, number>} */
  const nameCounts = {};

  items.forEach((item, index) => {
    if (!isObject(item) || (skipDividers && 'divider' in item)) {
      return;
    }

    const context = getContext(/** @type {T} */ (item));
    const { name } = item;

    if (checkName({ name, index, nameCounts, strKeyBase, context, collectors })) {
      parse(/** @type {T} */ (item), context);
    }
  });
};
