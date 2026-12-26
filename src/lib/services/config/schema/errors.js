import { _ } from '@sveltia/i18n';
import { isObject } from '@sveltia/utils/object';

import {
  isReportedRemovedOption,
  REMOVED_I18N_STRUCTURE,
} from '$lib/services/config/parser/removed';
import { addMessage } from '$lib/services/config/parser/utils/validator';
import { decodeSegment, resolvePointer } from '$lib/services/config/schema/pointer';
import { getConditionShapeError } from '$lib/services/contents/fields/condition-shape';
import { formatDisjunction } from '$lib/services/contents/i18n';
import { RETIRED_STOCK_SERVICES } from '$lib/services/integrations/media-libraries/stock/retired';
import { isNumeric } from '$lib/services/utils/number';

/**
 * @import {
 * ConfigParserCollectors,
 * ConfigParserContext,
 * SchemaValidationError,
 * } from '$lib/types/private';
 * @import { CmsConfig } from '$lib/types/public';
 */

/**
 * Value types the schema uses, each with a localized name in `config.error.schema_value_type`.
 */
const VALUE_TYPES = ['string', 'number', 'integer', 'boolean', 'array', 'object', 'null'];

/**
 * Regular expression matching a JSON pointer into a field’s `condition` option, capturing the
 * pointer to the option. The segment before it has to lead to a field, as `condition` can also be a
 * name, such as that of a fieldset.
 */
const CONDITION_PATH_REGEX =
  /^(.*\/(?:fields\/\d+|field|fieldsets\/[^/]+\/\d+)\/condition)(?:\/|$)/;

/**
 * Regular expression matching a JSON pointer to an item of the `providers` option for stock photos.
 */
const STOCK_PROVIDER_PATH_REGEX = /\/providers\/\d+$/;

/**
 * Format a value the configuration is expected to hold. An empty string is written as a pair of
 * quotes, which is easier to read than the nothing it would otherwise render as.
 * @param {any} value Value to format.
 * @returns {string} Quoted value.
 */
const formatValue = (value) =>
  `\`${typeof value === 'string' && value ? value : JSON.stringify(value)}\``;

/**
 * Get the localized name of a value type.
 * @param {string} type Type name from the schema.
 * @returns {string} Localized name, such as `a string`.
 */
const formatType = (type) => _(`config.error.schema_value_type.${type}`);

/**
 * Join the segments of an option path, writing array indexes in brackets.
 * @param {string[]} segments Segments to join.
 * @returns {string} Option path, such as `view_filters[0].pattern`.
 */
const formatOption = (segments) =>
  segments.reduce((path, segment) => {
    // A fieldset can have a number as its name
    if (isNumeric(segment) && path !== 'fieldsets') {
      return `${path}[${segment}]`;
    }

    return path ? `${path}.${segment}` : segment;
  }, '');

/**
 * Extend a field key path with the name of one of its sub-fields, following the same convention as
 * the configuration parser: sub-fields of a List field are addressed with a wildcard.
 * @param {string} keyPath Key path of the parent field, which is empty at the collection level.
 * @param {any} parent Parent field configuration.
 * @param {string} name Sub-field name.
 * @returns {string} Extended key path.
 */
const appendFieldName = (keyPath, parent, name) => {
  const base = parent?.widget === 'list' ? `${keyPath}.*` : keyPath;

  return base ? `${base}.${name}` : name;
};

/**
 * Check whether a field or variable type has a name to locate an error with. One without a name,
 * such as a fieldset include, is located by its position instead, e.g. `fields[2].include`.
 * @param {any} item Field or variable type.
 * @returns {boolean} Result.
 */
const isNamed = (item) => isObject(item) && typeof item.name === 'string' && !!item.name;

/**
 * Work out which part of the configuration a JSON pointer refers to, so that the problem can be
 * reported the same way as the ones the configuration parser finds: located by collection, file and
 * field, with the remaining path naming the offending option.
 * @param {CmsConfig} config Raw CMS configuration.
 * @param {string} instancePath JSON pointer, such as `/collections/0/fields/2/widget`.
 * @returns {{ context: ConfigParserContext, option: string[] }} Parser context and the segments of
 * the option path relative to the located item.
 */
