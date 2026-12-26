import { addMessage } from '$lib/services/config/parser/utils/validator';

/**
 * @import { ConfigParserCollectors, ConfigParserContext } from '$lib/types/private';
 * @import { EntryCollection } from '$lib/types/public';
 */

/**
 * Parse and validate the `pagination` option of an entry collection. Its type is checked against
 * the JSON schema, so only the rule the schema can’t express is checked here: `per_page` has to be
 * a positive integer.
 * @param {object} args Arguments.
 * @param {EntryCollection['pagination']} args.value Option value.
 * @param {ConfigParserContext} args.context Context, with the collection.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
export const parsePagination = ({ value, context, collectors }) => {
  const perPage = typeof value === 'object' ? value?.per_page : undefined;

  // A value of another type is reported against the JSON schema
  if (typeof perPage === 'number' && (!Number.isInteger(perPage) || perPage < 1)) {
    addMessage({ strKey: 'invalid_pagination_per_page', context, collectors });
  }
};
