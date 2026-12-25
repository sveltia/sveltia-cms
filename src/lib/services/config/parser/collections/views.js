import { isObject } from '@sveltia/utils/object';

import { SUMMARY_SPECIAL_TAGS } from '$lib/services/config/parser/collections/templates';
import {
  findFields,
  getCanonicalSlugKey,
  hasField,
  isNonFieldSortKey,
} from '$lib/services/config/parser/utils/fields';
import { checkFieldReferences } from '$lib/services/config/parser/utils/references';
import { addMessage, checkName } from '$lib/services/config/parser/utils/validator';
import { getOrderFieldKey } from '$lib/services/contents/collection/entries/reorder/config';
import {
  hasDefaultSort,
  parseCustomSortableFields,
  parseViewOptions,
} from '$lib/services/contents/collection/view/options';
import {
  getConfiguredTableColumns,
  LOCALES_KEY,
  METADATA_KEYS,
  SUMMARY_COLUMN_KEY,
} from '$lib/services/contents/collection/view/table-keys';
import { isTemplateKey } from '$lib/services/contents/collection/view/template-keys';
import {
  isValueFilter,
  isValueFilterField,
} from '$lib/services/contents/collection/view/value-filter-options';
import { isNumeric } from '$lib/services/utils/number';

/**
 * @import { ConfigParserCollectors } from '$lib/types/private';
 * @import {
 * CmsConfig,
 * EntryCollection,
 * Field,
 * ViewFilter,
 * ViewFilters,
 * ViewGroup,
 * ViewGroups,
 * } from '$lib/types/public';
 */

/**
 * Check if a key path points to a single value of an entry, which a value filter needs. That’s not
 * the case if it has a wildcard, or goes through a List field without an item index, e.g.
 * `authors.name`, or through a field with variable types, whose subfields depend on the entry.
 * @param {Field[]} fields Collection fields.
 * @param {string} keyPath Field key path.
 * @returns {boolean} Result.
 */
const isSingleValuePath = (fields, keyPath) => {
  const segments = keyPath.split('.');

  if (segments.includes('*')) {
    return false;
  }

  return segments.slice(1).every((segment, index) => {
    const parents = findFields(fields, segments.slice(0, index + 1).join('.'));
    const hasIndex = isNumeric(segment) || isNumeric(segments[index]);

    return parents.every((field) => !('types' in field) && (hasIndex || field.widget !== 'list'));
  });
};

