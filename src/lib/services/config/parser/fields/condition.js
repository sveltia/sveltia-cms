import { isObject } from '@sveltia/utils/object';

import { forEachFieldHolder } from '$lib/services/config/field-holders';
import { addMessage, checkRegex } from '$lib/services/config/parser/utils/validator';
import { getFirstKeyPath } from '$lib/services/config/repeated-key-paths';
import {
  getConditionRules,
  getConditionShapeError,
  hasAnyCondition,
  hasCondition,
} from '$lib/services/contents/fields/condition-shape';

/**
 * @import { ConfigParserCollectors, ConfigParserContext } from '$lib/types/private';
 * @import { CmsConfig } from '$lib/types/public';
 */

/**
 * A field of a holder, with where it is.
 * @typedef {object} ConditionNode
 * @property {Record<string, any>} field Field configuration.
 * @property {string} path Typed key path, e.g. `blocks.*<image>.src`.
 * @property {ConditionNode | undefined} parent Field holding it.
 * @property {ConditionNode[][]} scopes Levels a name is looked up in, from the outermost one to the
 * field’s own.
 * @property {ConditionNode[]} children Fields it holds, of every variable type.
 */

/**
 * A dependency of a field on another one’s condition.
 * @typedef {object} ConditionEdge
 * @property {ConditionNode} to Field depended on.
 * @property {ConditionNode} via Target of the rule, which is the field itself, or one above or
 * below it.
 */

/**
 * Get the field lists held by a field: its subfields, those of each of its variable types, and its
 * single subfield, each with the typed key path its fields start with.
 * @param {Record<string, any>} field Field configuration.
 * @param {string} path Typed key path of the field.
 * @returns {{ fields: any[], prefix: string, single: boolean }[]} Lists.
 */
const getSubFieldLists = ({ widget, field, fields, types }, path) => {
  if (widget !== 'object' && widget !== 'list') {
    return [];
  }

  const base = widget === 'list' ? `${path}.*` : path;

  if (widget === 'list' && isObject(field)) {
    return [{ fields: [field], prefix: base, single: true }];
  }

  if (Array.isArray(fields)) {
    return [{ fields, prefix: `${base}.`, single: false }];
  }

  return (Array.isArray(types) ? types : [])
    .filter((type) => isObject(type) && Array.isArray(type.fields))
    .map((type) => ({ fields: type.fields, prefix: `${base}<${type.name}>.`, single: false }));
};

/**
 * Build the tree of a field list.
 * @param {object} args Arguments.
 * @param {any[]} args.fields Fields.
 * @param {string} args.prefix Typed key path the field names follow.
 * @param {boolean} [args.single] Whether the list is the single subfield of a List field, which
 * takes the key path of the item.
 * @param {ConditionNode} [args.parent] Field holding the list.
 * @param {ConditionNode[][]} args.scopes Levels above.
 * @param {ConditionNode[]} args.all Every node, added to.
 * @returns {ConditionNode[]} Nodes of the list.
 */
const buildNodes = ({ fields, prefix, single = false, parent, scopes, all }) => {
  /** @type {ConditionNode[]} */
  const level = [];
  const levelScopes = [...scopes, level];

  fields.forEach((field) => {
    // Anything else is reported by the other checks
    if (!isObject(field) || typeof field.name !== 'string') {
      return;
    }

    /** @type {ConditionNode} */
    const node = {
      field,
      path: single ? prefix : `${prefix}${field.name}`,
      parent,
      scopes: levelScopes,
      children: [],
    };

    level.push(node);
    all.push(node);

    getSubFieldLists(field, node.path).forEach((list) => {
      node.children.push(...buildNodes({ ...list, parent: node, scopes: levelScopes, all }));
    });
  });

  return level;
};

/**
 * Get the fields a rule refers to. A name in an Object field with variable types can refer to a
 * field of several types.
 * @param {ConditionNode} node Field with the rule.
 * @param {string} name Dot-separated name.
 * @returns {{ targets: ConditionNode[] } | { error: 'wildcard' | 'list_path' | 'unknown_field' }}
 * Targets, or the problem with the name.
 */
const resolveTargets = (node, name) => {
  if (name.includes('*')) {
    return { error: 'wildcard' };
  }

  const [first, ...rest] = name.split('.');
  const level = node.scopes.findLast((list) => list.some(({ field }) => field.name === first));

  if (!level) {
    return { error: 'unknown_field' };
  }

  let targets = level.filter(({ field }) => field.name === first);
  /** @type {'list_path' | 'unknown_field' | undefined} */
  let error;

  rest.forEach((segment) => {
    if (error) {
      return;
    }

    if (targets.some(({ field }) => field.widget === 'list')) {
      error = 'list_path';

      return;
    }

    targets = targets
      .filter(({ field }) => field.widget === 'object')
      .flatMap(({ children }) => children.filter(({ field }) => field.name === segment));

    if (!targets.length) {
      error = 'unknown_field';
    }
  });

  return error ? { error } : { targets };
};

