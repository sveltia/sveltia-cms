/**
 * Follow the fields a key path refers to from the configuration as it was to the edited one, so the
 * key path can be written with their new names.
 */

import { getChildNodes, getFieldNodes, getShape } from '$lib/services/config/editor/migration/tree';
import { isNumeric } from '$lib/services/utils/number';

/**
 * @import { FieldNode } from '$lib/services/config/editor/migration/tree';
 */

/**
 * Field found by name, along with the nodes between it and the fields searched: variable types and
 * the single subfield of a List field, whose names a key path doesn’t have to give.
 * @typedef {{ node: FieldNode, via: FieldNode[] }} Entry
 */

/**
 * The fields a key path starts from, in one version of the configuration.
 * @typedef {object} Root
 * @property {Entry[]} start Fields a first name can refer to.
 * @property {FieldNode[]} direct The fields right below the object holding them.
 */

/**
 * @typedef {object} KeyPathScope
 * @property {Record<string, any>} original Original configuration.
 * @property {Record<string, any>} config Edited configuration.
 * @property {Root} from Where a key path starts, as it was.
 * @property {Root} to Where it starts after the edit.
 * @property {(config: Record<string, any>, node: FieldNode) => KeyPathScope[]} getTargets Function
 * giving the scopes of what a Relation field refers to, for a `.@` reference.
 */

/**
 * @typedef {object} Match
 * @property {FieldNode[]} chain Nodes from the start to the field, along with the field itself.
 * @property {Map<number, number>} names Index of the node in the chain named by each segment.
 * @property {Map<number, number>} types Index of the variable type node in the chain named by the
 * `<type>` annotation of each segment.
 */

/**
 * @typedef {object} State
 * @property {Match} match What has been matched.
 * @property {Entry[]} entries Fields the next name can refer to.
 * @property {boolean} opaque Whether the rest of the path isn’t made of field names.
 */

/**
 * Field types whose value has properties, such as the keys of a KeyValue field or the properties of
 * an Image or Video field, which aren’t fields.
 */
const VALUE_KEY_TYPES = ['keyvalue', 'code', 'datetime', 'image', 'seo', 'video'];

/**
 * Get the fields a name following a field can refer to.
 * @param {Record<string, any>} config Configuration.
 * @param {FieldNode} node Field.
 * @returns {Entry[]} Entries.
 */
export const getEntries = (config, node) => {
  const shape = getShape(node);
  const children = getChildNodes(config, node);

  if (shape === 'types' || shape === 'list:types') {
    return children.flatMap((type) =>
      getFieldNodes(config, type.item, type.includes).map((child) => ({
        node: child,
        via: [type],
      })),
    );
  }

  const entries = children.map((child) => ({ node: child, via: [] }));

  // The single subfield of a List field can be left out of a key path
  return shape === 'list:field'
    ? [
        ...entries,
        ...children.flatMap((single) =>
          getEntries(config, single)
            .filter((entry) => entry.node.name !== single.name)
            .map(({ node: child, via }) => ({ node: child, via: [single, ...via] })),
        ),
      ]
    : entries;
};

/**
 * Get the root of the key paths starting at some fields.
 * @param {FieldNode[]} nodes Fields.
 * @returns {Root} Root.
 */
export const getTopRoot = (nodes) => ({
  start: nodes.map((node) => ({ node, via: [] })),
  direct: nodes,
});

/**
 * Get the root of the key paths starting at the subfields of a field or variable type.
 * @param {Record<string, any>} config Configuration.
 * @param {FieldNode} node Field.
 * @returns {Root} Root.
 */
export const getSubRoot = (config, node) => ({
  start: getEntries(config, node),
  direct: getChildNodes(config, node),
});

/**
 * Match a segment of a key path with the fields found so far.
 * @param {Record<string, any>} config Configuration.
 * @param {State} state State.
 * @param {string} segment Segment.
 * @param {number} index Position of the segment.
 * @returns {State[]} New states, none if the path can’t be followed.
 */
