/**
 * Work out which fields a name in an option of the configuration refers to, before and after the
 * edit.
 */

import { getHolders } from '$lib/services/config/editor/migration/holders';
import {
  getTopRoot,
  resolvesKeyPath,
  translateKeyPath,
} from '$lib/services/config/editor/migration/key-paths';
import { getFieldNodes } from '$lib/services/config/editor/migration/tree';
import { getRelationTargets } from '$lib/services/contents/fields/relation/helpers/targets';

/**
 * @import { FieldHolder } from '$lib/services/config/editor/migration/holders';
 * @import { KeyPathScope, Root } from '$lib/services/config/editor/migration/key-paths';
 * @import { SlotScope } from '$lib/services/config/editor/migration/slots';
 * @import { FieldNode } from '$lib/services/config/editor/migration/tree';
 */

/**
 * How to check and translate a name in the fields a slot is relative to.
 * @typedef {object} NameScope
 * @property {(name: string) => string | undefined} translate New name of the field the name
 * referred to, or `undefined` if it referred to none.
 * @property {(name: string) => boolean} resolves Whether the name refers to a field now.
 */

/**
 * The fields of a holder before and after the edit.
 * @typedef {object} HolderFields
 * @property {FieldNode[]} from Original top-level fields.
 * @property {FieldNode[]} to Edited top-level fields.
 */

/**
 * The two versions of the configuration being compared.
 * @typedef {object} ReferenceContext
 * @property {Record<string, any>} original Original configuration.
 * @property {Record<string, any>} next Copy of the edited configuration being updated.
 * @property {FieldHolder[]} oldHolders Holders in the original configuration.
 * @property {FieldHolder[]} newHolders Holders in the edited one.
 * @property {Map<string | undefined, FieldHolder>} oldByKey Original holders by ID.
 * @property {Map<string | undefined, FieldHolder>} newByKey Edited holders by ID.
 */

/**
 * Create a context.
 * @param {Record<string, any>} original Original configuration.
 * @param {Record<string, any>} next Copy of the edited configuration.
 * @returns {ReferenceContext} Context.
 */
export const createReferenceContext = (original, next) => {
  const oldHolders = getHolders(original, { sharedIndex: true });
  const newHolders = getHolders(next, { sharedIndex: true });

  return {
    original,
    next,
    oldHolders,
    newHolders,
    oldByKey: new Map(oldHolders.map((info) => [info.key, info])),
    newByKey: new Map(newHolders.map((info) => [info.key, info])),
  };
};

/**
 * Find the holder of a collection or collection file.
 * @param {FieldHolder[]} holders Holders.
 * @param {string} collectionName Collection name.
 * @param {string | undefined} fileName File name.
 * @returns {FieldHolder | undefined} Holder.
 */
const findHolder = (holders, collectionName, fileName) =>
  holders.find(
    (info) =>
      !info.isIndexFile && info.collectionName === collectionName && info.fileName === fileName,
  );

/**
 * Get the fields of a holder, which there may be none of.
 * @param {Record<string, any>} cfg Configuration.
 * @param {FieldHolder | undefined} info Holder.
 * @returns {FieldNode[]} Fields.
 */
export const getTop = (cfg, info) => (info ? getFieldNodes(cfg, info.holder) : []);

/**
 * Get the fields of a holder before and after the edit.
 * @param {ReferenceContext} ctx Context.
 * @param {FieldHolder} info Edited holder.
 * @returns {HolderFields} Fields.
 */
export const getFields = (ctx, info) => ({
  from: getTop(ctx.original, ctx.oldByKey.get(info.key)),
  to: getTop(ctx.next, info),
});

/**
 * Get the key paths scope of two sets of fields.
 * @param {ReferenceContext} ctx Context.
 * @param {Root} from Original root.
 * @param {Root} to Edited root.
 * @returns {KeyPathScope} Scope.
 */
const createKeyPathScope = (ctx, from, to) => ({
  original: ctx.original,
  config: ctx.next,
  from,
  to,
  /**
   * Get the scopes of what a Relation field refers to.
   * @param {Record<string, any>} side Configuration the field is from.
   * @param {FieldNode} node Field.
   * @returns {KeyPathScope[]} Scopes.
   */
  // eslint-disable-next-line no-use-before-define
  getTargets: (side, node) => getTargets(ctx, side, node),
});

