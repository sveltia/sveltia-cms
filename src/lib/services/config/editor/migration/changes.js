/**
 * Find out what the fields changed in the configuration editor mean for the stored content. Each
 * field is told apart by the ID that `markOrigins()` gave it, so a renamed field isn’t mistaken for
 * a deleted one and a new one.
 */

import { canFillField, resolveField } from '$lib/services/config/editor/migration/defaults';
import { getHolders } from '$lib/services/config/editor/migration/holders';
import {
  getChildNodes,
  getFieldNodes,
  getShape,
  getSingleNodes,
  getTypeNodes,
} from '$lib/services/config/editor/migration/tree';
import { TOML_FORMATS } from '$lib/services/contents/file/constants';

/**
 * @import { FieldHolder } from '$lib/services/config/editor/migration/holders';
 * @import { FieldNode } from '$lib/services/config/editor/migration/tree';
 * @import { ContentFieldChange, ContentPathStep } from '$lib/types/private';
 */

/**
 * Where the fields being compared are.
 * @typedef {object} CompareContext
 * @property {ContentPathStep[]} path Steps to the object holding the fields.
 * @property {string[]} oldLabel Names of the parent fields as they are.
 * @property {string[]} newLabel Names of the parent fields after the edit.
 * @property {string} chain IDs of the parent fields.
 */

/**
 * Get the ID a node is listed under in a chain of parents.
 * @param {string} chain Chain of the parent.
 * @param {FieldNode} node Node.
 * @returns {string} Chain.
 */
const extendChain = (chain, { origin, name }) => `${chain}/${origin ?? `?${name}`}`;

/**
 * Get the places of every field in a holder, as the chains of its parents.
 * @param {Record<string, any>} config Configuration.
 * @param {FieldNode[]} nodes Top-level fields.
 * @returns {Map<string, Set<string>>} Chains by ID.
 */
const getPlaces = (config, nodes) => {
  /** @type {Map<string, Set<string>>} */
  const places = new Map();

  /**
   * Record the places of some fields and everything below them.
   * @param {FieldNode[]} list Fields.
   * @param {string} chain Chain of their parent.
   */
  const visit = (list, chain) => {
    list.forEach((node) => {
      const { origin } = node;

      if (origin !== undefined) {
        places.set(origin, (places.get(origin) ?? new Set()).add(chain));
      }

      visit(getChildNodes(config, node), extendChain(chain, node));
    });
  };

  visit(nodes, '');

  return places;
};

/**
 * Check whether a file of a holder is written as TOML, which can’t have a list at its root.
 * @param {FieldHolder} info Holder.
 * @returns {boolean} Result.
 */
const isTomlHolder = ({ holder, collection }) => {
  const format = holder.format ?? collection.format;

  return format === undefined
    ? (holder.extension ?? collection.extension) === 'toml' || !!holder.file?.endsWith('.toml')
    : TOML_FORMATS.includes(format);
};

/**
 * Get the field whose value is the whole file of a holder, saved with the `root` option.
 * @param {FieldHolder} info Holder.
 * @param {FieldNode[]} nodes Top-level fields.
 * @returns {FieldNode | undefined} Field.
 */
const getRootNode = (info, nodes) => {
  const [node] = nodes;

  if (nodes.length !== 1 || node.item.root !== true) {
    return undefined;
  }

  const { widget, map_key_field: mapKey } = node.item;

  return widget === 'keyvalue' || (widget === 'list' && (mapKey || !isTomlHolder(info)))
    ? node
    : undefined;
};

/**
 * Get the name of the property the body of a front matter file is stored under.
 * @param {FieldHolder} info Holder.
 * @returns {string} Property name.
 */
const getBodyKey = ({ holder, collection }) =>
  (holder.body_field ?? collection.body_field)?.key ?? 'body';

/**
 * Compare the fields of one holder.
 * @param {object} args Arguments.
 * @param {Record<string, any>} args.original Original configuration.
 * @param {Record<string, any>} args.config Edited configuration.
 * @param {FieldHolder} args.from Original holder.
 * @param {FieldHolder} args.to Edited holder.
 * @param {Map<string, ContentFieldChange>} args.changes Changes found, by ID.
 */
