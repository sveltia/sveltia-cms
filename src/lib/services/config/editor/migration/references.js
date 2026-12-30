/**
 * Update the options of the configuration that refer to a field renamed in the configuration editor
 * with its new name.
 */

import { isObject } from '@sveltia/utils/object';

import { getCollectionItems } from '$lib/services/config/collection-holders';
import { createDefaultCollector } from '$lib/services/config/editor/migration/default-values';
import { nameImplicitFields } from '$lib/services/config/editor/migration/implicit-fields';
import { getSubRoot, getTopRoot } from '$lib/services/config/editor/migration/key-paths';
import { getOrigin } from '$lib/services/config/editor/migration/origins';
import {
  createCollector,
  getValues,
} from '$lib/services/config/editor/migration/reference-collector';
import {
  createConditionScope,
  createReferenceContext,
  createScope,
  createTargetScope,
  getFields,
  getTop,
} from '$lib/services/config/editor/migration/reference-scopes';
import {
  getCollectionSlots,
  getFieldSlots,
  getFileSlots,
  getGlobalSlots,
  getIndexFileSlots,
} from '$lib/services/config/editor/migration/slots';
import { getChildNodes } from '$lib/services/config/editor/migration/tree';
import { cloneConfig } from '$lib/services/config/editor/session';
import {
  isCompanionCollectionName,
  parseCompanionCollectionName,
} from '$lib/services/contents/collection/companion-names';
import { SINGLETONS_COLLECTION_NAME } from '$lib/services/contents/collection/constants';

/**
 * @import { FieldHolder } from '$lib/services/config/editor/migration/holders';
 * @import {
 * HolderFields,
 * NameScope,
 * ReferenceContext,
 * } from '$lib/services/config/editor/migration/reference-scopes';
 * @import { Slot, SlotScope } from '$lib/services/config/editor/migration/slots';
 * @import { FieldNode } from '$lib/services/config/editor/migration/tree';
 * @import { ConfigReferenceChange } from '$lib/types/private';
 */

/**
 * The versions of the configuration along with what has been found so far.
 * @typedef {ReferenceContext & {
 * collector: ReturnType<typeof createCollector>,
 * defaults: ReturnType<typeof createDefaultCollector>,
 * }} CollectorContext
 */

/**
 * Get the objects in a list of an option, which may not be valid yet.
 * @param {any} list List.
 * @returns {Record<string, any>[]} Objects.
 */
const getObjects = (list) =>
  /** @type {Record<string, any>[]} */ ((Array.isArray(list) ? list : []).filter(isObject));

/**
 * Note the references of an object.
 * @param {CollectorContext} ctx Context.
 * @param {object} args Arguments.
 * @param {Slot[]} args.slots Slots of the edited object.
 * @param {Slot[]} args.originals Slots of the original object.
 * @param {string} args.label Where the object is.
 * @param {(scope: Exclude<SlotScope, object>, value: unknown) => NameScope} args.getScope
 * Function giving the scope of a slot not referring to another collection.
 */
const addSlots = (ctx, { slots, originals, label, getScope }) => {
  const values = getValues(originals);

  slots.forEach((slot) => {
    const scope =
      typeof slot.scope === 'string'
        ? getScope(slot.scope, /** @type {any} */ (slot.target)[slot.key])
        : createTargetScope(ctx, slot.scope);

    if (scope) {
      ctx.collector.register(slot, label, scope, values.get(slot.option) ?? new Set());
    }
  });
};

/**
 * Note the references of the fields of a holder.
 * @param {CollectorContext} ctx Context.
 * @param {HolderFields} fields Fields of the holder.
 * @param {string} label Where the holder is.
 */
