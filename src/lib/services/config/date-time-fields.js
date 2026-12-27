import { isObject } from '@sveltia/utils/object';

import { forEachFieldHolder } from '$lib/services/config/field-holders';
import { replaceFields } from '$lib/services/config/field-lists';
import { getItemPropertyName } from '$lib/services/config/image-fields';
import { getSubFields } from '$lib/services/config/parser/utils/fields';
import { SINGLETONS_COLLECTION_NAME } from '$lib/services/contents/collection/constants';
import {
  getDateTimeSubFields,
  isDateTimePropertyName,
  isExpandedDateTimeField,
} from '$lib/services/contents/fields/date-time/properties';
import { isFieldI18nDisabled, isFieldMirrored } from '$lib/services/contents/i18n/fields';

/**
 * @import { DateTimePropertyField, ExpandedDateTimeField } from '$lib/types/private';
 * @import {
 * CmsConfig,
 * DateTimePropertyName,
 * DateTimePropertyOptions,
 * EditorComponentDefinition,
 * Field,
 * } from '$lib/types/public';
 */

/**
 * Options of a DateTime field that describe the date, which go to the subfield holding it. The
 * others, such as `label`, `hint` and `required`, stay with the expanded field. The deprecated
 * camelCase options go along, so the parser still reports them.
 */
const DATE_TIME_OPTIONS = [
  'type',
  'min',
  'max',
  'step',
  'format',
  'date_format',
  'time_format',
  'localize_format',
  'picker_utc',
  'input_timezone',
  'output_utc',
  'pattern',
  'unique',
  'dateFormat',
  'timeFormat',
  'pickerUtc',
];

/**
 * Get the property an item of the `fields` option of a DateTime field refers to.
 * @param {unknown} item Item: a property name, or an object with a `property` or a `name`.
 * @returns {DateTimePropertyName | undefined} Property name, or `undefined` if there’s no such
 * property, which the parser reports.
 */
export const getDateTimeItemProperty = (item) => {
  const name = getItemPropertyName(item);

  return isDateTimePropertyName(name) ? name : undefined;
};

/**
 * Property selected with the `fields` option.
 * @typedef {object} SelectedDateTimeProperty
 * @property {DateTimePropertyName} property Property name.
 * @property {Omit<DateTimePropertyOptions, 'property'>} options Options, with at least the name of
 * the subfield.
 */

/**
 * Get the properties selected with the `fields` option, leaving out any invalid or repeated one,
 * which the parser reports. There’s no field without the date, so it’s added if it’s missing.
 * @param {unknown[]} items Option value.
 * @returns {SelectedDateTimeProperty[]} Properties.
 */
const selectDateTimeProperties = (items) => {
  /** @type {Map<DateTimePropertyName, SelectedDateTimeProperty>} */
  const selected = new Map();

  items.forEach((item) => {
    const property = getDateTimeItemProperty(item);

    if (property && !selected.has(property)) {
      const { property: _property, ...options } = /** @type {DateTimePropertyOptions} */ (
        isObject(item) ? item : { name: item }
      );

      selected.set(property, { property, options });
    }
  });

  return [
    ...(selected.has('datetime')
      ? []
      : [
          /** @type {SelectedDateTimeProperty} */ ({
            property: 'datetime',
            options: { name: 'datetime' },
          }),
        ]),
    ...selected.values(),
  ];
};

/**
 * Get the options of the date/time subfield from those of the DateTime field.
 * @param {Record<string, any>} options Options of the field that describe the date.
 * @returns {Record<string, any>} Options.
 */
const getDateTimeSubfieldOptions = (options) => {
  const { picker_utc: pickerUTC, ...rest } = options;

  // The time zone picked by the user has to decide the output, which the legacy option wouldn’t
  // let it do
  return pickerUTC === true && rest.input_timezone === undefined && rest.output_utc === undefined
    ? { ...rest, input_timezone: 'utc' }
    : options;
};

