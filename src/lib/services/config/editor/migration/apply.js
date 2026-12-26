/**
 * Apply the {@link ContentFieldChange changes} made to fields in the configuration editor to the
 * content parsed from a file. Everything here is pure: the content passed in is never modified.
 */

import { joinKeyPath } from '$lib/services/contents/file/value-sources';
import { isPlainObject, isValueEmpty } from '$lib/services/utils/object';

/**
 * @import { ContentFieldChange, ContentPathStep } from '$lib/types/private';
 */

/**
 * How a key path has moved, in segments. `to` is `null` for a value that’s gone.
 * @typedef {object} KeyPathMove
 * @property {string[]} from Segments in the content as it was.
 * @property {string[] | null} to Segments in the new content.
 */

/**
 * Object in the content that changes apply to.
 * @typedef {object} ChangeNode
 * @property {ContentPathStep} [step] Step leading to the object. None for the root.
 * @property {ContentFieldChange[]} changes Changes to the object.
 * @property {Map<string, ChangeNode>} children Objects below it, keyed by their step.
 */

/**
 * @typedef {object} ApplyResult
 * @property {any} content New content. It’s the content given if nothing has changed.
 * @property {boolean} changed Whether anything has changed.
 * @property {boolean} conflict Whether a rename would overwrite a value, so the content must not be
 * used.
 * @property {KeyPathMove[]} moves How key paths have moved.
 * @property {{ path: string[], change: ContentFieldChange }[]} filled Properties added.
 */

/**
 * State of a run of {@link applyChanges}.
 * @typedef {object} ApplyContext
 * @property {(change: ContentFieldChange) => { value: any } | undefined} getFillValue Function
 * giving the value to add for a `fill` change, or `undefined` if nothing is to be added.
 * @property {ApplyResult} result Result being built.
 */

/**
 * Build a tree of the changes, so the content is walked only once.
 * @param {ContentFieldChange[]} changes Changes.
 * @returns {ChangeNode} Root node.
 */
export const buildChangeTree = (changes) => {
  /** @type {ChangeNode} */
  const root = { changes: [], children: new Map() };

  changes.forEach((change) => {
    let node = root;

    change.path.forEach((step) => {
      const { key, kind, root: isRoot = false, typeKey, typeName } = step;
      const id = JSON.stringify([key, kind, isRoot, typeKey, typeName]);
      let child = node.children.get(id);

      if (!child) {
        child = { step, changes: [], children: new Map() };
        node.children.set(id, child);
      }

      node = child;
    });

    node.changes.push(change);
  });

  return root;
};

/**
 * Check whether an object is one the step of the node leads to, which is limited to a variable type
 * when the step says so.
 * @param {ChangeNode} node Node.
 * @param {any} value Object.
 * @returns {boolean} Result.
 */
const matchesType = ({ step }, value) => {
  const { typeKey, typeName } = /** @type {ContentPathStep} */ (step);

  return (
    typeName === undefined ||
    (isPlainObject(value) && value[/** @type {string} */ (typeKey)] === typeName)
  );
};

/**
 * Walk what a property holds on the way to the objects the changes apply to. A value of an
 * unexpected shape is left as is.
 * @param {ApplyContext} ctx Context.
 * @param {any} value Value.
 * @param {ChangeNode[]} nodes Nodes for the value.
 * @param {string[]} from Segments of the value in the content as it was.
 * @param {string[]} to Segments of the value in the new content.
 * @returns {any} New value, or the value given if nothing has changed.
 */
const walkValue = (ctx, value, nodes, from, to) => {
  /**
   * Walk an item of a list or map.
   * @param {any} item Item.
   * @param {string} key Index or map key.
   * @returns {any} New item.
   */
  const walkItem = (item, key) => {
    const itemNodes = nodes.filter(
      (node) => node.step?.kind !== 'object' && matchesType(node, item),
    );

    return itemNodes.length
      ? // eslint-disable-next-line no-use-before-define
        walkObject(ctx, item, itemNodes, [...from, key], [...to, key])
      : item;
  };

  if (Array.isArray(value)) {
    const items = value.map((item, index) => walkItem(item, String(index)));

    return items.every((item, index) => item === value[index]) ? value : items;
  }

  if (!isPlainObject(value)) {
    return value;
  }

  if (nodes.some((node) => node.step?.kind === 'map')) {
    const entries = Object.entries(value).map(([key, item]) => [key, walkItem(item, key)]);

    return entries.every(([key, item]) => item === value[key])
      ? value
      : Object.fromEntries(entries);
  }

  const objectNodes = nodes.filter(
    (node) => node.step?.kind === 'object' && matchesType(node, value),
  );

  // eslint-disable-next-line no-use-before-define
  return objectNodes.length ? walkObject(ctx, value, objectNodes, from, to) : value;
};