const visitHolder = (ctx, { from, to }, label) => {
  const { original, next } = ctx;
  /** @type {Map<string, { node: FieldNode, levels: FieldNode[][] }>} */
  const places = new Map();

  /**
   * Index the original fields by ID, for those that have been moved.
   * @param {FieldNode[]} nodes Fields.
   * @param {FieldNode[][]} levels Lists above them.
   */
  const index = (nodes, levels) => {
    const inner = nodes.some(({ isType }) => isType) ? levels : [...levels, nodes];

    nodes.forEach((node) => {
      const { origin } = node;

      if (origin !== undefined && !places.has(origin)) {
        places.set(origin, { node, levels: inner });
      }

      index(getChildNodes(original, node), inner);
    });
  };

  /**
   * Note the references of some fields and everything below them.
   * @param {FieldNode[]} nodes Edited fields.
   * @param {FieldNode[]} oldNodes Original fields in the same place.
   * @param {FieldNode[][]} levels Edited lists above them.
   * @param {FieldNode[][]} oldLevels Original ones.
   * @param {string} path Where the fields are.
   */
  const visit = (nodes, oldNodes, levels, oldLevels, path) => {
    const isTypeList = nodes.some(({ isType }) => isType);
    const inner = isTypeList ? levels : [...levels, nodes];
    const oldInner = isTypeList ? oldLevels : [...oldLevels, oldNodes];

    nodes.forEach((node) => {
      const same = oldNodes.find(({ origin }) => origin === node.origin);
      const moved = same ? undefined : places.get(/** @type {string} */ (node.origin));
      const old = same ?? moved?.node;
      const nodeLevels = moved?.levels ?? oldInner;
      const nodePath = `${path}.${node.name}`;

      if (old) {
        ctx.defaults.register(node, old, nodePath);
      }

      addSlots(ctx, {
        slots: getFieldSlots(node.raw),
        originals: old ? getFieldSlots(old.raw) : [],
        label: nodePath,
        /**
         * Get the scope of a slot.
         * @param {Exclude<SlotScope, object>} scope Scope.
         * @returns {NameScope} Scope.
         */
        getScope: (scope) => {
          if (scope === 'level') {
            return createConditionScope(ctx, nodeLevels, inner);
          }

          return scope === 'sub'
            ? createScope(
                ctx,
                old ? getSubRoot(original, old) : getTopRoot([]),
                getSubRoot(next, node),
              )
            : createScope(ctx, getTopRoot(from), getTopRoot(to));
        },
      });

      visit(
        getChildNodes(next, node),
        old ? getChildNodes(original, old) : [],
        inner,
        nodeLevels,
        nodePath,
      );
    });
  };

  index(from, []);
  visit(to, from, [], [], `${label}.fields`);
};

/**
 * Note the references of the options of a collection, file or index file.
 * @param {CollectorContext} ctx Context.
 * @param {object} args Arguments.
 * @param {Slot[]} args.slots Slots.
 * @param {Slot[]} args.originals Original slots.
 * @param {string} args.label Where the object is.
 * @param {Record<'own' | 'index', HolderFields>} args.fields Fields the slots are relative to.
 */
const visitOptions = (ctx, { slots, originals, label, fields }) => {
  const { own, index } = fields;

  addSlots(ctx, {
    slots,
    originals,
    label,
    /**
     * Get the scope of a slot.
     * @param {Exclude<SlotScope, object>} scope Scope.
     * @returns {NameScope} Scope.
     */
    getScope: (scope) => {
      const parts = scope === 'both' ? [own, index] : [scope === 'index' ? index : own];

      return createScope(
        ctx,
        getTopRoot(parts.flatMap((part) => part.from)),
        getTopRoot(parts.flatMap((part) => part.to)),
      );
    },
  });
};

/**
 * Get the label of a holder.
 * @param {FieldHolder} info Holder.
 * @returns {string} Label.
 */
const getLabel = ({ collectionName, fileName, isIndexFile }) => {
  if (collectionName === SINGLETONS_COLLECTION_NAME) {
    return `singletons.${fileName}`;
  }

  const companion = parseCompanionCollectionName(collectionName);

  if (companion) {
    return `collections.${companion.parentName}.companion_files.${companion.companionName}`;
  }

  const base = `collections.${collectionName}`;

  if (isIndexFile) {
    return `${base}.index_file`;
  }

  return fileName === undefined ? base : `${base}.files.${fileName}`;
};

/**
 * Note the references of the fields of every holder, and of the options of the collection files.
 * @param {CollectorContext} ctx Context.
 */
const visitHolders = (ctx) => {
  ctx.newHolders.forEach((info) => {
    const { collection, holder, isIndexFile, fileName } = info;
    const before = ctx.oldByKey.get(info.key);
    const fields = getFields(ctx, info);

    // An index file without fields of its own shares those of the collection
    if (holder !== collection || !isIndexFile) {
      visitHolder(ctx, fields, getLabel(info));
    }

    if (fileName !== undefined) {
      visitOptions(ctx, {
        slots: getFileSlots(holder),
        originals: before ? getFileSlots(before.holder) : [],
        label: getLabel(info),
        fields: { own: fields, index: fields },
      });
    }
  });
};

/**
 * Note the references of the options of the collections and their index files.
 * @param {CollectorContext} ctx Context.
 */