/**
 * Expand a DateTime field with the `fields` option into an Object field with a subfield for each
 * property, so validation, i18n and the output work as usual. The expanded fields are told apart
 * by their internal `_dateTime…` options.
 *
 * The default value of a date goes to its subfield, which resolves `{{now}}`, while the Object
 * field only gets an empty one, so the subfields are filled in even if the field is optional.
 * @param {Record<string, any>} field DateTime field configuration.
 * @returns {ExpandedDateTimeField} Expanded field.
 */
export const expandDateTimeField = (field) => {
  const {
    widget: _widget,
    fields: items,
    default: defaultValue,
    default_localized: localizedDefault,
    ...rest
  } = field;

  const { i18n, required = true, _omitEmpty: omitEmpty } = rest;
  const properties = selectDateTimeProperties(items);

  /**
   * Get the name of the subfield holding a property.
   * @param {DateTimePropertyName} property Property name.
   * @returns {string | undefined} Name, or `undefined` if the property isn’t selected.
   */
  const getName = (property) =>
    properties.find((selected) => selected.property === property)?.options.name;

  const dateTimeName = /** @type {string} */ (getName('datetime'));
  const timeZoneName = getName('timezone');

  /**
   * Get the options that go to the date/time subfield, or those that stay with the field.
   * @param {boolean} forDateTime Whether to get the former.
   * @returns {Record<string, any>} Options.
   */
  const pickOptions = (forDateTime) =>
    Object.fromEntries(
      Object.entries(rest).filter(([name]) => DATE_TIME_OPTIONS.includes(name) === forDateTime),
    );

  const shared = {
    ...(i18n === undefined ? {} : { i18n }),
    ...(omitEmpty ? { _omitEmpty: true } : {}),
  };

  const subfields = properties.map(({ property, options }) => {
    if (property === 'timezone') {
      return /** @type {DateTimePropertyField} */ ({
        ...options,
        widget: 'string',
        // The zone is filled in when a date is set, so there’s nothing to require
        required: false,
        ...shared,
        // An empty zone is never saved
        _omitEmpty: true,
        _dateTimeProperty: property,
        _dateTimeName: dateTimeName,
      });
    }

    return /** @type {any} */ ({
      ...getDateTimeSubfieldOptions(pickOptions(true)),
      ...options,
      widget: 'datetime',
      required,
      ...(defaultValue === undefined ? {} : { default: defaultValue }),
      ...(localizedDefault === undefined ? {} : { default_localized: localizedDefault }),
      ...shared,
      _dateTimeProperty: property,
      ...(timeZoneName === undefined ? {} : { _timeZoneName: timeZoneName }),
    });
  });

  /**
   * Check whether a default value sets a date.
   * @param {unknown} value Value.
   * @returns {boolean} Result.
   */
  const isDateValue = (value) => typeof value === 'string' && !!value;

  const localizedObjects = isObject(localizedDefault)
    ? Object.entries(/** @type {Record<string, unknown>} */ (localizedDefault))
        .filter(([, value]) => isDateValue(value))
        .map(([locale]) => [locale, {}])
    : [];

  return /** @type {any} */ ({
    ...pickOptions(false),
    widget: 'object',
    // An Object field can’t use the `duplicate_if_empty` strategy
    ...(isFieldMirrored(i18n) || isFieldI18nDisabled(i18n) ? {} : { i18n: true }),
    ...(isDateValue(defaultValue) ? { default: {} } : {}),
    ...(localizedObjects.length ? { default_localized: Object.fromEntries(localizedObjects) } : {}),
    fields: subfields,
    _dateTimeFields: items,
  });
};

/**
 * Point a key path naming an expanded DateTime field, e.g. `start`, to the date/time in it, e.g.
 * `start.datetime`, so an option naming a date works the same whether or not the field has the
 * `fields` option.
 * @param {Field[]} fields Fields the key path refers to, already expanded.
 * @param {any} keyPath Key path, which can be prefixed with `fields.`. Anything but a string is
 * returned as is.
 * @returns {any} Key path.
 */