/**
 * Add the properties of the `fill` changes to an object, placing each after the closest preceding
 * field, or else before the closest following one, or at the end.
 * @param {ApplyContext} ctx Context.
 * @param {[string, any][]} entries Entries of the object, modified in place.
 * @param {ContentFieldChange[]} changes `fill` changes.
 * @param {string[]} to Segments of the object in the new content.
 * @returns {boolean} Whether anything has been added.
 */
const addFilledProperties = (ctx, entries, changes, to) => {
  /**
   * Get the position of a field among the siblings of the new one.
   * @param {ContentFieldChange} change Change.
   * @returns {number} Index.
   */
  const getOrder = ({ key, siblingKeys = [] }) => siblingKeys.indexOf(key);
  let added = false;

  // In the order of the fields, so each one can be placed after the one added before it
  [...changes]
    .sort((a, b) => getOrder(a) - getOrder(b))
    .forEach((change) => {
      const { key, siblingKeys = [] } = change;

      if (entries.some(([k]) => k === key)) {
        return;
      }

      const filled = ctx.getFillValue(change);

      if (!filled) {
        return;
      }

      /**
       * Find the position of a sibling in the object.
       * @param {string} sibling Name.
       * @returns {number} Index, or `-1`.
       */
      const findSibling = (sibling) => entries.findIndex(([k]) => k === sibling);
      const order = getOrder(change);
      const before = order < 0 ? [] : siblingKeys.slice(0, order).reverse();
      const after = order < 0 ? [] : siblingKeys.slice(order + 1);
      const previous = before.map(findSibling).find((index) => index > -1);
      const next = after.map(findSibling).find((index) => index > -1);
      const position = previous !== undefined ? previous + 1 : (next ?? entries.length);

      entries.splice(position, 0, [key, filled.value]);
      ctx.result.filled.push({ path: [...to, key], change });
      added = true;
    });

  return added;
};

/**
 * Apply the changes to an object.
 * @param {ApplyContext} ctx Context.
 * @param {any} object Object. Anything else is left as is.
 * @param {ChangeNode[]} nodes Nodes for the object.
 * @param {string[]} from Segments of the object in the content as it was.
 * @param {string[]} to Segments of the object in the new content.
 * @param {string[]} [skipKeys] Properties copied as they are.
 * @returns {any} New object, or the object given if nothing has changed.
 */
const walkObject = (ctx, object, nodes, from, to, skipKeys = []) => {
  if (!isPlainObject(object)) {
    return object;
  }

  const changes = nodes.flatMap((node) => node.changes);
  const childNodes = nodes.flatMap((node) => [...node.children.values()]);
  /** @type {Map<string, string>} */
  const renames = new Map();
  /** @type {Set<string>} */
  const removes = new Set();
  /** @type {ContentFieldChange[]} */
  const typeRenames = [];
  /** @type {Map<string, ContentFieldChange>} */
  const fills = new Map();
  /**
   * Check whether a property is one the changes can apply to.
   * @param {string} key Property name.
   * @returns {boolean} Result.
   */
  const has = (key) => !skipKeys.includes(key) && Object.hasOwn(object, key);

  changes.forEach((change) => {
    const { type, key, newKey, typeName } = change;

    if (type === 'fill') {
      fills.set(key, change);
    } else if (!has(key)) {
      // Nothing to move or remove
    } else if (type === 'rename' && newKey !== undefined && newKey !== key) {
      renames.set(key, newKey);
    } else if (type === 'remove') {
      removes.add(key);
    } else if (type === 'rename_type' && object[key] === typeName) {
      typeRenames.push(change);
    }
  });

  const targets = [...renames.values()];

  // A value is never overwritten: a target holding one has to be moved away or removed as well
  if (
    new Set(targets).size !== targets.length ||
    targets.some(
      (target) =>
        has(target) &&
        !renames.has(target) &&
        !removes.has(target) &&
        !isValueEmpty(object[target]),
    )
  ) {
    ctx.result.conflict = true;

    return object;
  }

  let changed = false;
  /** @type {[string, any][]} */
  const entries = [];

  Object.entries(object).forEach(([key, value]) => {
    if (skipKeys.includes(key)) {
      entries.push([key, value]);

      return;
    }

    // A removed property, or an empty one that another is renamed to
    if (removes.has(key) || (!renames.has(key) && targets.includes(key))) {
      ctx.result.moves.push({ from: [...from, key], to: null });
      changed = true;

      return;
    }

    const newKey = renames.get(key) ?? key;
    const nodesForKey = childNodes.filter(({ step }) => step?.key === key && !step.root);

    let newValue = nodesForKey.length
      ? walkValue(ctx, value, nodesForKey, [...from, key], [...to, newKey])
      : value;

    const typeRename = typeRenames.find((change) => change.key === key);

    if (typeRename) {
      newValue = typeRename.newKey;
    }

    // A renamed parent is covered by its own move
    if (newKey !== key) {
      ctx.result.moves.push({ from: [...from, key], to: [...to, newKey] });
    }

    changed ||= newKey !== key || newValue !== value;
    entries.push([newKey, newValue]);
  });

  const filled = addFilledProperties(ctx, entries, [...fills.values()], to);

  return changed || filled ? Object.fromEntries(entries) : object;
};