const matchSegment = (config, state, segment, index) => {
  const [, name, type] = /** @type {RegExpMatchArray} */ (
    segment.match(/^([^<]*)(?:<([^>]*)>)?$/) ?? [segment, segment]
  );

  const { match, entries, opaque } = state;
  const last = match.chain.at(-1);
  /** @type {State[]} */
  let states = [state];

  if (opaque) {
    return states;
  }

  if (name && name !== '*' && !isNumeric(name)) {
    states = entries
      .filter(({ node }) => node.name === name)
      .map(({ node, via }) => ({
        match: {
          chain: [...match.chain, ...via, node],
          names: new Map(match.names).set(index, match.chain.length + via.length),
          types: match.types,
        },
        entries: getEntries(config, node),
        opaque: false,
      }));

    if (!states.length && last) {
      const { widget, typeKey = 'type' } = last.item;
      const shape = getShape(last);

      if (
        VALUE_KEY_TYPES.includes(widget) ||
        ((shape === 'types' || shape === 'list:types') && name === typeKey)
      ) {
        states = [{ match, entries: [], opaque: true }];
      }
    }
  }

  if (type === undefined) {
    return states;
  }

  return states.flatMap((current) => {
    const node = current.match.chain.at(-1);

    const typeNode =
      node && getChildNodes(config, node).find((child) => child.isType && child.name === type);

    return typeNode
      ? [
          {
            ...current,
            match: {
              ...current.match,
              chain: [...current.match.chain, typeNode],
              types: new Map(current.match.types).set(index, current.match.chain.length),
            },
            entries: getFieldNodes(config, typeNode.item, typeNode.includes).map((child) => ({
              node: child,
              via: [],
            })),
          },
        ]
      : [];
  });
};

/**
 * Find the fields a key path can refer to.
 * @param {Record<string, any>} config Configuration.
 * @param {Root} root Where the path starts.
 * @param {string} keyPath Key path.
 * @returns {Match[]} Matches, none if it refers to no field.
 */
const resolveKeyPath = (config, root, keyPath) =>
  keyPath
    .split('.')
    .reduce(
      (/** @type {State[]} */ states, segment, index) =>
        states.flatMap((state) => matchSegment(config, state, segment, index)),
      [
        {
          match: { chain: [], names: new Map(), types: new Map() },
          entries: root.start,
          opaque: false,
        },
      ],
    )
    .map(({ match }) => match)
    .filter(({ chain }) => chain.length);

/**
 * Find a field anywhere below some fields by ID, when it has been moved to another parent.
 * @param {Record<string, any>} config Configuration.
 * @param {FieldNode[]} nodes Fields.
 * @param {string} origin ID.
 * @param {string[]} [names] Names of the parents.
 * @returns {string[][]} Names of the path of each place the field is in.
 */
const findPaths = (config, nodes, origin, names = []) =>
  nodes.flatMap((node) => {
    const path = node.isType ? names : [...names, node.name];

    return [
      ...(node.origin === origin ? [path] : []),
      ...findPaths(config, getChildNodes(config, node), origin, path),
    ];
  });

/**
 * Write a key path with the new names of the fields it has been matched with.
 * @param {KeyPathScope} scope Scope.
 * @param {string} keyPath Key path as it was.
 * @param {Match} match Match.
 * @returns {string | undefined} New key path, or `undefined` if a field is gone.
 */