/**
 * Check the fields that a template key, e.g. `{{dirname}}/{{filename}}`, refers to. It can use the
 * same tags as a `summary` template.
 * @param {object} args Arguments.
 * @param {string} args.option Name of the option the key is given in.
 * @param {string} args.key Template key.
 * @param {Field[]} args.fields Collection fields.
 * @param {object} args.context Context.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
const checkTemplateKey = ({ option, key, fields, context, collectors }) => {
  checkFieldReferences({
    option,
    template: key,
    specialTags: SUMMARY_SPECIAL_TAGS,
    allowReferences: true,
    fields,
    context,
    collectors,
  });
};

/**
 * Validate the name and field key path of each option in the `view_groups` or `view_filters`
 * option.
 * @param {object} args Arguments.
 * @param {ViewGroup[] | ViewGroups | ViewFilter[] | ViewFilters | undefined} args.config Raw
 * configuration value.
 * @param {(ViewGroup | ViewFilter)[]} args.options Parsed view group or filter options.
 * @param {Field[]} args.fields Collection fields.
 * @param {string[]} args.specialKeys Keys that are resolved without a field definition.
 * @param {'view_group' | 'view_filter'} args.optionType Option type, used for message keys.
 * @param {object} args.context Context.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
const checkNamedViewOptions = ({
  config,
  options,
  fields,
  specialKeys,
  optionType,
  context,
  collectors,
}) => {
  // A `name` is required in the object (Static CMS) format, where an option is referenced by name
  // from the `default` option, as well as the `reorder` option in the case of a group. It’s
  // optional in the array (Netlify/Decap CMS) format, but must still be unique when provided
  const isNameRequired = isObject(config);
  /** @type {Record<string, number>} */
  const nameCounts = {};

  options.forEach((option, index) => {
    const { name, label, field: key } = isObject(option) ? option : {};
    const isValue = optionType === 'view_filter' && isValueFilter(option);
    const count = String(index + 1);

    checkName({
      name,
      index,
      nameCounts,
      strKeyBase: `${optionType}_name`,
      context,
      collectors,
      required: isNameRequired,
    });

    // A value filter takes its label from the field if it has none, but a fixed filter has nothing
    // to take it from. The schema can’t require the option only for one of them
    if (optionType === 'view_filter' && isObject(option) && !isValue && label === undefined) {
      addMessage({
        strKey: 'missing_view_filter_label',
        values: { count },
        context,
        collectors,
      });
    }

    // A missing field is not validated here, as it just disables grouping or filtering
    if (typeof key !== 'string' || !key) {
      return;
    }

    // A template has no field to collect the choices of a value filter from
    if (isTemplateKey(key)) {
      if (isValue) {
        addMessage({
          strKey: 'unsupported_view_filter_field',
          values: { name: key },
          context,
          collectors,
        });
      } else {
        checkTemplateKey({ option: `${optionType}s`, key, fields, context, collectors });
      }

      return;
    }

    const isSpecialKey = specialKeys.includes(key);
    const matchingFields = isSpecialKey ? [] : findFields(fields, key);

    if (!isSpecialKey && !matchingFields.length) {
      addMessage({
        strKey: `invalid_${optionType}_field`,
        values: { name: key },
        context,
        collectors,
      });

      return;
    }

    // The values of a special key can’t be offered as choices
    if (isValue && (!matchingFields.some(isValueFilterField) || !isSingleValuePath(fields, key))) {
      addMessage({
        strKey: 'unsupported_view_filter_field',
        values: { name: key },
        context,
        collectors,
      });
    }
  });

  // The `default` option of the object format names one of the options. A name that matches none
  // is silently ignored at runtime, so the collection opens without the intended view
  const defaultName = isObject(config)
    ? /** @type {ViewFilters | ViewGroups} */ (config).default
    : undefined;

  if (typeof defaultName === 'string' && defaultName) {
    const defaultOption = options.find((option) => isObject(option) && option.name === defaultName);

    if (!defaultOption) {
      addMessage({
        strKey: `invalid_${optionType}_default`,
        values: { name: defaultName },
        context,
        collectors,
      });
    } else if (optionType === 'view_filter' && isValueFilter(defaultOption)) {
      // A value filter has no value to apply until the user picks one
      addMessage({
        strKey: 'unsupported_view_filter_default',
        values: { name: defaultName },
        context,
        collectors,
      });
    }
  }
};

/**
 * Get the keys of the view options of a collection that are resolved without a field definition: a
 * metadata key such as `slug` is read from the entry rather than its content, and the canonical
 * slug key such as `translationKey` is part of the content without being a field.
 * @param {object} context Context.
 * @param {CmsConfig} context.cmsConfig Raw CMS configuration.
 * @param {EntryCollection} context.collection Collection config.
 * @returns {{ canonicalSlugKey: string | undefined, specialKeys: string[] }} Keys.
 */
const getSpecialKeys = ({ cmsConfig, collection }) => {
  const canonicalSlugKey = getCanonicalSlugKey({ cmsConfig, collection });

  return {
    canonicalSlugKey,
    specialKeys: [...METADATA_KEYS, ...(canonicalSlugKey ? [canonicalSlugKey] : [])],
  };
};

/**
 * Validate the options of an entry list view: `sortable_fields`, `table_columns` (or its Static
 * CMS alias `summary_fields`), `view_groups` and `view_filters`. They’re given on an entry
 * collection, and can be overridden for a folder of a collection with nested entries.
 * @param {Pick<
 * EntryCollection,
 * 'sortable_fields' | 'table_columns' | 'summary_fields' | 'view_groups' | 'view_filters'
 * >} options Options to check.
 * @param {object} context Context.
 * @param {CmsConfig} context.cmsConfig Raw CMS configuration.
 * @param {EntryCollection} context.collection Collection the options belong to.
 * @param {ConfigParserCollectors} collectors Collectors.
 */