/**
 * Apply changes to the content of a locale in a file, or of an item in a list of entries.
 * @param {object} args Arguments.
 * @param {any} args.content Content.
 * @param {ContentFieldChange[]} args.changes Changes to the fields of the content.
 * @param {(change: ContentFieldChange) => { value: any } | undefined} [args.getFillValue] Function
 * giving the value of a `fill` change. Without one, nothing is added.
 * @param {string[]} [args.basePath] Segments of the content in the file, added to the moves.
 * @param {string[]} [args.skipKeys] Top-level properties of the content left as they are, e.g. the
 * locales held next to the default locale’s content.
 * @returns {ApplyResult} Result.
 */
export const applyChanges = ({
  content,
  changes,
  getFillValue = () => undefined,
  basePath = [],
  skipKeys = [],
}) => {
  /** @type {ApplyContext} */
  const ctx = {
    getFillValue,
    result: { content, changed: false, conflict: false, moves: [], filled: [] },
  };

  const tree = buildChangeTree(changes);
  // A list or map that is the content itself, saved with the `root` option of a List field
  const rootNodes = [...tree.children.values()].filter(({ step }) => step?.root);

  ctx.result.content = rootNodes.length
    ? walkValue(ctx, content, rootNodes, basePath, basePath)
    : walkObject(ctx, content, [tree], basePath, basePath, skipKeys);
  ctx.result.changed = ctx.result.content !== content;

  return ctx.result;
};

/**
 * Make the key path of a source map, which escapes dots, from segments.
 * @param {string[]} segments Segments.
 * @returns {string} Key path.
 */
const joinSourceKeyPath = (segments) =>
  segments.reduce((keyPath, key) => joinKeyPath(keyPath, key), '');

/**
 * Move the keys of a map of key paths, such as the source map of a file or the field comments,
 * along with the content.
 * @param {Record<string, any>} map Map keyed by key path.
 * @param {KeyPathMove[]} moves Moves.
 * @param {(segments: string[]) => string} [join] Function making a key path from segments, the same
 * way the keys of the map are made. Default: that of a source map.
 * @returns {Record<string, any>} New map.
 */
export const moveKeyPaths = (map, moves, join = joinSourceKeyPath) => {
  // A file storing all the entries of a collection can have thousands of moves and key paths, so
  // the moves are looked up rather than gone through for each key path
  const moved = new Map(moves.map(({ from, to }) => [join(from), to && join(to)]));

  return Object.fromEntries(
    Object.entries(map).flatMap(([keyPath, value]) => {
      // The deepest move covering the key path wins, as it includes those of its parents
      let from = keyPath;

      while (from && !moved.has(from)) {
        from = from.slice(0, Math.max(from.lastIndexOf('.'), 0));
      }

      const to = moved.get(from);

      if (to === undefined) {
        return [[keyPath, value]];
      }

      return to === null ? [] : [[`${to}${keyPath.slice(from.length)}`, value]];
    }),
  );
};
