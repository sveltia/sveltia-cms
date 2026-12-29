/**
 * List the places of the configuration holding references to fields: the options of collections,
 * collection files, fields and media libraries.
 */

import { isObject } from '@sveltia/utils/object';

import { DATE_TIME_FIELDS, UUID_TYPES } from '$lib/services/common/template/constants';
import { LOCALES_KEY, METADATA_KEYS } from '$lib/services/contents/collection/view/table-keys';

/**
 * Fields a reference is relative to: those of the collection, of the index file, or of both; the
 * top fields of the holder, the subfields of the field, or the fields a condition can see; or those
 * of what a Relation field refers to.
 * @typedef {'own' | 'index' | 'both' | 'sub' | 'level'
 * | { collection: string, file?: string }} SlotScope
 */

/**
 * @typedef {object} Slot
 * @property {string} option Option name, unique among the slots of its owner.
 * @property {Record<string, any>} target Object holding the value.
 * @property {string | number} key Property or index.
 * @property {'path' | 'template' | 'auto'} kind Whether the value is a key path, a template, or
 * either, depending on whether it has tags.
 * @property {SlotScope} scope Fields it’s relative to.
 * @property {string[]} [specials] Names that aren’t fields in a key path.
 * @property {string[]} [templateSpecials] Names that aren’t fields in a template.
 * @property {boolean} [prefixedOnly] Whether only the template tags with the `fields.` prefix refer
 * to fields.
 */

/**
 * Template tags of a slug or path template that don’t refer to a field.
 */
const SLUG_SPECIALS = [...DATE_TIME_FIELDS, ...Object.keys(UUID_TYPES), 'slug', '_slug'];
/**
 * Template tags of a preview path that don’t refer to a field.
 */
const PATH_SPECIALS = [...SLUG_SPECIALS, 'dirname', 'filename', 'extension', 'locale'];
/**
 * Template tags of a file name template that don’t refer to a field.
 */
const FILE_NAME_SPECIALS = [...SLUG_SPECIALS, 'filename', 'extension'];

/**
 * Template tags of a summary that don’t refer to a field. `title` falls back to the summary only
 * without a `title` field, so it isn’t one of them.
 */
const SUMMARY_SPECIALS = [
  'slug',
  'locales',
  'dirname',
  'filename',
  'extension',
  'commit_date',
  'commit_author',
];

/**
 * Keys of a view option that don’t refer to a field.
 */
const VIEW_SPECIALS = [...METADATA_KEYS, LOCALES_KEY, '_summary', '_manual'];
/**
 * Get a list, taking anything else as an empty one.
 * @param {any} value Value.
 * @returns {any[]} List.
 */
const toList = (value) => (Array.isArray(value) ? value : []);
/**
 * Get an object, taking anything else as an empty one.
 * @param {any} value Value.
 * @returns {Record<string, any>} Object.
 */
const toObject = (value) => (isObject(value) ? /** @type {Record<string, any>} */ (value) : {});

/**
 * Get the slots of the items of a list, each a string or an object with the `field` property.
 * @param {any} list List.
 * @param {Omit<Slot, 'target' | 'key'>} args Properties of the slots.
 * @returns {Slot[]} Slots.
 */
const getItemSlots = (list, args) =>
  toList(list).map((item, index) =>
    isObject(item)
      ? { ...args, target: /** @type {any} */ (item), key: 'field' }
      : { ...args, target: list, key: index },
  );

/**
 * Get a slot of a property of an object.
 * @param {Record<string, any>} target Object.
 * @param {string | number} key Property or index.
 * @param {string} option Option name.
 * @param {Omit<Slot, 'target' | 'key' | 'option'>} args Other properties.
 * @returns {Slot} Slot.
 */
const slot = (target, key, option, args) => ({ option, target, key, ...args });

/**
 * Get the slots of the options of an entry list view, which a nested folder can override.
 * @param {Record<string, any>} options Collection or folder.
 * @param {string} prefix Start of the option names.
 * @returns {Slot[]} Slots.
 */