/**
 * Get the scope of a slot relative to two sets of fields.
 * @param {ReferenceContext} ctx Context.
 * @param {Root} from Original root.
 * @param {Root} to Edited root.
 * @returns {NameScope} Scope.
 */
export const createScope = (ctx, from, to) => {
  const scope = createKeyPathScope(ctx, from, to);

  return {
    /**
     * Translate a name.
     * @param {string} name Name.
     * @returns {string | undefined} New name.
     */
    translate: (name) => translateKeyPath(scope, name),
    /**
     * Check a name.
     * @param {string} name Name.
     * @returns {boolean} Result.
     */
    resolves: (name) => resolvesKeyPath(scope, name),
  };
};

/**
 * Find the holders of what a Relation field or asset tag option refers to, before and after.
 * @param {ReferenceContext} ctx Context.
 * @param {Record<string, any>} side Configuration the names are from.
 * @param {string} collectionName Collection name.
 * @param {string | undefined} fileName File name.
 * @returns {[FieldHolder, FieldHolder] | undefined} Original and edited holders.
 */
const findTarget = (ctx, side, collectionName, fileName) => {
  const { original, oldHolders, newHolders, oldByKey, newByKey } = ctx;

  const [primary, secondary] =
    side === original ? [oldHolders, newHolders] : [newHolders, oldHolders];

  const found =
    findHolder(primary, collectionName, fileName) ??
    findHolder(secondary, collectionName, fileName);

  const before = found && oldByKey.get(found.key);
  const after = found && newByKey.get(found.key);

  return before && after ? [before, after] : undefined;
};

/**
 * Get the scopes of what a Relation field refers to.
 * @param {ReferenceContext} ctx Context.
 * @param {Record<string, any>} side Configuration the field is from.
 * @param {FieldNode} node Field.
 * @returns {KeyPathScope[]} Scopes.
 */
function getTargets(ctx, side, node) {
  return getRelationTargets(/** @type {any} */ (node.item)).flatMap(({ collection, file }) => {
    const holders = findTarget(ctx, side, collection, file);

    return holders
      ? [
          createKeyPathScope(
            ctx,
            getTopRoot(getTop(ctx.original, holders[0])),
            getTopRoot(getTop(ctx.next, holders[1])),
          ),
        ]
      : [];
  });
}

/**
 * Get the scope of a slot referring to another collection or file.
 * @param {ReferenceContext} ctx Context.
 * @param {Exclude<SlotScope, string>} target What is referred to.
 * @returns {NameScope | undefined} Scope.
 */
export const createTargetScope = (ctx, { collection, file }) => {
  const holders = findTarget(ctx, ctx.next, collection, file);

  if (!holders) {
    return undefined;
  }

  const [before, after] = holders;

  return createScope(
    ctx,
    getTopRoot(getTop(ctx.original, before)),
    getTopRoot(getTop(ctx.next, after)),
  );
};

/**
 * Get the scope of a condition rule, which refers to a field by name in the innermost list that
 * has it, looking outward.
 * @param {ReferenceContext} ctx Context.
 * @param {FieldNode[][]} fromLevels Original lists of fields, outermost first.
 * @param {FieldNode[][]} toLevels Edited ones.
 * @returns {NameScope} Scope.
 */
export const createConditionScope = (ctx, fromLevels, toLevels) => {
  /**
   * Find the innermost list with a field.
   * @param {FieldNode[][]} levels Lists.
   * @param {string} name Key path.
   * @returns {number} Index, or `-1`.
   */
  const findLevel = (levels, name) =>
    levels.findLastIndex((list) => list.some((node) => node.name === name.split('.')[0]));

  return {
    /**
     * Translate a name.
     * @param {string} name Name.
     * @returns {string | undefined} New name.
     */
    translate: (name) => {
      const index = findLevel(fromLevels, name);

      return index < 0
        ? undefined
        : createScope(
            ctx,
            getTopRoot(fromLevels[index]),
            getTopRoot(toLevels[index] ?? []),
          ).translate(name);
    },
    /**
     * Check a name.
     * @param {string} name Name.
     * @returns {boolean} Result.
     */
    resolves: (name) => {
      const index = findLevel(toLevels, name);

      return (
        index >= 0 && createScope(ctx, getTopRoot([]), getTopRoot(toLevels[index])).resolves(name)
      );
    },
  };
};