const visitCollections = (ctx) => {
  getCollectionItems(ctx.next, 'collections').forEach((collection) => {
    const infos = ctx.newHolders.filter((info) => info.collection === collection);
    const main = infos.find((info) => !info.isIndexFile && info.fileName === undefined);
    const indexInfo = infos.find((info) => info.isIndexFile);

    // A file collection’s options apply to all its files
    const files = infos
      .filter((info) => info.fileName !== undefined)
      .map((info) => getFields(ctx, info));

    const before = getCollectionItems(ctx.original, 'collections').find(
      (item) => getOrigin(item) === getOrigin(collection),
    );

    const own = main
      ? getFields(ctx, main)
      : {
          from: files.flatMap(({ from }) => from),
          to: files.flatMap(({ to }) => to),
        };

    const index = indexInfo ? getFields(ctx, indexInfo) : own;
    const label = `collections.${collection.name}`;

    visitOptions(ctx, {
      slots: getCollectionSlots(collection),
      originals: before ? getCollectionSlots(before) : [],
      label,
      fields: { own, index },
    });

    if (indexInfo) {
      visitOptions(ctx, {
        slots: getIndexFileSlots(collection.index_file),
        originals: before?.index_file ? getIndexFileSlots(before.index_file) : [],
        label,
        fields: { own, index },
      });
    }
  });
};

/**
 * Note the references of the options that apply to every collection.
 * @param {CollectorContext} ctx Context.
 */
const visitGlobalOptions = (ctx) => {
  const { original, next, oldHolders, newHolders } = ctx;

  /**
   * Get the fields of the holders of both versions.
   * @param {(info: FieldHolder) => boolean} filter Holders to take.
   * @returns {HolderFields} Fields.
   */
  const getAllFields = (filter) => ({
    from: oldHolders.filter(filter).flatMap((info) => getTop(original, info)),
    to: newHolders.filter(filter).flatMap((info) => getTop(next, info)),
  });

  // Global options apply to every file, so all of them have to agree
  const globalFields = getAllFields(() => true);
  // Commit messages are those of entries, which only have the main file’s fields
  const entryFields = getAllFields((info) => !isCompanionCollectionName(info.collectionName));

  const globalSlots = [
    { item: next, old: original, label: '' },
    ...getObjects(next.asset_collections).map((item) => ({
      item,
      old: getObjects(original.asset_collections).find((other) => other.name === item.name),
      label: `asset_collections.${item.name}`,
    })),
  ];

  /**
   * Check whether a slot is of a commit message.
   * @param {Slot} slot Slot.
   * @returns {boolean} Result.
   */
  const isCommitMessage = ({ option }) => option.startsWith('backend.commit_messages.');

  globalSlots.forEach(({ item, old, label }) => {
    const slots = getGlobalSlots(item);
    const originals = old ? getGlobalSlots(old) : [];

    [
      { fields: entryFields, filter: isCommitMessage },
      {
        fields: globalFields,
        /**
         * Check whether a slot is of another option.
         * @param {Slot} slot Slot.
         * @returns {boolean} Result.
         */
        filter: (/** @type {Slot} */ slot) => !isCommitMessage(slot),
      },
    ].forEach(({ fields: { from, to }, filter }) => {
      addSlots(ctx, {
        slots: slots.filter(filter),
        originals: originals.filter(filter),
        label,
        /**
         * Get the scope of a slot.
         * @returns {NameScope} Scope.
         */
        getScope: () => createScope(ctx, getTopRoot(from), getTopRoot(to)),
      });
    });
  });
};

/**
 * Update the options that refer to renamed fields with their new names. An option that still has
 * the value in the file is read against the fields as they were, so swapped names are followed. An
 * option the user has changed is only updated if it refers to nothing any more.
 * @param {object} args Arguments.
 * @param {Record<string, any>} args.original Configuration read from the file, marked with
 * `markOrigins()`.
 * @param {Record<string, any>} args.config Edited copy of it, which isn’t changed.
 * @returns {{ config: Record<string, any>, references: ConfigReferenceChange[] }} Updated copy of
 * the configuration, and what has been updated.
 */
export const updateFieldReferences = ({ original, config }) => {
  const next = cloneConfig(config);
  const collector = createCollector();
  const context = createReferenceContext(original, next);
  const defaults = createDefaultCollector(context);
  const ctx = { ...context, collector, defaults };

  visitHolders(ctx);
  visitCollections(ctx);
  visitGlobalOptions(ctx);

  const references = collector
    .apply()
    // A global option has no prefix
    .map(({ option, ...rest }) => ({ option: option.replace(/^\./, ''), ...rest }));

  references.push(...defaults.apply());

  // Done last, as the options written here already have the new names
  ctx.newHolders.forEach((info) => {
    if (info.holder === info.collection && !info.isIndexFile) {
      references.push(...nameImplicitFields(info.collection, getFields(ctx, info)));
    }
  });

  return { config: next, references };
};