/**
 * Get every field below the given one.
 * @param {ConditionNode} node Field.
 * @returns {ConditionNode[]} Fields.
 */
const getDescendants = ({ children }) =>
  children.flatMap((child) => [child, ...getDescendants(child)]);

/**
 * Get a target of a rule and every field it depends on: a hidden field above it hides it, and the
 * hidden fields below it are left out of its value.
 * @param {ConditionNode} target Target.
 * @returns {ConditionEdge[]} Dependencies.
 */
const getDependencies = (target) => {
  /** @type {ConditionNode[]} */
  const related = [target];

  for (let { parent } = target; parent; { parent } = parent) {
    related.push(parent);
  }

  related.push(...getDescendants(target));

  return related
    .filter(({ field }) => hasCondition(/** @type {any} */ (field)))
    .map((to) => ({ to, via: target }));
};

/**
 * Check the condition of a field, and get the fields it depends on.
 * @param {ConditionNode} node Field.
 * @param {ConfigParserContext} context Context of the field.
 * @param {ConfigParserCollectors} collectors Collectors.
 * @returns {ConditionEdge[]} Dependencies.
 */
const checkCondition = (node, context, collectors) => {
  const { condition } = node.field;
  const shapeError = getConditionShapeError(condition);

  if (shapeError) {
    const { strKey, field } = shapeError;

    // Otherwise the JSON schema reports it
    if (strKey) {
      addMessage({ strKey, values: { field: String(field) }, context, collectors });
    }

    return [];
  }

  return getConditionRules(condition).rules.flatMap((rule) => {
    checkRegex({ option: 'pattern', pattern: rule.pattern, context, collectors });

    const result = resolveTargets(node, rule.field);

    if ('error' in result) {
      addMessage({
        strKey: `condition_${result.error}`,
        values: { name: rule.field },
        context,
        collectors,
      });

      return [];
    }

    return result.targets.flatMap(getDependencies);
  });
};

/**
 * Report the circular references among the conditions, each once.
 * @param {Map<ConditionNode, ConditionEdge[]>} graph Dependencies of every field with a condition.
 * @param {(node: ConditionNode) => ConfigParserContext} getContext Get the context of a field.
 * @param {ConfigParserCollectors} collectors Collectors.
 */
const checkCycles = (graph, getContext, collectors) => {
  /** @type {Set<ConditionNode>} */
  const done = new Set();
  /** @type {{ node: ConditionNode, via?: ConditionNode }[]} */
  const stack = [];

  /**
   * Follow the dependencies of a field.
   * @param {ConditionNode} node Field.
   */
  const visit = (node) => {
    // Every field depended on has a condition, so it’s in the graph
    /** @type {ConditionEdge[]} */ (graph.get(node)).forEach(({ to, via }) => {
      const start = stack.findIndex((item) => item.node === to);

      if (start >= 0) {
        const chain = [...stack.slice(start), { node: to, via }];

        const path = chain
          .flatMap((item, index) =>
            // The target a rule names, if it’s not the field that is depended on
            index && item.via && item.via !== item.node ? [item.via, item.node] : [item.node],
          )
          // The same loop is found at every depth of a repeated fieldset
          .map((item) => getFirstKeyPath(getContext(item)))
          .join(' → ');

        addMessage({
          strKey: 'circular_condition',
          values: { path },
          context: getContext(to),
          collectors,
        });

        return;
      }

      if (!done.has(to)) {
        stack.push({ node: to, via });
        visit(to);
        stack.pop();
      }
    });

    done.add(node);
  };

  graph.forEach((_edges, node) => {
    if (!done.has(node)) {
      stack.push({ node });
      visit(node);
      stack.pop();
    }
  });
};

/**
 * Check the `condition` options of the fields of every collection, collection file, singleton and
 * index file. The fields of a rich text editor component don’t support the option yet.
 * @param {CmsConfig} cmsConfig Configuration, with the fieldsets and field groups expanded.
 * @param {ConfigParserCollectors} collectors Collectors.
 */
export const checkFieldConditions = (cmsConfig, collectors) => {
  forEachFieldHolder(cmsConfig, (holder, holderContext) => {
    const { fields } = holder;

    if (!Array.isArray(fields) || !hasAnyCondition(fields)) {
      return;
    }

    /** @type {ConditionNode[]} */
    const all = [];

    buildNodes({ fields, prefix: '', scopes: [], all });

    /**
     * Get the context of a field, to report a problem in it with.
     * @param {ConditionNode} node Field.
     * @returns {ConfigParserContext} Context.
     */
    const getContext = ({ path }) => ({ ...holderContext, cmsConfig, typedKeyPath: path });

    const graph = new Map(
      all
        .filter(({ field }) => hasCondition(/** @type {any} */ (field)))
        .map((node) => [node, checkCondition(node, getContext(node), collectors)]),
    );

    checkCycles(graph, getContext, collectors);
  });
};