export const locateError = (config, instancePath) => {
  const segments = instancePath.split('/').slice(1).map(decodeSegment);
  /** @type {ConfigParserContext} */
  const context = {};
  /** @type {string[]} */
  const option = [];
  /** @type {any} */
  let node = config;
  let keyPath = '';
  let index = 0;
  // Walk the structural part of the pointer; everything from the first unrecognized segment on
  // names an option
  let structural = true;

  while (index < segments.length && structural) {
    const key = segments[index];
    const next = segments[index + 1];
    const item = next !== undefined && isNumeric(next) ? node?.[key]?.[next] : undefined;

    if (isObject(item) && node === config && key === 'collection_groups') {
      // A collection or singleton in a collection group is located like one at the root
      const [listKey, position] = segments.slice(index + 2, index + 4);
      const member = isNumeric(position ?? '') ? item[listKey]?.[position] : undefined;

      if (isObject(member) && (listKey === 'collections' || listKey === 'singletons')) {
        context[listKey === 'collections' ? 'collection' : 'collectionFile'] = /** @type {any} */ (
          member
        );
        node = member;
        index += 4;
      } else {
        structural = false;
      }
    } else if (
      isObject(item) &&
      node === config &&
      (key === 'collections' || key === 'singletons')
    ) {
      // A singleton is a file that doesn’t belong to a collection
      context[key === 'collections' ? 'collection' : 'collectionFile'] = /** @type {any} */ (item);
      node = item;
      index += 2;
    } else if (isObject(item) && key === 'files' && context.collection) {
      context.collectionFile = /** @type {any} */ (item);
      node = item;
      index += 2;
    } else if (isNamed(item) && key === 'fields') {
      keyPath = appendFieldName(keyPath, node, item.name);
      node = item;
      index += 2;
    } else if (isNamed(item) && key === 'types') {
      keyPath = `${keyPath}${node?.widget === 'list' ? '.*' : ''}<${item.name}>`;
      node = item;
      index += 2;
    } else if (key === 'field' && isNamed(node?.field)) {
      keyPath = appendFieldName(keyPath, node, node.field.name);
      node = node.field;
      index += 1;
    } else {
      structural = false;
    }
  }

  option.push(...segments.slice(index));

  if (keyPath) {
    context.typedKeyPath = keyPath;
  }

  return { context, option };
};

/**
 * Describe a single schema violation.
 * @param {SchemaValidationError} error Validation error.
 * @param {string} option Option path the error applies to.
 * @returns {{ strKey: string, values: Record<string, string> }} I18n string key and values.
 */
const describeError = ({ keyword, params }, option) => {
  if (keyword === 'enum') {
    return {
      strKey: 'schema_invalid_enum',
      values: { option, values: formatDisjunction(params.allowedValues.map(formatValue)) },
    };
  }

  if (keyword === 'const') {
    return params.allowedValue === ''
      ? { strKey: 'schema_invalid_empty_value', values: { option } }
      : { strKey: 'schema_invalid_const', values: { option, value: String(params.allowedValue) } };
  }

  if (keyword === 'minItems' || keyword === 'maxItems') {
    return { strKey: 'schema_invalid_item_count', values: { option, count: String(params.limit) } };
  }

  return { strKey: 'schema_invalid_value', values: { option } };
};

/**
 * Check whether a violation is within a `condition` option whose mistake the configuration parser
 * reports with a message of its own, which names the fix better than the branches of the union the
 * schema describes can.
 * @param {CmsConfig} config Raw CMS configuration.
 * @param {string} instancePath JSON pointer of the violation.
 * @returns {boolean} Result.
 */
const isReportedConditionError = (config, instancePath) => {
  const [, path] = instancePath.match(CONDITION_PATH_REGEX) ?? [];

  return !!path && !!getConditionShapeError(resolvePointer(config, path))?.strKey;
};

/**
 * Report a violation as a warning if it’s a stock photo provider the CMS no longer supports.
 * @param {object} args Arguments.
 * @param {CmsConfig} args.config Raw CMS configuration.
 * @param {string} args.path JSON pointer of the violation.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 * @returns {boolean} Whether the violation has been reported.
 */
const reportRetiredProvider = ({ config, path, collectors }) => {
  const name = STOCK_PROVIDER_PATH_REGEX.test(path)
    ? RETIRED_STOCK_SERVICES.get(resolvePointer(config, path))
    : undefined;

  if (!name) {
    return false;
  }

  const { context, option } = locateError(config, path);

  addMessage({
    type: 'warning',
    strKey: 'retired_stock_provider',
    values: { name, option: formatOption(option) },
    context,
    collectors,
  });

  return true;
};

