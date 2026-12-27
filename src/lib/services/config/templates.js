import { isObject } from '@sveltia/utils/object';

import { normalizeTemplateTags } from '$lib/services/common/template/normalize';
import { COMPARISON_OPERATORS } from '$lib/services/common/view';
import { getSubFields } from '$lib/services/config/parser/utils/fields';

/**
 * @import { CmsConfig, EditorComponentDefinition, Field } from '$lib/types/public';
 */

/**
 * Options of a collection, a collection file or a field that hold an asset folder path, which can
 * contain template tags.
 */
export const FOLDER_OPTIONS = ['media_folder', 'public_folder'];

/**
 * Options of each field type, besides {@link FOLDER_OPTIONS}, that hold a template. A field type’s
 * other string options, e.g. the `default` option of a String field, are content and left as is.
 * @type {Record<string, string[]>}
 */
const FIELD_TEMPLATE_OPTIONS = {
  compute: ['value'],
  datetime: ['default'],
  hidden: ['default'],
  list: ['summary'],
  object: ['summary'],
  relation: ['value_field', 'display_fields', 'search_fields'],
};

/**
 * Options of a view filter or group that match or compare a field value with another value, which
 * can contain a template tag like `{{now}}`. The `empty` operator takes a boolean, which
 * {@link normalizeOptions} leaves as is.
 */
const VIEW_COMPARISON_OPTIONS = ['pattern', ...COMPARISON_OPERATORS];

/**
 * Normalize the template tags in the given options of an object, in place. An option can be a
 * string or a list of strings; any other value is left as is.
 * @param {any} target Object holding the options. Ignored if it’s not an object.
 * @param {string[]} options Option names.
 */
const normalizeOptions = (target, options) => {
  if (!isObject(target)) {
    return;
  }

  options.forEach((option) => {
    const value = target[option];

    if (typeof value === 'string') {
      target[option] = normalizeTemplateTags(value);
    } else if (Array.isArray(value)) {
      target[option] = value.map((item) =>
        typeof item === 'string' ? normalizeTemplateTags(item) : item,
      );
    }
  });
};

/**
 * Normalize the `filename_template` option of the media libraries configured in an object: the
 * root config or a field.
 * @param {any} target Object holding the `media_libraries` or legacy `media_library` option.
 */
const normalizeMediaLibraryTemplates = (target) => {
  const { media_libraries: libraries, media_library: legacyLibrary } = target;

  if (isObject(libraries)) {
    Object.values(libraries).forEach((library) => {
      normalizeOptions(library?.config, ['filename_template']);
    });

    // The options shared between the libraries aren’t in a `config` object
    normalizeOptions(libraries.all, ['filename_template']);
  }

  normalizeOptions(legacyLibrary?.config, ['filename_template']);
};

/**
 * Normalize the template tags in the `canonical_slug` i18n option of an object: the root config, a
 * collection or a collection file.
 * @param {any} target Object holding the `i18n` option.
 */
const normalizeI18nTemplates = (target) => {
  normalizeOptions(target.i18n?.canonical_slug, ['value']);
};

/**
 * Normalize the template tags in the `commit_messages` option of an object: the backend or a
 * collection.
 * @param {any} target Object holding the option. Ignored if it’s missing.
 */
const normalizeCommitMessageTemplates = (target) => {
  const messages = target?.commit_messages;

  if (isObject(messages)) {
    normalizeOptions(messages, Object.keys(messages));
  }
};

/**
 * Normalize the template tags in the options of a Relation field that aren’t plain strings or lists
 * of them: the filter values, and the options of the items of the `collections` option.
 * @param {any} field Relation field.
 */
const normalizeRelationTemplates = (field) => {
  const { filters, collections } = field;

  if (Array.isArray(filters)) {
    filters.forEach((filter) => normalizeOptions(filter, ['values']));
  }

  if (Array.isArray(collections)) {
    collections.forEach((item) => {
      if (isObject(item)) {
        normalizeOptions(item, FIELD_TEMPLATE_OPTIONS.relation);
        normalizeRelationTemplates({ filters: /** @type {any} */ (item).filters });
      }
    });
  }
};

/**
 * Normalize the template tags in the options of the given fields and their subfields, in place.
 * @param {any} fields Field list. Ignored if it’s not an array.
 */
export const normalizeFieldTemplates = (fields) => {
  if (!Array.isArray(fields)) {
    return;
  }

  fields.forEach((field) => {
    if (!isObject(field)) {
      return;
    }

    const { widget = 'string', types } = field;

    normalizeOptions(field, [...FOLDER_OPTIONS, ...(FIELD_TEMPLATE_OPTIONS[widget] ?? [])]);
    normalizeMediaLibraryTemplates(field);

    // A variable type of a List or Object field can have a `summary` of its own
    if (Array.isArray(types)) {
      types.forEach((type) => normalizeOptions(type, ['summary']));
    }

    if (widget === 'relation') {
      normalizeRelationTemplates(field);
    }

    normalizeFieldTemplates(getSubFields(/** @type {Field} */ (field)));
  });
};

/**
 * Normalize the template tags in the options of a collection file or a singleton, in place.
 * @param {any} file Collection file.
 */
const normalizeCollectionFileTemplates = (file) => {
  if (!isObject(file)) {
    return;
  }

  normalizeOptions(file, ['file', 'summary', 'preview_path', 'link_path', ...FOLDER_OPTIONS]);
  normalizeI18nTemplates(file);
  normalizeFieldTemplates(file.fields);
};

