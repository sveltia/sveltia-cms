/**
 * Update the default values of Object and List fields, which are keyed by the names of the
 * subfields and hold the names of variable types, for those that have been renamed in the
 * configuration editor.
 */

import { isObject } from '@sveltia/utils/object';

import { getChildNodes, getShape } from '$lib/services/config/editor/migration/tree';

/**
 * @import { ReferenceContext } from '$lib/services/config/editor/migration/reference-scopes';
 * @import { FieldNode } from '$lib/services/config/editor/migration/tree';
 * @import { ConfigReferenceChange } from '$lib/types/private';
 */

/**
 * The names that have changed, as found while rewriting a value.
 * @typedef {Map<string, { from: string, to: string }>} Renames
 */

/**
 * The options holding default values.
 * @typedef {{ default?: any, default_localized?: any }} Defaults
 */

/**
 * What has been found about the default values of a field.
 * @typedef {object} Proposal
 * @property {string} label Where the field is.
 * @property {{ values: Defaults, renames: Record<keyof Defaults, Renames> }[]} results New values
 * proposed by each place the field is used.
 */

/**
 * @typedef {object} RewriteContext
 * @property {ReferenceContext} ctx Versions of the configuration.
 * @property {boolean} unchanged Whether the value is as it is in the file, so it’s read against the
 * original fields, and swapped names are followed. A changed value is only updated where it refers
 * to nothing any more.
 * @property {Renames} renames Names changed, to be added to.
 */

/**
 * Note a renamed key or type.
 * @param {Renames} renames Names.
 * @param {string} from Old name.
 * @param {string} to New name.
 */
const addRename = (renames, from, to) => {
  if (from !== to) {
    renames.set(`${from}\n${to}`, { from, to });
  }
};

/**
 * Find the field or type a name in a value refers to, before and after the edit.
 * @param {RewriteContext} rewrite Context.
 * @param {string} name Name.
 * @param {FieldNode[]} oldNodes Original fields or types.
 * @param {FieldNode[]} newNodes Edited ones.
 * @returns {{ before?: FieldNode, after?: FieldNode }} Nodes. `after` is missing for a removed one,
 * and both are for a name that refers to neither.
 */
const findNodes = ({ unchanged }, name, oldNodes, newNodes) => {
  const current = unchanged ? undefined : newNodes.find((node) => node.name === name);

  if (current) {
    return {
      before: oldNodes.find(({ origin }) => origin === current.origin),
      after: current,
    };
  }

  const before = oldNodes.find((node) => node.name === name);

  return {
    before,
    after: before && newNodes.find(({ origin }) => origin === before.origin),
  };
};

/**
 * Rewrite the properties of a default object with the new names of the subfields.
 * @param {RewriteContext} rewrite Context.
 * @param {any} value Object. Anything else is returned as is.
 * @param {object} args Arguments.
 * @param {FieldNode[]} args.oldNodes Original subfields.
 * @param {FieldNode[]} args.newNodes Edited ones.
 * @param {Map<string, [string, any]>} [args.fixed] Properties that aren’t subfields, keyed by name,
 * with the name and value to write instead.
 * @returns {any} Object.
 */
const rewriteObject = (rewrite, value, { oldNodes, newNodes, fixed = new Map() }) => {
  if (!isObject(value)) {
    return value;
  }

  const entries = Object.entries(value).map(([key, item]) => {
    const replaced = fixed.get(key);

    if (replaced) {
      return { key, name: replaced[0], item: replaced[1], removed: false };
    }

    const { before, after } = findNodes(rewrite, key, oldNodes, newNodes);

    return {
      key,
      name: after?.name ?? key,
      // eslint-disable-next-line no-use-before-define
      item: before && after ? rewriteValue(rewrite, item, before, after) : item,
      removed: !!before && !after,
    };
  });

  // An unknown property is kept, so nothing is renamed to its name. A removed subfield is left as
  // it is, like other references to it, unless another one takes its name
  const unknown = new Set(
    entries.filter(({ key, name, removed }) => key === name && !removed).map(({ key }) => key),
  );

  const renamed = new Set(
    entries.filter(({ key, name }) => key !== name && !unknown.has(name)).map(({ name }) => name),
  );

  return Object.fromEntries(
    entries
      .filter(({ key, removed }) => !(removed && renamed.has(key)))
      .map(({ key, name, item }) => {
        const newKey = unknown.has(name) ? key : name;

        addRename(rewrite.renames, key, newKey);

        return [newKey, item];
      }),
  );
};

/**
 * Rewrite a default value of a field with variable types, or an item of one.
 * @param {RewriteContext} rewrite Context.
 * @param {any} value Object. Anything else is returned as is.
 * @param {FieldNode} oldNode Original field.
 * @param {FieldNode} newNode Edited field.
 * @returns {any} Object.
 */