export const resolveDateTimeKeyPath = (fields, keyPath) => {
  if (typeof keyPath !== 'string') {
    return keyPath;
  }

  /** @type {any} */
  let field;

  const found = keyPath
    .replace(/^fields\./, '')
    .split('.')
    .every((segment) => {
      // An item of a List field, whose subfields are looked up next
      if (field?.widget === 'list' && /^(?:\*|\d+)$/.test(segment)) {
        return true;
      }

      field = (field ? getSubFields(field) : fields).find(({ name }) => name === segment);

      return !!field;
    });

  if (!found || !isExpandedDateTimeField(field)) {
    return keyPath;
  }

  return `${keyPath}.${getDateTimeSubFields(field).dateTimeField.name}`;
};

/**
 * Expand a field if it’s a DateTime field with the `fields` option.
 * @param {Record<string, any>} field Field.
 * @returns {Record<string, any>} Expanded field, or the given one.
 */
const expandDateTimeFieldOrKeep = (field) =>
  // Anything but a list is reported against the JSON schema
  field.widget === 'datetime' && Array.isArray(field.fields) ? expandDateTimeField(field) : field;

/**
 * Expand the DateTime fields with the `fields` option in the given list, at any depth, in place.
 * @param {any} fields Field list. Ignored if it’s not an array.
 */
export const expandDateTimeFieldList = (fields) => {
  replaceFields(fields, expandDateTimeFieldOrKeep);
};

/**
 * Match a template tag naming a field, e.g. `{{fields.start}}`, without transformations.
 */
const TEMPLATE_TAG_REGEX = /\{\{\s*([^\s|{}]+)\s*\}\}/g;
/**
 * Match a Relation filter value referring to a field of the entry being edited.
 */
const FIELD_VALUE_TAG_REGEX = /^\{\{fields\.(.+?)\}\}$/;

/**
 * Map the items of a list, keeping the list itself if none of them changes.
 * @param {any} list List. Anything else is returned as is.
 * @param {(item: any) => any} map Function returning the new item, or the given one.
 * @returns {any} List.
 */
const mapList = (list, map) => {
  if (!Array.isArray(list)) {
    return list;
  }

  const result = list.map(map);

  return result.some((item, index) => item !== list[index]) ? result : list;
};

/**
 * Change some properties of an object, keeping the object itself if none of them changes.
 * @param {any} object Object. Anything else is returned as is.
 * @param {Record<string, (value: any) => any>} maps Functions returning the new value of a
 * property, or the given one.
 * @returns {any} Object.
 */
const mapProps = (object, maps) => {
  if (!isObject(object)) {
    return object;
  }

  const changes = Object.entries(maps)
    .filter(([key]) => key in object)
    .map(([key, map]) => [key, map(object[key]), object[key]])
    .filter(([, value, oldValue]) => value !== oldValue);

  return changes.length
    ? { ...object, ...Object.fromEntries(changes.map(([key, value]) => [key, value])) }
    : object;
};

/**
 * Get the options of a collection, or of a folder in it, that name fields, with those naming an
 * expanded DateTime field pointed to its date. Nothing is modified in place, as YAML aliases can
 * share a list between collections.
 * @param {Field[]} fields Fields of the collection.
 * @param {Record<string, any>} holder Collection or folder options.
 * @returns {Record<string, any>} Options, the given object if nothing changes.
 */