/**
 * Normalize the template tags in the options of a companion file, in place.
 * @param {any} file Companion file.
 */
const normalizeCompanionFileTemplates = (file) => {
  if (!isObject(file)) {
    return;
  }

  normalizeOptions(file, ['path']);
  normalizeI18nTemplates(file);
  normalizeFieldTemplates(file.fields);
};

/**
 * Normalize the template tags in the view filters or groups of a collection, in place.
 * @param {any} views The `view_filters` or `view_groups` option: a list of filters or groups, or an
 * object holding the list in the given property.
 * @param {'filters' | 'groups'} listName Name of the property holding the list.
 */
const normalizeViewTemplates = (views, listName) => {
  const list = Array.isArray(views) ? views : views?.[listName];

  if (Array.isArray(list)) {
    list.forEach((view) => normalizeOptions(view, ['field', ...VIEW_COMPARISON_OPTIONS]));
  }
};

/**
 * Normalize the template tags in the `sortable_fields` option of a collection or a folder of a
 * nested collection, in place. Each key is a template or field name, given as a string, an object
 * with a `field` option, or in the `fields` and `default` options of the Static CMS format.
 * @param {any} options Collection or `nested.folders` item.
 */
const normalizeSortableFieldTemplates = (options) => {
  const sortableFields = options?.sortable_fields;

  if (Array.isArray(sortableFields)) {
    normalizeOptions(options, ['sortable_fields']);
    sortableFields.forEach((item) => normalizeOptions(item, ['field']));
  } else if (isObject(sortableFields)) {
    normalizeOptions(sortableFields, ['fields']);
    normalizeOptions(sortableFields.default, ['field']);
  }
};

/**
 * Normalize the template tags in the entry list options of a collection or a folder of a nested
 * collection, in place.
 * @param {any} options Collection or `nested.folders` item.
 */
const normalizeListTemplates = (options) => {
  normalizeOptions(options, ['summary', 'table_columns']);
  normalizeViewTemplates(options?.view_filters, 'filters');
  normalizeViewTemplates(options?.view_groups, 'groups');
  normalizeSortableFieldTemplates(options);

  // A column can also be an object with the template in its `field` option
  if (Array.isArray(options?.table_columns)) {
    options.table_columns.forEach((/** @type {any} */ column) =>
      normalizeOptions(column, ['field']),
    );
  }
};

/**
 * Normalize the template tags in the options of a collection, in place.
 * @param {any} collection Collection.
 */
const normalizeCollectionTemplates = (collection) => {
  if (!isObject(collection)) {
    return;
  }

  const {
    slug,
    nested,
    index_file: indexFile,
    files,
    companion_files: companionFiles,
  } = collection;

  // `folder` and `file` (an entry collection stored in one file) can contain `{{locale}}`
  normalizeOptions(collection, [
    'folder',
    'file',
    'slug',
    'path',
    'preview_path',
    'link_path',
    'summary_fields',
    // A file path among key paths, e.g. `/images/{{slug}}.webp`
    'thumbnail',
    ...FOLDER_OPTIONS,
  ]);
  normalizeOptions(slug, ['template']);
  normalizeOptions(nested, ['summary']);
  normalizeCommitMessageTemplates(collection);
  normalizeI18nTemplates(collection);
  normalizeListTemplates(collection);

  if (Array.isArray(nested?.folders)) {
    nested.folders.forEach(normalizeListTemplates);
  }

  normalizeFieldTemplates(collection.fields);

  // An index file can have a `summary` and fields of its own
  if (isObject(indexFile)) {
    normalizeOptions(indexFile, ['summary']);
    normalizeFieldTemplates(indexFile.fields);
  }

  if (Array.isArray(files)) {
    files.forEach(normalizeCollectionFileTemplates);
  }

  if (Array.isArray(companionFiles)) {
    companionFiles.forEach(normalizeCompanionFileTemplates);
  }
};

/**
 * Normalize the template tags in the options of the given configuration that hold a template, in
 * place, so spaces inside a tag, e.g. `{{ slug }}`, and around a pipe don’t matter anywhere. See
 * {@link normalizeTemplateTags}.
 * @param {CmsConfig} config Configuration. It must be a copy of the one given by the user.
 * @returns {CmsConfig} The same configuration.
 */
export const normalizeConfigTemplates = (config) => {
  /** @type {any} */
  const { backend, collections, singletons, asset_collections: assetCollections } = config;

  normalizeOptions(config, FOLDER_OPTIONS);
  normalizeMediaLibraryTemplates(config);
  normalizeI18nTemplates(config);

  normalizeCommitMessageTemplates(backend);

  if (Array.isArray(collections)) {
    collections.forEach(normalizeCollectionTemplates);
  }

  if (Array.isArray(singletons)) {
    singletons.forEach(normalizeCollectionFileTemplates);
  }

  if (Array.isArray(assetCollections)) {
    assetCollections.forEach((collection) => normalizeOptions(collection, FOLDER_OPTIONS));
  }

  return config;
};

/**
 * Normalize the template tags in the `summary` option and the fields of an editor component
 * definition, in place.
 * @param {EditorComponentDefinition} definition Definition.
 */
export const normalizeEditorComponentTemplates = (definition) => {
  normalizeOptions(definition, ['summary']);
  normalizeFieldTemplates(definition.fields);
};