const getViewSlots = (options, prefix) => {
  const viewArgs = {
    kind: /** @type {const} */ ('auto'),
    scope: /** @type {const} */ ('own'),
    specials: VIEW_SPECIALS,
    templateSpecials: SUMMARY_SPECIALS,
  };

  const { sortable_fields: sortable, table_columns: columns, summary_fields: aliases } = options;
  const sortableObject = toObject(sortable);

  return [
    ...getItemSlots(Array.isArray(sortable) ? sortable : sortableObject.fields, {
      option: `${prefix}sortable_fields`,
      ...viewArgs,
    }),
    slot(toObject(sortableObject.default), 'field', `${prefix}sortable_fields.default`, viewArgs),
    ...['view_groups', 'view_filters'].flatMap((name) => {
      const value = options[name];
      const listKey = name === 'view_groups' ? 'groups' : 'filters';

      return getItemSlots(Array.isArray(value) ? value : toObject(value)[listKey], {
        option: `${prefix}${name}`,
        ...viewArgs,
      });
    }),
    ...getItemSlots(columns, { option: `${prefix}table_columns`, ...viewArgs }),
    ...getItemSlots(aliases, {
      option: `${prefix}summary_fields`,
      ...viewArgs,
      specials: [...VIEW_SPECIALS, 'summary'],
    }),
  ];
};

/**
 * Get the slots of the media library options.
 * @param {Record<string, any>} owner Configuration, collection, collection file or field.
 * @param {Slot['scope']} scope Fields the templates are relative to.
 * @returns {Slot[]} Slots.
 */
const getMediaSlots = (owner, scope) => {
  /** @type {[string, Record<string, any>][]} */
  const libraries = [
    ['media_library', toObject(owner.media_library)],
    ...Object.entries(toObject(owner.media_libraries)).map(
      ([name, value]) =>
        /** @type {[string, Record<string, any>]} */ ([`media_libraries.${name}`, toObject(value)]),
    ),
  ];

  return libraries.flatMap(([path, options]) =>
    /** @type {[Record<string, any>, string][]} */ ([
      [options, path],
      [toObject(options.config), `${path}.config`],
    ]).flatMap(([target, targetPath]) =>
      ['filename_template', 'prefix'].map((key) =>
        slot(target, key, `${targetPath}.${key}`, {
          kind: 'template',
          scope,
          templateSpecials: FILE_NAME_SPECIALS,
        }),
      ),
    ),
  );
};

/**
 * Get the slots of the options referring to the fields of a collection or file a Relation field or
 * an asset tag option refers to.
 * @param {Record<string, any>} options Object with the options.
 * @param {string} prefix Start of the option names.
 * @param {{ collection: string, file?: string }} target What is referred to.
 * @param {string[]} templateSpecials Tags that aren’t fields in a template.
 * @param {(name: string) => boolean} [isOverridden] Function telling an option to leave out.
 * @returns {Slot[]} Slots. Those of the filter values, which refer to the entry being edited, are
 * among them.
 */
const getTargetSlots = (options, prefix, target, templateSpecials, isOverridden = () => false) => {
  const args = { scope: target, templateSpecials };
  /** @type {Slot[]} */
  const slots = [];

  if (!isOverridden('value_field')) {
    slots.push(slot(options, 'value_field', `${prefix}value_field`, { kind: 'auto', ...args }));
  }

  ['display_fields', 'search_fields']
    .filter((name) => !isOverridden(name))
    .forEach((name) => {
      toList(options[name]).forEach((_item, index) => {
        slots.push(slot(options[name], index, `${prefix}${name}`, { kind: 'auto', ...args }));
      });
    });

  if (!isOverridden('filters')) {
    toList(options.filters)
      .filter(isObject)
      .forEach((/** @type {any} */ filter) => {
        slots.push(
          slot(filter, 'field', `${prefix}filters.field`, {
            kind: 'path',
            scope: target,
            specials: ['slug'],
          }),
        );
        toList(filter.values).forEach((_value, index) => {
          slots.push(
            slot(filter.values, index, `${prefix}filters.values`, {
              kind: 'template',
              scope: 'own',
              prefixedOnly: true,
            }),
          );
        });
      });
  }

  if (!isOverridden('sort_by')) {
    slots.push(
      slot(toObject(options.sort_by), 'field', `${prefix}sort_by.field`, {
        kind: 'path',
        scope: target,
        specials: [...METADATA_KEYS, '_manual'],
      }),
    );
  }

  return slots;
};

/**
 * Get the slots of a Relation field.
 * @param {Record<string, any>} field Field.
 * @returns {Slot[]} Slots.
 */
const getRelationSlots = (field) => {
  const { collections, collection, file } = field;
  const tags = ['slug', 'locale'];

  if (!Array.isArray(collections)) {
    return getTargetSlots(field, '', { collection, file }, tags);
  }

  return collections.flatMap((item) => {
    const options = typeof item === 'string' ? { collection: item } : toObject(item);
    const target = { collection: options.collection, file: options.file };
    const prefix = `collections.${options.collection}.`;
    const specials = [...tags, 'collection'];

    return [
      ...getTargetSlots(options, prefix, target, specials),
      // The options of the field apply to the collections without their own
      ...getTargetSlots(field, '', target, specials, (name) => options[name] !== undefined),
    ];
  });
};