const redirectViewOptions = (fields, holder) => {
  /**
   * Point a key path to the date.
   * @param {any} keyPath Key path.
   * @returns {any} Key path.
   */
  const resolve = (keyPath) => resolveDateTimeKeyPath(fields, keyPath);
  /**
   * Point the `field` of an option to the date.
   * @param {any} item Option.
   * @returns {any} Option.
   */
  const resolveItem = (item) => mapProps(item, { field: resolve });
  /**
   * Point a field name, or the `field` of an option, to the date.
   * @param {any} item Name or option.
   * @returns {any} Name or option.
   */
  const resolveEntry = (item) => (typeof item === 'string' ? resolve(item) : resolveItem(item));

  /**
   * Point the options in a list of view filters or groups, which can be wrapped in an object.
   * @param {'filters' | 'groups'} key Property holding the list in such an object.
   * @returns {(value: any) => any} Function.
   */
  const resolveViewOptions = (key) => (value) =>
    Array.isArray(value)
      ? mapList(value, resolveItem)
      : // eslint-disable-next-line jsdoc/require-jsdoc
        mapProps(value, { [key]: (list) => mapList(list, resolveItem) });

  /* eslint-disable jsdoc/require-jsdoc -- Small maps of the options named by their keys */
  return mapProps(holder, {
    sortable_fields: (value) =>
      Array.isArray(value)
        ? mapList(value, resolveEntry)
        : mapProps(value, {
            fields: (list) => mapList(list, resolve),
            default: resolveItem,
          }),
    view_filters: resolveViewOptions('filters'),
    view_groups: resolveViewOptions('groups'),
    table_columns: (value) => mapList(value, resolveEntry),
    // `summary` stands for the entry summary
    summary_fields: (value) =>
      mapList(value, (name) => (name === 'summary' ? name : resolve(name))),
    search_fields: (value) => mapList(value, resolve),
    identifier_field: resolve,
    filter: resolveItem,
    nested: (value) =>
      mapProps(value, {
        folders: (folders) =>
          mapList(folders, (folder) =>
            isObject(folder) ? redirectViewOptions(fields, folder) : folder,
          ),
      }),
  });
  /* eslint-enable jsdoc/require-jsdoc */
};

/**
 * Get the fields of a collection, file or singleton, including those of its field groups, which are
 * only merged into `fields` later on.
 * @param {any} holder Holder.
 * @returns {Field[]} Fields.
 */
const getHolderFields = (holder) =>
  /** @type {Field[]} */ (
    [
      holder?.fields,
      ...(Array.isArray(holder?.field_groups)
        ? holder.field_groups.map((/** @type {any} */ group) => group?.fields)
        : []),
    ]
      .filter((list) => Array.isArray(list))
      .flat()
      .filter(isObject)
  );

/**
 * Get the fields a Relation field refers to.
 * @param {Record<string, any>} config Configuration.
 * @param {Record<string, any>} options Relation field options naming the collection and file.
 * @returns {Field[]} Fields, empty if the collection or file doesn’t exist, which the parser
 * reports.
 */
const getReferencedFields = (config, { collection: name, file: fileName }) => {
  const collection =
    name === SINGLETONS_COLLECTION_NAME
      ? { files: config.singletons }
      : config.collections?.find((/** @type {any} */ item) => item?.name === name);

  const files = /** @type {any} */ (collection)?.files;

  return getHolderFields(
    Array.isArray(files)
      ? files.find((/** @type {any} */ file) => file?.name === fileName)
      : collection,
  );
};

/**
 * Get the options of a Relation field to change so that they name the date of a DateTime field.
 * The `display_fields` and `search_fields` options don’t need it, as they’re shown like the values
 * in a summary.
 * @param {Record<string, any>} options Options.
 * @param {Field[]} referencedFields Fields of the referenced collection or file.
 * @param {Field[]} ownFields Fields of the entry holding the Relation field.
 * @returns {Record<string, any>} Options that change.
 */
const getRelationChanges = (options, referencedFields, ownFields) => {
  /**
   * Point a key path of the referenced entry to the date.
   * @param {any} keyPath Key path.
   * @returns {any} Key path.
   */
  const resolve = (keyPath) => resolveDateTimeKeyPath(referencedFields, keyPath);

  /* eslint-disable jsdoc/require-jsdoc -- Small maps of the options named by their keys */
  const changed = mapProps(options, {
    value_field: (value) => {
      if (typeof value !== 'string' || !value.includes('{{')) {
        return resolve(value);
      }

      return value.replace(TEMPLATE_TAG_REGEX, (match, name) => {
        const resolved = resolve(name);

        return resolved === name ? match : `{{${resolved}}}`;
      });
    },
    sort_by: (value) => mapProps(value, { field: resolve }),
    filters: (filters) =>
      mapList(filters, (filter) =>
        mapProps(filter, {
          field: resolve,
          values: (values) =>
            mapList(values, (value) => {
              const name = typeof value === 'string' && value.match(FIELD_VALUE_TAG_REGEX)?.[1];
              const resolved = name && resolveDateTimeKeyPath(ownFields, name);

              return resolved && resolved !== name ? `{{fields.${resolved}}}` : value;
            }),
        }),
      ),
  });

  /* eslint-enable jsdoc/require-jsdoc */

  return Object.fromEntries(
    Object.entries(changed).filter(([key, value]) => value !== options[key]),
  );
};