const compareHolder = ({ original, config, from, to, changes }) => {
  const oldTop = getFieldNodes(original, from.holder);
  const newTop = getFieldNodes(config, to.holder);
  const oldPlaces = getPlaces(original, oldTop);
  const newPlaces = getPlaces(config, newTop);
  const { collectionName, fileName, isIndexFile } = from;
  const oldBodyKey = getBodyKey(from);
  const newBodyKey = getBodyKey(to);

  /**
   * Add a change.
   * @param {Pick<ContentFieldChange, 'type' | 'path' | 'key' | 'label' | 'newKey' | 'typeName'
   * | 'field' | 'siblingKeys' | 'newLabel'>} change Change.
   */
  const add = (change) => {
    const { type, path, key, newKey, typeName } = change;

    const id = JSON.stringify([
      type,
      collectionName,
      fileName,
      isIndexFile,
      path,
      key,
      newKey,
      typeName,
    ]);

    changes.set(id, {
      id,
      collectionName,
      ...(fileName === undefined ? {} : { fileName }),
      ...(isIndexFile ? { isIndexFile } : {}),
      ...change,
    });
  };

  /**
   * Check whether a field has been moved to another parent: it has a new place, and no longer one
   * of its old ones.
   * @param {string | undefined} origin ID.
   * @returns {boolean} Result.
   */
  const isMoved = (origin) => {
    const before = oldPlaces.get(/** @type {string} */ (origin));
    const after = newPlaces.get(/** @type {string} */ (origin));

    return !!before && !!after && !after.isSubsetOf(before) && !before.isSubsetOf(after);
  };

  /**
   * Compare the fields in the same parent.
   * @param {FieldNode[]} oldNodes Fields as they are.
   * @param {FieldNode[]} newNodes Fields after the edit.
   * @param {CompareContext} ctx Where they are.
   */
  const compareNodes = (oldNodes, newNodes, ctx) => {
    const { path, oldLabel, newLabel } = ctx;
    const oldByOrigin = new Map(oldNodes.map((node) => [node.origin, node]));
    const newByOrigin = new Map(newNodes.map((node) => [node.origin, node]));
    const oldNames = new Set(oldNodes.map(({ name }) => name));
    const newNames = new Set(newNodes.map(({ name }) => name));
    /**
     * Check whether a field wasn’t in the parent before.
     * @param {FieldNode} node Node.
     * @returns {boolean} Result.
     */
    const isNew = (node) => !oldByOrigin.has(node.origin);

    // Names taken over by a renamed field
    const takenNames = new Set(
      newNodes
        .filter((node) => !isNew(node) && oldByOrigin.get(node.origin)?.name !== node.name)
        .map(({ name }) => name),
    );

    oldNodes.forEach((node) => {
      const { name, origin } = node;
      const next = newByOrigin.get(origin);
      const label = [...oldLabel, name].join('.');

      if (next) {
        const isBody = !path.length && name === oldBodyKey && next.name === newBodyKey;

        if (name !== next.name && !isBody) {
          add({
            type: 'rename',
            path,
            key: name,
            newKey: next.name,
            label,
            newLabel: [...newLabel, next.name].join('.'),
          });
        }

        // eslint-disable-next-line no-use-before-define
        compareChildren(node, next, ctx);
      } else if (!isMoved(origin) && !(newNames.has(name) && !takenNames.has(name))) {
        add({ type: 'remove', path, key: name, label });
      }
    });

    newNodes
      .filter((node) => isNew(node) && !oldNames.has(node.name) && !isMoved(node.origin))
      .filter((node) => canFillField(config, node))
      .forEach((node) => {
        add({
          type: 'fill',
          path,
          key: node.name,
          field: resolveField(config, node),
          siblingKeys: [...newNames],
          label: [...oldLabel, node.name].join('.'),
        });
      });
  };

  /**
   * Get the property names the subfields of a List field are stored under, without the one whose
   * value is the key of a map.
   * @param {FieldNode[]} oldNodes Subfields as they are.
   * @param {FieldNode[]} newNodes Subfields after the edit.
   * @param {string | undefined} oldKey The original `map_key_field` option.
   * @param {string | undefined} newKey The edited `map_key_field` option.
   * @returns {[FieldNode[], FieldNode[]]} Subfields.
   */
  const withoutMapKey = (oldNodes, newNodes, oldKey, newKey) => {
    const keyOrigin = oldNodes.find(({ name }) => name === oldKey)?.origin;

    return [
      oldNodes.filter(({ name }) => name !== oldKey),
      newNodes.filter(
        ({ name, origin }) => name !== newKey && !(keyOrigin !== undefined && origin === keyOrigin),
      ),
    ];
  };

  /**
   * Check whether a List field is stored as a map before and after, or neither, with the same
   * subfield as the key.
   * @param {FieldNode[]} oldNodes Subfields as they are.
   * @param {FieldNode[]} newNodes Subfields after the edit.
   * @param {string | undefined} oldKey The original `map_key_field` option.
   * @param {string | undefined} newKey The edited `map_key_field` option.
   * @returns {boolean} Result.
   */
  const hasSameMapKey = (oldNodes, newNodes, oldKey, newKey) => {
    if (!oldKey || !newKey) {
      return !oldKey && !newKey;
    }

    const keyOrigin = oldNodes.find(({ name }) => name === oldKey)?.origin;

    return (
      oldKey === newKey ||
      newNodes.some(({ name, origin }) => name === newKey && origin === keyOrigin)
    );
  };

  /**
   * Compare the variable types of a List or Object field.
   * @param {FieldNode} oldNode Field as it is.
   * @param {FieldNode} newNode Field after the edit.
   * @param {object} args Arguments.
   * @param {string} args.key Property holding the value of the field.
   * @param {'object' | 'list'} args.kind What the property holds.
   * @param {boolean} [args.root] Whether the file is the value itself.
   * @param {CompareContext} args.ctx Where the field is, its ID included in the chain.
   */
  const compareTypes = (oldNode, newNode, { key, kind, root, ctx }) => {
    const { typeKey = 'type', map_key_field: oldKey } = oldNode.item;
    const { typeKey: newTypeKey = 'type', map_key_field: newKey } = newNode.item;
    const oldTypes = getTypeNodes(original, oldNode);
    const newTypes = getTypeNodes(config, newNode);
    const oldFields = oldTypes.map((type) => getFieldNodes(original, type.item, type.includes));
    const newFields = newTypes.map((type) => getFieldNodes(config, type.item, type.includes));

    if (
      typeKey !== newTypeKey ||
      !hasSameMapKey(oldFields.flat(), newFields.flat(), oldKey, newKey)
    ) {
      return;
    }

    const step = {
      key,
      kind: oldKey ? /** @type {const} */ ('map') : kind,
      ...(root ? { root } : {}),
    };

    oldTypes.forEach((type, index) => {
      const nextIndex = newTypes.findIndex(({ origin }) => origin === type.origin);

      if (nextIndex < 0) {
        return;
      }

      const next = newTypes[nextIndex];
      const oldLabel = [...ctx.oldLabel.slice(0, -1), `${ctx.oldLabel.at(-1)}<${type.name}>`];
      const newLabel = [...ctx.newLabel.slice(0, -1), `${ctx.newLabel.at(-1)}<${next.name}>`];

      if (type.name !== next.name) {
        add({
          type: 'rename_type',
          path: [...ctx.path, step],
          key: typeKey,
          newKey: next.name,
          typeName: type.name,
          label: oldLabel.join('.'),
          newLabel: newLabel.join('.'),
        });
      }

      const [oldNodes, newNodes] = withoutMapKey(
        oldFields[index],
        newFields[nextIndex],
        oldKey,
        newKey,
      );

      compareNodes(oldNodes, newNodes, {
        path: [...ctx.path, { ...step, typeKey, typeName: type.name }],
        oldLabel,
        newLabel,
        chain: extendChain(ctx.chain, type),
      });
    });
  };

  /**
   * Compare what’s below a field that is still there, unless how it’s stored has changed.
   * @param {FieldNode} oldNode Field as it is.
   * @param {FieldNode} newNode Field after the edit.
   * @param {CompareContext} ctx Where the field is.
   * @param {boolean} [root] Whether the file is the value of the field itself.
   */
  const compareChildren = (oldNode, newNode, ctx, root = false) => {
    const shape = getShape(oldNode);

    if (shape !== getShape(newNode)) {
      return;
    }

    const { name } = oldNode;

    const inner = {
      path: ctx.path,
      oldLabel: [...ctx.oldLabel, name],
      newLabel: [...ctx.newLabel, newNode.name],
      chain: extendChain(ctx.chain, oldNode),
    };

    /**
     * Get the context for the fields of the objects held by the field.
     * @param {'object' | 'list' | 'map'} kind What the property holds.
     * @returns {CompareContext} Context.
     */
    const below = (kind) => ({
      ...inner,
      path: [...ctx.path, { key: name, kind, ...(root ? { root } : {}) }],
    });

    if (shape === 'object') {
      compareNodes(
        getChildNodes(original, oldNode),
        getChildNodes(config, newNode),
        below('object'),
      );
    } else if (shape === 'list:fields') {
      const oldNodes = getChildNodes(original, oldNode);
      const newNodes = getChildNodes(config, newNode);
      const { map_key_field: oldKey } = oldNode.item;
      const { map_key_field: newKey } = newNode.item;

      if (hasSameMapKey(oldNodes, newNodes, oldKey, newKey)) {
        compareNodes(
          ...withoutMapKey(oldNodes, newNodes, oldKey, newKey),
          below(oldKey ? 'map' : 'list'),
        );
      }
    } else if (shape === 'list:field') {
      const [single] = getSingleNodes(original, oldNode);
      const [newSingle] = getSingleNodes(config, newNode);

      // The name of the single subfield isn’t stored, so only what it holds matters
      if (!single || !newSingle || single.origin !== newSingle.origin) {
        return;
      }

      const singleShape = getShape(single);

      if (singleShape !== getShape(newSingle)) {
        return;
      }

      const singleCtx = { ...inner, chain: extendChain(inner.chain, single) };

      if (singleShape === 'object') {
        compareNodes(getChildNodes(original, single), getChildNodes(config, newSingle), {
          ...singleCtx,
          path: below('list').path,
        });
      } else if (singleShape === 'types') {
        compareTypes(single, newSingle, { key: name, kind: 'list', root, ctx: singleCtx });
      }
    } else if (shape === 'types' || shape === 'list:types') {
      const kind = shape === 'types' ? 'object' : 'list';

      compareTypes(oldNode, newNode, { key: name, kind, root, ctx: inner });
    }
  };

  const ctx = { path: [], oldLabel: [], newLabel: [], chain: '' };
  const oldRoot = getRootNode(from, oldTop);
  const newRoot = getRootNode(to, newTop);

  if (oldRoot || newRoot) {
    // Only what’s below the list can change without changing the file as a whole
    if (oldRoot && newRoot && oldRoot.origin === newRoot.origin) {
      compareChildren(oldRoot, newRoot, ctx, true);
    }
  } else {
    compareNodes(oldTop, newTop, ctx);
  }
};

/**
 * Get what the fields changed in the configuration editor mean for the stored content.
 * @param {object} args Arguments.
 * @param {Record<string, any>} args.original Configuration read from the file, marked with
 * `markOrigins()`.
 * @param {Record<string, any>} args.config Edited copy of it.
 * @returns {ContentFieldChange[]} Changes.
 */
export const getContentChanges = ({ original, config }) => {
  /** @type {Map<string, ContentFieldChange>} */
  const changes = new Map();
  const edited = new Map(getHolders(config, { sharedIndex: true }).map((info) => [info.key, info]));

  getHolders(original).forEach((from) => {
    // Everything in the original configuration has an ID
    const to = edited.get(from.key);

    if (to) {
      compareHolder({ original, config, from, to, changes });
    }
  });

  return [...changes.values()];
};