const rewriteTyped = (rewrite, value, oldNode, newNode) => {
  if (!isObject(value)) {
    return value;
  }

  const { original, next } = rewrite.ctx;
  const { typeKey: oldKey = 'type' } = oldNode.item;
  const { typeKey: newKey = 'type' } = newNode.item;
  // A value the user has written can already have the new type key
  const key = !rewrite.unchanged && Object.hasOwn(value, newKey) ? newKey : oldKey;
  const typeName = /** @type {Record<string, any>} */ (value)[key];

  const { before, after } = findNodes(
    rewrite,
    typeName,
    getChildNodes(original, oldNode),
    getChildNodes(next, newNode),
  );

  if (!before || !after) {
    return value;
  }

  addRename(rewrite.renames, typeName, after.name);

  return rewriteObject(rewrite, value, {
    oldNodes: getChildNodes(original, before),
    newNodes: getChildNodes(next, after),
    fixed: new Map([[key, [newKey, after.name]]]),
  });
};

/**
 * Rewrite a default value of a field, or an item of one.
 * @param {RewriteContext} rewrite Context.
 * @param {any} value Value.
 * @param {FieldNode} oldNode Original field.
 * @param {FieldNode} newNode Edited field.
 * @returns {any} Value, the given one if the field stores it another way now.
 */
const rewriteValue = (rewrite, value, oldNode, newNode) => {
  const shape = getShape(newNode);

  if (shape !== getShape(oldNode)) {
    return value;
  }

  const { original, next } = rewrite.ctx;

  /**
   * Rewrite an object holding the subfields.
   * @param {any} object Object.
   * @returns {any} Object.
   */
  const rewriteSubfields = (object) =>
    rewriteObject(rewrite, object, {
      oldNodes: getChildNodes(original, oldNode),
      newNodes: getChildNodes(next, newNode),
    });

  if (shape === 'object') {
    return rewriteSubfields(value);
  }

  if (shape === 'types') {
    return rewriteTyped(rewrite, value, oldNode, newNode);
  }

  if (!Array.isArray(value)) {
    return value;
  }

  if (shape === 'list:fields') {
    return value.map(rewriteSubfields);
  }

  if (shape === 'list:types') {
    return value.map((item) => rewriteTyped(rewrite, item, oldNode, newNode));
  }

  if (shape === 'list:field') {
    const [before] = getChildNodes(original, oldNode);
    const [after] = getChildNodes(next, newNode);

    return before && after
      ? value.map((item) => rewriteValue(rewrite, item, before, after))
      : value;
  }

  return value;
};

/**
 * Rewrite a default value, keeping it if nothing changes.
 * @param {ReferenceContext} ctx Versions of the configuration.
 * @param {object} args Arguments.
 * @param {any} args.value Value.
 * @param {any} args.originalValue Value in the file.
 * @param {FieldNode} args.oldNode Original field.
 * @param {FieldNode} args.newNode Edited field.
 * @param {Renames} args.renames Names changed, to be added to.
 * @returns {any} Value.
 */
const rewriteDefault = (ctx, { value, originalValue, oldNode, newNode, renames }) => {
  const unchanged = JSON.stringify(value) === JSON.stringify(originalValue);

  return rewriteValue({ ctx, unchanged, renames }, value, oldNode, newNode);
};

/**
 * Create a collector of the new default values of fields. A field in a fieldset is used in several
 * places, so the values are written once all of them have been seen.
 * @param {ReferenceContext} ctx Versions of the configuration.
 * @returns {{ register: (newNode: FieldNode, oldNode: FieldNode, label: string) => void,
 * apply: () => ConfigReferenceChange[] }} Collector.
 */
export const createDefaultCollector = (ctx) => {
  /** @type {Map<Record<string, any>, Proposal>} */
  const proposals = new Map();

  return {
    /**
     * Note the new default values of a field.
     * @param {FieldNode} newNode Edited field.
     * @param {FieldNode} oldNode Original field.
     * @param {string} label Where the field is.
     */
    register: (newNode, oldNode, label) => {
      const { raw } = newNode;
      /** @type {Defaults} */
      const values = {};
      /** @type {Record<keyof Defaults, Renames>} */
      const renames = { default: new Map(), default_localized: new Map() };
      const args = { oldNode, newNode };

      if (raw.default !== undefined) {
        values.default = rewriteDefault(ctx, {
          ...args,
          value: raw.default,
          originalValue: oldNode.raw.default,
          renames: renames.default,
        });
      }

      if (isObject(raw.default_localized)) {
        values.default_localized = Object.fromEntries(
          Object.entries(raw.default_localized).map(([locale, value]) => [
            locale,
            rewriteDefault(ctx, {
              ...args,
              value,
              originalValue: oldNode.raw.default_localized?.[locale],
              renames: renames.default_localized,
            }),
          ]),
        );
      }

      const proposal = proposals.get(raw) ?? { label, results: [] };

      proposal.results.push({ values, renames });
      proposals.set(raw, proposal);
    },

    /**
     * Write the new default values that all places agree on.
     * @returns {ConfigReferenceChange[]} What has changed.
     */
    apply: () => {
      /** @type {ConfigReferenceChange[]} */
      const references = [];

      proposals.forEach(({ label, results }, raw) => {
        const [{ values, renames }] = results;

        /** @type {(keyof Defaults)[]} */ (Object.keys(values)).forEach((option) => {
          const agreed = new Set(results.map((result) => JSON.stringify(result.values[option])));

          if (agreed.size === 1 && renames[option].size) {
            raw[option] = values[option];
            renames[option].forEach(({ from, to }) => {
              references.push({ option: `${label}.${option}`, from, to });
            });
          }
        });
      });

      return references;
    },
  };
};