/**
 * Point the options of a Relation field naming a DateTime field to its date.
 * @param {Record<string, any>} config Configuration.
 * @param {Record<string, any>} field Relation field.
 * @param {Field[]} ownFields Fields of the entry holding the field.
 * @returns {Record<string, any>} Field, the given one if nothing changes.
 */
const redirectRelationField = (config, field, ownFields) => {
  const { collections, ...common } = field;

  if (!Array.isArray(collections)) {
    const changes = getRelationChanges(field, getReferencedFields(config, field), ownFields);

    return Object.keys(changes).length ? { ...field, ...changes } : field;
  }

  // Each referenced collection has its own fields, so a change to an option shared by all of them
  // goes to the collection’s own options
  const targets = mapList(collections, (item) => {
    const target = typeof item === 'string' ? { collection: item } : item;

    if (!isObject(target)) {
      return item;
    }

    const changes = getRelationChanges(
      { ...common, ...target },
      getReferencedFields(config, target),
      ownFields,
    );

    return Object.keys(changes).length ? { ...target, ...changes } : item;
  });

  return targets === collections ? field : { ...field, collections: targets };
};

/**
 * Point the options naming an expanded DateTime field to its date, throughout the configuration.
 * @param {Record<string, any>} config Configuration, with the fields already expanded.
 */
const redirectDateTimeOptions = (config) => {
  /**
   * Redirect the Relation fields of a holder, which may name fields of other collections.
   * @param {any} holder Collection, index file, file or singleton.
   */
  const redirectRelations = (holder) => {
    if (!isObject(holder)) {
      return;
    }

    const ownFields = getHolderFields(holder);
    const { fields, field_groups: groups } = /** @type {any} */ (holder);

    [fields, ...(Array.isArray(groups) ? groups.map((group) => group?.fields) : [])].forEach(
      (list) => {
        replaceFields(list, (field) =>
          field.widget === 'relation' ? redirectRelationField(config, field, ownFields) : field,
        );
      },
    );
  };

  const { collections, singletons } = config;

  if (Array.isArray(collections)) {
    collections.forEach((collection, index) => {
      if (!isObject(collection)) {
        return;
      }

      const {
        files,
        index_file: indexFile,
        companion_files: companionFiles,
      } = /** @type {any} */ (collection);

      redirectRelations(collection);
      redirectRelations(indexFile);

      if (Array.isArray(companionFiles)) {
        companionFiles.forEach(redirectRelations);
      }

      if (Array.isArray(files)) {
        files.forEach(redirectRelations);
      }

      collections[index] = redirectViewOptions(getHolderFields(collection), collection);
    });
  }

  if (Array.isArray(singletons)) {
    singletons.forEach(redirectRelations);
  }
};

/**
 * Expand the DateTime fields with the `fields` option in the given configuration, in place, and
 * point the options naming one of them, like `sortable_fields`, to its date. The option has been
 * checked against the JSON schema by then.
 * @param {CmsConfig} cmsConfig Configuration. It must be a copy of the one given by the user.
 */
export const expandConfigDateTimeFields = (cmsConfig) => {
  let expanded = false;

  forEachFieldHolder(cmsConfig, ({ fields }) => {
    replaceFields(fields, (field) => {
      const result = expandDateTimeFieldOrKeep(field);

      expanded ||= result !== field;

      return result;
    });
  });

  // Nothing can name an expanded field otherwise
  if (expanded) {
    redirectDateTimeOptions(cmsConfig);
  }
};

/**
 * Expand the DateTime fields with the `fields` option in the given editor component definition, in
 * place. See {@link expandDateTimeField}.
 * @param {EditorComponentDefinition} definition Definition.
 */
export const expandEditorComponentDateTimeFields = (definition) => {
  expandDateTimeFieldList(definition.fields);
};