/**
 * Turn the validator’s output into configuration errors.
 *
 * The validator reports one error for every constraint the configuration failed, which includes the
 * branches of a union it was never meant to match and every object enclosing the actual mistake. To
 * keep the report readable, the branch selections the adapted schema introduces are dropped, only
 * the innermost location is kept, and the alternatives of a union are merged into a single message.
 *
 * An unknown property is reported as a warning rather than an error, because a configuration
 * written for another CMS, or for a newer version of Sveltia CMS, carries options that are simply
 * ignored. It’s reported on its own, before the rest, so that it survives the grouping below: the
 * object holding it may well have another, unrelated problem deeper inside.
 *
 * A stock photo provider the CMS no longer supports is a warning as well, so that dropping one
 * doesn’t keep the users of a site listing it out of the CMS.
 *
 * An option or i18n structure removed in Sveltia CMS 5.0 is left out where the configuration
 * parser reports it with an error of its own that names the replacement.
 * @param {object} args Arguments.
 * @param {CmsConfig} args.config Raw CMS configuration.
 * @param {SchemaValidationError[]} args.errors Validation errors.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
export const reportSchemaErrors = ({ config, errors: allErrors, collectors }) => {
  const errors = allErrors.filter(
    ({ instancePath }) => !isReportedConditionError(config, instancePath),
  );

  errors
    .filter(
      ({ keyword, instancePath, params }) =>
        keyword === 'additionalProperties' &&
        !isReportedRemovedOption(params.additionalProperty, instancePath),
    )
    .forEach(({ instancePath, params }) => {
      const { context, option } = locateError(config, instancePath);

      addMessage({
        type: 'warning',
        strKey: 'schema_unknown_option',
        values: { option: formatOption([...option, params.additionalProperty]) },
        context,
        collectors,
      });
    });

  // `if` errors only say which branch of a union was selected, which is never the problem
  const relevant = errors.filter(
    ({ keyword }) => keyword !== 'if' && keyword !== 'additionalProperties',
  );

  const paths = [...new Set(relevant.map(({ instancePath }) => instancePath))];
  // Anything wrong inside an object also fails the object itself, and the enclosing report is
  // always the vaguer of the two
  const innermost = paths.filter((path) => !paths.some((other) => other.startsWith(`${path}/`)));

  innermost.forEach((path) => {
    // Still counted above, so the object holding the removed structure isn’t reported instead
    if (path.endsWith('/structure') && resolvePointer(config, path) === REMOVED_I18N_STRUCTURE) {
      return;
    }

    if (reportRetiredProvider({ config, path, collectors })) {
      return;
    }

    const { context, option } = locateError(config, path);
    const group = relevant.filter(({ instancePath }) => instancePath === path);
    const hasAlternatives = group.some(({ keyword }) => keyword === 'anyOf');

    const missing = group
      .filter(({ keyword }) => keyword === 'required')
      .map(({ params }) => formatOption([...option, params.missingProperty]));

    const others = group.filter(({ keyword }) => keyword !== 'required' && keyword !== 'anyOf');

    // A value that fails several type constraints belongs to a union that couldn’t be reduced to a
    // single branch, so the types it may take are reported together
    const types = [
      ...new Set(
        others
          .filter(({ keyword, params }) => keyword === 'type' && VALUE_TYPES.includes(params.type))
          .map(({ params }) => /** @type {string} */ (params.type)),
      ),
    ];

    // Several missing properties across the branches of a union mean any one of them will do
    if (missing.length > 1 && hasAlternatives) {
      addMessage({
        strKey: 'schema_missing_one_of',
        values: { options: formatDisjunction([...new Set(missing)].map(formatValue)) },
        context,
        collectors,
      });
    } else {
      [...new Set(missing)].forEach((name) => {
        addMessage({
          strKey: 'schema_missing_option',
          values: { option: name },
          context,
          collectors,
        });
      });
    }

    if (types.length) {
      addMessage({
        strKey: 'schema_invalid_type',
        values: { option: formatOption(option), type: formatDisjunction(types.map(formatType)) },
        context,
        collectors,
      });
    }

    others
      .filter(({ keyword, params }) => !(keyword === 'type' && VALUE_TYPES.includes(params.type)))
      .forEach((error) => {
        addMessage({ ...describeError(error, formatOption(option)), context, collectors });
      });

    // A union that failed without any usable detail still needs to be reported
    if (!missing.length && !others.length) {
      addMessage({
        strKey: 'schema_invalid_value',
        values: { option: formatOption(option) },
        context,
        collectors,
      });
    }
  });
};