/**
 * Get the slots of the asset tag options of the default media library.
 * @param {Record<string, any>} config Configuration or asset collection.
 * @returns {Slot[]} Slots.
 */
const getTagSlots = (config) =>
  [
    ['media_libraries.default.config.tags', config.media_libraries?.default?.config?.tags],
    ['media_library.config.tags', config.media_library?.config?.tags],
    ['tags', config.tags],
  ].flatMap(([path, value]) => {
    const tags = toObject(value);

    return getTargetSlots(tags, `${path}.`, { collection: tags.collection, file: tags.file }, [
      'slug',
      'locale',
    ]);
  });

/**
 * Get the slots of the rules of a `condition` option.
 * @param {any} condition Rule, or `all` or `any` list of rules.
 * @returns {Slot[]} Slots.
 */
const getConditionSlots = (condition) => {
  const { all, any } = toObject(condition);

  return all || any
    ? toList(all ?? any).flatMap(getConditionSlots)
    : [slot(toObject(condition), 'field', 'condition.field', { kind: 'path', scope: 'level' })];
};

/**
 * Get the slots of the `fallback` option of the properties of an SEO field, a key path or a list of
 * them.
 * @param {Record<string, any>} field Field.
 * @returns {Slot[]} Slots.
 */
const getSeoSlots = ({ fields }) =>
  toList(fields)
    .filter((item) => isObject(item) && !('widget' in item))
    .flatMap((/** @type {any} */ item) => {
      const { name, fallback } = item;
      const option = `fields.${name}.fallback`;
      const args = { kind: /** @type {const} */ ('path'), scope: /** @type {const} */ ('own') };

      return Array.isArray(fallback)
        ? fallback.map((_item, index) => slot(fallback, index, option, args))
        : [slot(item, 'fallback', option, args)];
    });

/**
 * Get the slots of a field or variable type, other than those of its subfields.
 * @param {Record<string, any>} field Field.
 * @returns {Slot[]} Slots.
 */
export const getFieldSlots = (field) => {
  const { widget = 'string' } = field;
  const sub = /** @type {const} */ ('sub');

  return [
    ...getConditionSlots(field.condition),
    slot(field, 'summary', 'summary', {
      kind: 'template',
      scope: sub,
      templateSpecials: ['slug', 'locale'],
    }),
    slot(field, 'thumbnail', 'thumbnail', { kind: 'path', scope: sub }),
    slot(field, 'map_key_field', 'map_key_field', { kind: 'path', scope: sub }),
    ...(widget === 'list'
      ? [slot(toObject(field.sort_by), 'field', 'sort_by.field', { kind: 'path', scope: sub })]
      : []),
    ...(widget === 'compute'
      ? [slot(field, 'value', 'value', { kind: 'template', scope: 'own', prefixedOnly: true })]
      : []),
    ...(widget === 'relation' ? getRelationSlots(field) : []),
    ...(widget === 'seo' ? getSeoSlots(field) : []),
    ...getMediaSlots(field, 'own'),
  ];
};

/**
 * Get the slots of the `thumbnail` option, which names a field or a list of fields. A path starting
 * with a slash is a template like `preview_path`.
 * @param {Record<string, any>} owner Collection or file.
 * @returns {Slot[]} Slots.
 */
const getThumbnailSlots = (owner) => {
  const { thumbnail } = owner;
  const isList = Array.isArray(thumbnail);

  return (isList ? thumbnail : [thumbnail]).map((value, index) =>
    slot(
      isList ? thumbnail : owner,
      /** @type {any} */ (isList ? index : 'thumbnail'),
      'thumbnail',
      {
        kind: typeof value === 'string' && value.startsWith('/') ? 'template' : 'path',
        scope: 'own',
        templateSpecials: PATH_SPECIALS,
      },
    ),
  );
};

/**
 * Get the slots of the options of a collection file or singleton.
 * @param {Record<string, any>} file File.
 * @returns {Slot[]} Slots.
 */