const translateMatch = ({ config, to }, keyPath, { chain, names, types }) => {
  let nodes = to.direct;
  /** @type {FieldNode[]} */
  const newChain = [];

  chain.every((node) => {
    const next = nodes.find(({ origin }) => origin === node.origin);

    if (next) {
      newChain.push(next);
      nodes = getChildNodes(config, next);
    }

    return !!next;
  });

  const segments = keyPath.split('.');

  if (newChain.length < chain.length) {
    // A field moved elsewhere can only be followed with a plain path
    const { origin } = /** @type {FieldNode} */ (chain.at(-1));

    const paths = [
      ...new Set(
        findPaths(config, to.direct, /** @type {string} */ (origin)).map((p) => p.join('.')),
      ),
    ];

    const isPlain = segments.every((s) => s !== '*' && !isNumeric(s) && !s.includes('<'));

    return isPlain && paths.length === 1 ? paths[0] : undefined;
  }

  return segments
    .map((segment, index) => {
      const nameIndex = names.get(index);
      const typeIndex = types.get(index);
      const base = segment.replace(/<[^>]*>$/, '');
      const annotation = segment.slice(base.length);

      return [
        nameIndex === undefined ? base : newChain[nameIndex].name,
        typeIndex === undefined ? annotation : `<${newChain[typeIndex].name}>`,
      ].join('');
    })
    .join('.');
};

/**
 * Get the names that can follow `.@` and don’t refer to a field.
 */
const REFERENCE_TAILS = ['slug', 'locale', 'value', 'label'];

/**
 * Get the Relation field a match refers to, which can be the single subfield of a List field.
 * @param {Record<string, any>} config Configuration.
 * @param {Match} match Match.
 * @returns {FieldNode | undefined} Field.
 */
const getRelationNode = (config, { chain }) => {
  const node = /** @type {FieldNode} */ (chain.at(-1));
  const [single] = getShape(node) === 'list:field' ? getChildNodes(config, node) : [node];

  return single?.item.widget === 'relation' ? single : undefined;
};

/**
 * Get the one value the results agree on, if any.
 * @param {(string | undefined)[]} results Results. `undefined` ones are ignored.
 * @returns {string | undefined} Value.
 */
export const getAgreed = (results) => {
  const values = [...new Set(results.filter((result) => result !== undefined))];

  return values.length === 1 ? values[0] : undefined;
};

/**
 * Get the new key path of the fields a key path referred to in the original configuration.
 * @param {KeyPathScope} scope Scope.
 * @param {string} keyPath Key path as it was.
 * @returns {string | undefined} New key path, or `undefined` if it referred to no field, to one
 * that is gone, or to fields that have gone different ways.
 */
export const translateKeyPath = (scope, keyPath) => {
  const at = keyPath.indexOf('.@');
  const head = at < 0 ? keyPath : keyPath.slice(0, at);
  const matches = resolveKeyPath(scope.original, scope.from, head);
  const newHead = getAgreed(matches.map((match) => translateMatch(scope, head, match)));

  if (at < 0 || newHead === undefined) {
    return newHead;
  }

  const tail = keyPath.slice(at + 2);

  if (REFERENCE_TAILS.includes(tail)) {
    return `${newHead}.@${tail}`;
  }

  const newTail = getAgreed(
    matches.flatMap((match) => {
      const relation = getRelationNode(scope.original, match);

      return relation
        ? scope.getTargets(scope.original, relation).map((target) => translateKeyPath(target, tail))
        : [];
    }),
  );

  return `${newHead}.@${newTail ?? tail}`;
};

/**
 * Check whether a key path refers to a field of the edited configuration.
 * @param {KeyPathScope} scope Scope.
 * @param {string} keyPath Key path.
 * @returns {boolean} Result.
 */
export const resolvesKeyPath = (scope, keyPath) => {
  const at = keyPath.indexOf('.@');
  const head = at < 0 ? keyPath : keyPath.slice(0, at);
  const matches = resolveKeyPath(scope.config, scope.to, head);

  if (at < 0 || !matches.length) {
    return !!matches.length;
  }

  const tail = keyPath.slice(at + 2);

  return (
    REFERENCE_TAILS.includes(tail) ||
    matches.some((match) => {
      const relation = getRelationNode(scope.config, match);

      return (
        !!relation &&
        scope.getTargets(scope.config, relation).some((target) => resolvesKeyPath(target, tail))
      );
    })
  );
};