export const checkListViewOptions = (options, context, collectors) => {
  const {
    sortable_fields: sortableFields,
    table_columns: tableColumns,
    view_groups: viewGroups,
    view_filters: viewFilters,
  } = options;

  const { fields } = context.collection;

  // A collection without fields is reported separately; checking key paths against an empty field
  // list would only repeat that error for every view option
  if (!fields?.length) {
    return;
  }

  const { canonicalSlugKey, specialKeys } = getSpecialKeys(context);

  if (sortableFields) {
    const { keys, defaultKey } = parseCustomSortableFields(sortableFields);
    const orderFieldKey = getOrderFieldKey(context.collection);

    // `_summary` sorts by the generated entry summary, which only the entry list has. The default
    // key is also in the list in the Decap CMS format, so it’s checked once
    new Set([...keys, defaultKey]).forEach((key) => {
      if (typeof key === 'string' && isTemplateKey(key)) {
        checkTemplateKey({ option: 'sortable_fields', key, fields, context, collectors });

        return;
      }

      if (
        key &&
        key !== SUMMARY_COLUMN_KEY &&
        !isNonFieldSortKey(key, { canonicalSlugKey, orderFieldKey }) &&
        !hasField(fields, key)
      ) {
        addMessage({
          strKey: 'invalid_sortable_field',
          values: { name: key },
          context,
          collectors,
        });
      }
    });

    // Only one item in the Decap CMS format can have `default_sort`; the first one is used
    if (Array.isArray(sortableFields) && sortableFields.filter(hasDefaultSort).length > 1) {
      addMessage({ strKey: 'multiple_sortable_field_defaults', context, collectors });
    }
  }

  // The columns of the table view, given with `table_columns` or its Static CMS alias
  // `summary_fields`. The entry summary is `_summary`, the same as its sort key, or `summary` in
  // the alias. A column naming no field would be silently left out of the table. The option types
  // are checked against the JSON schema
  const columns = getConfiguredTableColumns(options);

  if (columns) {
    const columnOption = Array.isArray(tableColumns) ? 'table_columns' : 'summary_fields';

    columns.forEach(({ key }) => {
      if (typeof key === 'string' && isTemplateKey(key)) {
        checkTemplateKey({ option: columnOption, key, fields, context, collectors });

        return;
      }

      if (
        typeof key === 'string' &&
        key &&
        key !== SUMMARY_COLUMN_KEY &&
        !specialKeys.includes(key) &&
        !hasField(fields, key)
      ) {
        addMessage({
          strKey: 'invalid_table_column_field',
          values: { option: columnOption, name: key },
          context,
          collectors,
        });
      }
    });
  }

  // Only view groups and filters support the `_locales` key, which has no value without i18n. The
  // canonical slug key is only defined when i18n is enabled for the collection
  const namedViewSpecialKeys = canonicalSlugKey ? [...specialKeys, LOCALES_KEY] : specialKeys;

  checkNamedViewOptions({
    config: viewGroups,
    options: parseViewOptions(viewGroups, 'groups').options,
    fields,
    specialKeys: namedViewSpecialKeys,
    optionType: 'view_group',
    context,
    collectors,
  });

  checkNamedViewOptions({
    config: viewFilters,
    options: parseViewOptions(viewFilters, 'filters').options,
    fields,
    specialKeys: namedViewSpecialKeys,
    optionType: 'view_filter',
    context,
    collectors,
  });
};

/**
 * Validate the `sortable_fields`, `view_groups`, `view_filters` and `search_fields` options of an
 * entry collection: the field key paths they refer to, and the name of each view group and filter.
 * An unknown key path is silently ignored at runtime — a sort key disappears from the Sort menu,
 * and a group or filter yields no result — which is hard to tell from a working configuration.
 * Each of these options supports both an array (Netlify/Decap CMS compatible) and an object
 * (Static CMS compatible) format, so the raw options are read through the same parsers the runtime
 * uses, and the option lookup can’t diverge from it.
 * @param {object} context Context.
 * @param {CmsConfig} context.cmsConfig Raw CMS configuration.
 * @param {EntryCollection} context.collection Collection config to parse.
 * @param {ConfigParserCollectors} collectors Collectors.
 * @see https://sveltiacms.app/docs/collections/entries/views
 */
export const checkViewOptions = (context, collectors) => {
  const { fields, search_fields: searchFields } = context.collection;

  // A search field naming no field would silently match nothing
  if (fields?.length && Array.isArray(searchFields)) {
    const { canonicalSlugKey } = getSpecialKeys(context);

    checkFieldReferences({
      option: 'search_fields',
      keyPaths: searchFields.filter(
        (key) => key !== SUMMARY_COLUMN_KEY && key !== 'slug' && key !== canonicalSlugKey,
      ),
      fields,
      context,
      collectors,
    });
  }

  checkListViewOptions(context.collection, context, collectors);
};