export const getFileSlots = (file) => {
  const path = /** @type {const} */ ('both');
  const template = { kind: /** @type {const} */ ('template'), templateSpecials: PATH_SPECIALS };

  return [
    slot(file, 'summary', 'summary', {
      kind: 'template',
      scope: 'own',
      templateSpecials: SUMMARY_SPECIALS,
    }),
    slot(file, 'preview_path', 'preview_path', { ...template, scope: path }),
    slot(file, 'link_path', 'link_path', { ...template, scope: path }),
    slot(file, 'preview_path_date_field', 'preview_path_date_field', { kind: 'path', scope: path }),
    ...getThumbnailSlots(file),
    ...getMediaSlots(file, 'own'),
  ];
};

/**
 * Get the slots of the `commit_messages` option.
 * @param {any} messages Messages. Anything but an object is taken as an empty one.
 * @param {string} prefix Start of the option names.
 * @param {'own' | 'both'} scope Fields the templates are relative to.
 * @returns {Slot[]} Slots.
 */
const getCommitMessageSlots = (messages, prefix, scope) =>
  Object.keys(toObject(messages)).map((key) =>
    slot(messages, key, `${prefix}commit_messages.${key}`, {
      kind: 'template',
      scope,
      prefixedOnly: true,
    }),
  );

/**
 * Get the slots of the options that apply to every collection.
 * @param {Record<string, any>} config Configuration, or an asset collection.
 * @returns {Slot[]} Slots.
 */
export const getGlobalSlots = (config) => [
  ...getMediaSlots(config, 'own'),
  ...getTagSlots(config),
  ...getCommitMessageSlots(config.backend?.commit_messages, 'backend.', 'own'),
];

/**
 * Get the slots of the options of a collection.
 * @param {Record<string, any>} collection Collection.
 * @returns {Slot[]} Slots.
 */
export const getCollectionSlots = (collection) => {
  const { slug, filter, nested, reorder, bulk_edit: bulkEdit } = collection;
  const slugOptions = toObject(slug);
  const slugArgs = { kind: /** @type {const} */ ('template'), scope: /** @type {const} */ ('own') };

  return [
    slot(collection, 'identifier_field', 'identifier_field', { kind: 'path', scope: 'own' }),
    slot(collection, 'aliases_field', 'aliases_field', { kind: 'path', scope: 'own' }),
    slot(collection, 'permalink_field', 'permalink_field', { kind: 'path', scope: 'own' }),
    slot(collection, 'slug_field', 'slug_field', { kind: 'path', scope: 'own' }),
    typeof slug === 'string'
      ? slot(collection, 'slug', 'slug', { ...slugArgs, templateSpecials: SLUG_SPECIALS })
      : slot(slugOptions, 'template', 'slug.template', {
          ...slugArgs,
          templateSpecials: SLUG_SPECIALS,
        }),
    slot(collection, 'path', 'path', { ...slugArgs, templateSpecials: SLUG_SPECIALS }),
    slot(toObject(nested), 'summary', 'nested.summary', {
      ...slugArgs,
      templateSpecials: SUMMARY_SPECIALS,
    }),
    slot(toObject(filter), 'field', 'filter.field', {
      kind: 'path',
      scope: 'own',
      specials: METADATA_KEYS,
    }),
    slot(toObject(reorder), 'key', 'reorder.key', { kind: 'path', scope: 'own' }),
    ...toList(collection.search_fields).map((_item, index) =>
      slot(collection.search_fields, index, 'search_fields', {
        kind: 'path',
        scope: 'own',
        specials: VIEW_SPECIALS,
      }),
    ),
    ...getItemSlots(toObject(bulkEdit).fields, {
      option: 'bulk_edit.fields',
      kind: 'path',
      scope: 'own',
    }),
    ...getCommitMessageSlots(collection.commit_messages, '', 'both'),
    ...getViewSlots(collection, ''),
    ...toList(toObject(nested).folders)
      .filter(isObject)
      .flatMap((/** @type {any} */ folder) => [
        slot(folder, 'summary', `nested.folders.${folder.path}.summary`, {
          ...slugArgs,
          templateSpecials: SUMMARY_SPECIALS,
        }),
        ...getViewSlots(folder, `nested.folders.${folder.path}.`),
      ]),
    ...getFileSlots(collection),
  ];
};

/**
 * Get the slots of the options of an index file.
 * @param {Record<string, any>} indexFile Index file.
 * @returns {Slot[]} Slots.
 */
export const getIndexFileSlots = (indexFile) => [
  slot(indexFile, 'summary', 'index_file.summary', {
    kind: 'template',
    scope: 'index',
    templateSpecials: SUMMARY_SPECIALS,
  }),
];
