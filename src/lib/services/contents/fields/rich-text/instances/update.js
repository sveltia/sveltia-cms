/**
 * Change the values of the Relation fields of editor components in the value of a RichText or
 * Markdown field, because the entries they refer to have been renamed or deleted. An instance is
 * edited in place where possible, or else written again with `toBlock`, and a value that can’t be
 * changed with certainty is left alone: the change is all or nothing.
 */

import { getFieldComponentDefs } from '$lib/services/contents/entry/relations/components';
import { getValueFormat } from '$lib/services/contents/fields/rich-text';
import {
  getPropsFromElement,
  getPropsFromMatch,
} from '$lib/services/contents/fields/rich-text/components/props';
import { normalizeProps } from '$lib/services/contents/fields/rich-text/components/utils';
import { findElementInstances } from '$lib/services/contents/fields/rich-text/instances/elements';
import { isExpectedValue } from '$lib/services/contents/fields/rich-text/instances/equality';
import { findInstances } from '$lib/services/contents/fields/rich-text/instances/find-instances';
import { applyRewrites } from '$lib/services/contents/fields/rich-text/instances/placement';
import { getParagraph } from '$lib/services/contents/fields/rich-text/instances/surroundings';
import {
  findDroppedWords,
  getWords,
  isBroken,
  matchOutput,
  placeOutput,
  writeValues,
} from '$lib/services/contents/fields/rich-text/instances/write';
import { mdxEditorSyntax } from '$lib/services/contents/fields/rich-text/syntaxes/mdx';
import { parseHTMLFragment } from '$lib/services/utils/html';
import { flattenKeys, isPlainObject } from '$lib/services/utils/object';

/**
 * @import {
 * ComponentReference,
 * } from '$lib/services/contents/entry/relations/component-references';
 * @import { RootFieldContext } from '$lib/services/contents/entry/relations/components';
 * @import { ElementInstance } from '$lib/services/contents/fields/rich-text/instances/elements';
 * @import { ChangedKeyPaths } from '$lib/services/contents/fields/rich-text/instances/equality';
 * @import { Instance } from '$lib/services/contents/fields/rich-text/instances/instances';
 * @import { Rewrite } from '$lib/services/contents/fields/rich-text/instances/placement';
 * @import { TextEditorSyntax } from '@sveltia/ui';
 * @import { ResolvedEditorComponentDefinition } from '$lib/types/private';
 * @import { MarkdownField, RichTextField } from '$lib/types/public';
 */

/**
 * How many occurrences of an old value in an instance are tried when editing it in place.
 */
const MAX_OCCURRENCES = 50;
/**
 * How many characters in total are read to change the instances of a value, counting the text
 * around each of them, so a long value with many references can’t freeze the application. The
 * change is refused beyond that.
 */
const MAX_READ_LENGTH = 20_000_000;
/**
 * Regular expression matching the characters that can end or start a piece of syntax, including a
 * character reference, the scheme of a URL, e.g. `javascript:`, and the whitespace between the
 * arguments of a shortcode.
 */
const SYNTAX_CHARACTER_REGEX = /[<>"'`{}[\]()|\\=&:\s]/g;
/**
 * Changes of an instance that’s left as it is.
 * @type {ChangedKeyPaths}
 */
const NO_CHANGES = { replaced: new Set(), cleared: new Set() };

/**
 * A change to be made to a reference.
 * @typedef {object} ReferenceUpdate
 * @property {ComponentReference} reference Reference.
 * @property {string | number | boolean} [newValue] New value, or `undefined` to remove the
 * reference.
 */

/**
 * A step of editing an instance in place.
 * @typedef {object} LiteralChange
 * @property {string} from Text to be replaced.
 * @property {string} to Replacement.
 * @property {Record<string, any>} props Values the instance is expected to have once replaced.
 */

/**
 * The changes to be made to the values of an instance.
 * @typedef {object} InstancePlan
 * @property {Record<string, any>} props Expected values.
 * @property {ChangedKeyPaths} changes Key paths of the changed values.
 * @property {LiteralChange[]} literals Steps of editing the instance in place.
 * @property {boolean} canEditInPlace Whether editing in place can give the expected values. An item
 * can’t be removed from a list by replacing text.
 * @property {Record<string, any>} original Values before the change.
 */

/**
 * @typedef {object} UpdateContext
 * @property {MarkdownField | RichTextField} fieldConfig Configuration of the field of the value.
 * @property {RootFieldContext} root Root field context.
 * @property {string[]} parentComponentNames IDs of the components the value is within.
 * @property {number} depth Index of the steps of the references leading to this value.
 * @property {{ length: number }} budget Number of characters that can still be read. See
 * {@link MAX_READ_LENGTH}.
 */

/**
 * Copy the plain objects and arrays of a set of values.
 * @param {any} value Value.
 * @returns {any} Copy.
 */
const cloneValues = (value) => {
  if (Array.isArray(value)) {
    return value.map(cloneValues);
  }

  return isPlainObject(value)
    ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cloneValues(item)]))
    : value;
};

/**
 * Get the value at a key path.
 * @param {any} values Values.
 * @param {string} keyPath Key path.
 * @returns {any} Value.
 */
const getIn = (values, keyPath) => keyPath.split('.').reduce((value, key) => value[key], values);

/**
 * Set the value at a key path, whose parents exist.
 * @param {any} values Values, modified in place.
 * @param {string} keyPath Key path.
 * @param {any} value Value.
 */
const setIn = (values, keyPath, value) => {
  const keys = keyPath.split('.');
  const last = /** @type {string} */ (keys.pop());

  keys.reduce((object, key) => object[key], values)[last] = value;
};

/**
 * Work out the values an instance is expected to have once the references made by its own Relation
 * fields, and those of the components within it, have been updated.
 * @param {Record<string, any>} original Values of the instance.
 * @param {ReferenceUpdate[]} updates Updates of references of the instance’s own fields.
 * @param {[keyPath: string, value: string][]} [nestedValues] Updated values of RichText fields.
 * @returns {InstancePlan} Plan.
 */
export const planInstanceUpdate = (original, updates, nestedValues = []) => {
  const props = cloneValues(original);
  /** @type {ChangedKeyPaths} */
  const changes = { replaced: new Set(), cleared: new Set() };
  /** @type {LiteralChange[]} */
  const literals = [];
  /** @type {Map<string, Set<number>>} */
  const removals = new Map();

  /**
   * Change one value.
   * @param {string} keyPath Key path.
   * @param {any} value New value.
   * @param {string} from Text to be replaced.
   * @param {string} to Replacement.
   */
  const set = (keyPath, value, from, to) => {
    setIn(props, keyPath, value);
    literals.push({ from, to, props: cloneValues(props) });
  };

  nestedValues.forEach(([keyPath, value]) => {
    changes.replaced.add(keyPath);
    set(keyPath, value, getIn(original, keyPath), value);
  });

  updates.forEach(({ reference, newValue }) => {
    const { value, relationKeyPath, relationFieldConfig } = reference;

    if (newValue !== undefined) {
      changes.replaced.add(relationKeyPath);
      // A value read as a string stays one
      set(
        relationKeyPath,
        typeof value === 'string' ? String(newValue) : newValue,
        String(value),
        String(newValue),
      );

      return;
    }

    const [, listKeyPath, index] = relationKeyPath.match(/^(.*)\.(\d+)$/) ?? [];

    if (relationFieldConfig.multiple && listKeyPath) {
      const indexes = removals.get(listKeyPath) ?? new Set();

      removals.set(listKeyPath, indexes.add(Number(index)));

      return;
    }

    changes.cleared.add(relationKeyPath);
    set(relationKeyPath, typeof value === 'number' ? null : '', String(value), '');
  });

  removals.forEach((indexes, listKeyPath) => {
    changes.cleared.add(listKeyPath);
    setIn(
      props,
      listKeyPath,
      getIn(props, listKeyPath).filter(
        (/** @type {any} */ _item, /** @type {number} */ index) => !indexes.has(index),
      ),
    );
  });

  return { props, changes, literals, canEditInPlace: !removals.size, original };
};

/**
 * Replace one occurrence of each old value with the new one.
 * @param {string} text Text.
 * @param {LiteralChange[]} literals Changes.
 * @param {UpdateContext['budget']} budget Number of characters that can still be read.
 * @param {(candidate: string, literal: LiteralChange) => boolean} isAccepted Function to check a
 * candidate.
 * @returns {string | undefined} New text, or `undefined` if no occurrence works for a change.
 */
const replaceLiterals = (text, literals, budget, isAccepted) =>
  literals.reduce((current, literal) => {
    const { from, to } = literal;

    if (current === undefined || !from) {
      return undefined;
    }

    let index = current.indexOf(from);

    // Each candidate has one of the occurrences replaced
    for (let count = 0; index !== -1 && count < MAX_OCCURRENCES; count += 1) {
      budget.length -= current.length;

      if (budget.length < 0) {
        return undefined;
      }

      const candidate = `${current.slice(0, index)}${to}${current.slice(index + from.length)}`;

      if (isAccepted(candidate, literal)) {
        return candidate;
      }

      index = current.indexOf(from, index + from.length);
    }

    return undefined;
  }, /** @type {string | undefined} */ (text));

/**
 * Check if a text edited in place still has a word that writing the new values leaves out, like the
 * old value in a second place `fromBlock` doesn’t read, e.g. the URL of a link.
 * @param {string} edited Edited text.
 * @param {unknown} baseline Output for the current values.
 * @param {unknown} output Output for the new values.
 * @returns {boolean} Result. Always `false` if the outputs can’t be compared.
 */
const hasStaleWord = (edited, baseline, output) => {
  if (typeof baseline !== 'string' || typeof output !== 'string') {
    return false;
  }

  const newWords = new Set(getWords(output));
  const editedWords = new Set(getWords(edited));

  return getWords(baseline).some((word) => !newWords.has(word) && editedWords.has(word));
};

/**
 * Call a function running developer code, which can throw.
 * @template T
 * @param {() => T} func Function.
 * @returns {T | undefined} Result, or `undefined` if it has thrown.
 */
const attempt = (func) => {
  try {
    return func();
  } catch {
    return undefined;
  }
};

/**
 * Write an instance in HTML with the given field values.
 * @param {ResolvedEditorComponentDefinition} def Component definition.
 * @param {Record<string, any>} props Field values.
 * @returns {string | undefined} HTML, or `undefined` if `toBlockHTML` has thrown or returned
 * anything other than a string or an element.
 */
const writeHTML = ({ toBlockHTML }, props) => {
  const output = attempt(() => /** @type {unknown} */ (toBlockHTML?.(normalizeProps(props))));
  const html = output instanceof Element ? output.outerHTML : output;

  return typeof html === 'string' ? html : undefined;
};

/**
 * Get the new text of an instance in a Markdown value. It’s written with `toBlock` if that gives
 * the current text for the current values, so every place the value is in is updated. Otherwise the
 * old values are replaced in the text, to keep how it’s written, or else it’s written again with
 * `toBlock` if nothing is lost.
 * @param {string} value Value.
 * @param {Instance} instance Instance.
 * @param {InstancePlan} plan Plan.
 * @param {UpdateContext['budget']} budget Number of characters that can still be read.
 * @returns {string | undefined} New text, or `undefined` if the instance can’t be changed safely.
 */
const writeMarkdownInstance = (value, instance, plan, budget) => {
  const { def, match, index, end, trailing } = instance;
  const original = value.slice(index, end);
  const { props, changes, literals, canEditInPlace } = plan;
  const { before, after } = getParagraph(value, instance);

  budget.length -= before.length + original.length + after.length;

  if (budget.length < 0) {
    return undefined;
  }

  // What `toBlock` writes for the current values, to tell what writing it again would lose
  // apart from the values being changed
  const baseline = attempt(() => writeValues(def, plan.original, match));
  const output = attempt(() => writeValues(def, props, match));

  /**
   * Write the instance again.
   * @returns {string | undefined} New text, or `undefined` if it can’t take the place of the
   * instance.
   */
  const rewrite = () => {
    if (
      typeof baseline !== 'string' ||
      typeof output !== 'string' ||
      findDroppedWords(def, match, original, baseline, normalizeProps(plan.original)).length
    ) {
      return undefined;
    }

    const result = placeOutput({
      value,
      instance,
      output,
      /**
       * Write what is read back from the new text.
       * @param {Record<string, any>} outputProps Values.
       * @param {RegExpMatchArray} outputMatch Match.
       * @returns {unknown} Output of `toBlock`.
       */
      rewrite: (outputProps, outputMatch) => writeValues(def, outputProps, outputMatch),
    });

    return result && result !== 'unchanged' && isExpectedValue(result.props, props, changes)
      ? result.core
      : undefined;
  };

  /**
   * Replace the old values in the current text.
   * @returns {string | undefined} New text, or `undefined` if that doesn’t give the new values.
   */
  const edit = () => {
    if (!canEditInPlace) {
      return undefined;
    }

    const edited = replaceLiterals(original, literals, budget, (candidate, literal) => {
      const candidateMatch = isBroken(value, instance, candidate)
        ? undefined
        : matchOutput(def, candidate, trailing);

      const candidateProps = candidateMatch && getPropsFromMatch(def, candidateMatch);

      return !!candidateProps && isExpectedValue(candidateProps, literal.props, changes);
    });

    return edited === undefined || hasStaleWord(edited, baseline, output) ? undefined : edited;
  };

  const isReproduced = typeof baseline === 'string' && baseline.trim() === original.trim();

  return isReproduced ? (rewrite() ?? edit()) : (edit() ?? rewrite());
};

/**
 * Group the updates by the instance they’re in at the current depth, and work out the changes to be
 * made to each instance, updating the RichText values within them first.
 * @param {ReferenceUpdate[]} updates Updates.
 * @param {UpdateContext} context Context.
 * @param {(step: ComponentReference['steps'][number]) => number} getKey Function to get the
 * position of the instance of a step.
 * @returns {Map<number, InstancePlan> | undefined} Plans keyed by position, or `undefined` if a
 * nested value can’t be updated.
 */
const planInstances = (updates, context, getKey) => {
  const { depth, parentComponentNames } = context;
  const groups = Map.groupBy(updates, ({ reference }) => getKey(reference.steps[depth]));

  const plans = [...groups].map(([key, group]) => {
    const { def, props } = group[0].reference.steps[depth];
    const own = group.filter(({ reference }) => reference.steps.length === depth + 1);

    const nested = Map.groupBy(
      group.filter(({ reference }) => reference.steps.length > depth + 1),
      ({ reference }) => /** @type {string} */ (reference.steps[depth + 1].propKeyPath),
    );

    const nestedValues = [...nested].map(([keyPath, nestedUpdates]) => [
      keyPath,
      // eslint-disable-next-line no-use-before-define
      updateValue(getIn(props, keyPath), nestedUpdates, {
        ...context,
        fieldConfig: nestedUpdates[0].reference.steps[depth + 1].fieldConfig,
        parentComponentNames: [...parentComponentNames, def.id],
        depth: depth + 1,
      }),
    ]);

    return nestedValues.some(([, value]) => value === undefined)
      ? undefined
      : /** @type {[number, InstancePlan]} */ ([
          key,
          planInstanceUpdate(props, own, /** @type {[string, string][]} */ (nestedValues)),
        ]);
  });

  return plans.includes(undefined)
    ? undefined
    : new Map(/** @type {[number, InstancePlan][]} */ (plans));
};

/**
 * Check if a new value has a character with a meaning in Markdown, HTML or a template language that
 * the old one doesn’t have, or has them in another order. A component can read such a value back as
 * it is while it ends the component early on the site, e.g. `x >}} <img …>` in a shortcode, or adds
 * an element to it, e.g. `<img …>` in one read with `innerHTML`.
 * @param {ReferenceUpdate} update Update.
 * @returns {boolean} Result.
 */
const addsSyntaxCharacter = ({ reference, newValue = '' }) =>
  (String(newValue).match(SYNTAX_CHARACTER_REGEX) ?? []).reduce(
    // Go through the old value, which must have the same characters one after another
    (rest, character) => {
      const index = rest?.indexOf(character) ?? -1;

      return index === -1 ? undefined : rest?.slice(index + 1);
    },
    /** @type {string | undefined} */ (String(reference.value)),
  ) === undefined;

/**
 * Update the references in a Markdown value.
 * @param {string} value Value.
 * @param {ResolvedEditorComponentDefinition[]} defs Components available in the value.
 * @param {ReferenceUpdate[]} updates Updates.
 * @param {UpdateContext} context Context.
 * @returns {string | undefined} New value, or `undefined` if it can’t be updated.
 */
const updateMarkdown = (value, defs, updates, context) => {
  const { fieldConfig, root, budget } = context;
  const text = value.replaceAll('\r\n', '\n');

  const plans = planInstances(
    updates,
    context,
    (step) => /** @type {Instance} */ (step.instance).index,
  );

  if (!plans) {
    return undefined;
  }

  /**
   * Find the instances in a text.
   * @param {string} content Text.
   * @returns {Instance[]} Instances.
   */
  const find = (content) =>
    findInstances(content, defs, {
      fieldConfig,
      rootFieldConfig: root.rootFieldConfig,
      syntax: root.syntax,
      /**
       * Ignore an instance `fromBlock` has thrown on.
       */
      onSkip: () => {},
    });

  const instances = find(text);

  const rewrites = [...plans].map(([position, plan]) => {
    const instanceIndex = instances.findIndex(({ index }) => index === position);
    const core = writeMarkdownInstance(text, instances[instanceIndex], plan, budget);

    return /** @type {Rewrite} */ ([instanceIndex, core]);
  });

  if (rewrites.some(([, core]) => core === undefined)) {
    return undefined;
  }

  let skipped = false;

  const result = applyRewrites({ text, instances }, rewrites, {
    hasHTMLBlocks: root.syntax?.name !== mdxEditorSyntax.name,
    find,
    /**
     * An instance would be read differently.
     */
    onSkip: () => {
      skipped = true;
    },
  });

  return skipped ? undefined : result.text;
};

/**
 * Get the names of an element and all those within it, which a replacement in place mustn’t change.
 * @param {Element} element Element.
 * @returns {string} Names.
 */
const getSkeleton = (element) =>
  [element, ...element.querySelectorAll('*')].map(({ localName }) => localName).join(' ');

/**
 * Parse the HTML of one element.
 * @param {string | undefined} html HTML.
 * @returns {Element | undefined} Element, or `undefined` if there is anything else.
 */
const parseElement = (html) => {
  if (html === undefined) {
    return undefined;
  }

  const { childNodes, children } = parseHTMLFragment(html).content;
  const [element] = children;

  return children.length === 1 &&
    [...childNodes].every((node) => node === element || !node.textContent?.trim())
    ? element
    : undefined;
};

/**
 * Get the new element of an instance in an HTML value, the same way as
 * {@link writeMarkdownInstance}.
 * @param {ElementInstance} instance Instance.
 * @param {InstancePlan} plan Plan.
 * @param {UpdateContext['budget']} budget Number of characters that can still be read.
 * @returns {Element | undefined} New element, or `undefined` if the instance can’t be changed
 * safely.
 */
const writeElement = ({ def, element }, plan, budget) => {
  const { props, changes, literals, canEditInPlace, original } = plan;
  const baseline = writeHTML(def, original);
  const output = writeHTML(def, props);

  /**
   * Write the instance again.
   * @returns {Element | undefined} New element, or `undefined` if it can’t take the place of the
   * current one.
   */
  const rewrite = () => {
    const newElement = parseElement(output);
    const newProps = newElement && getPropsFromElement(def, newElement);

    if (
      !newProps ||
      !isExpectedValue(newProps, props, changes) ||
      // The same output has to come out of the output
      writeHTML(def, newProps) !== output
    ) {
      return undefined;
    }

    // Nothing the instance has can be gone, apart from the values being changed
    const kept = new Set(getWords([baseline, ...Object.values(flattenKeys(original))].join(' ')));

    return getWords(element.outerHTML).every((word) => kept.has(word)) ? newElement : undefined;
  };

  /**
   * Replace the old values in the current HTML.
   * @returns {Element | undefined} New element, or `undefined` if that doesn’t give the new values.
   */
  const edit = () => {
    if (!canEditInPlace) {
      return undefined;
    }

    const skeleton = getSkeleton(element);

    const edited = replaceLiterals(element.outerHTML, literals, budget, (candidate, literal) => {
      const newElement = parseElement(candidate);
      const newProps = newElement && getPropsFromElement(def, newElement);

      return (
        !!newProps &&
        isExpectedValue(newProps, literal.props, changes) &&
        getSkeleton(newElement) === skeleton
      );
    });

    return edited === undefined || hasStaleWord(edited, baseline, output)
      ? undefined
      : parseElement(edited);
  };

  const isReproduced = !!parseElement(baseline)?.isEqualNode(element);

  return isReproduced ? (rewrite() ?? edit()) : (edit() ?? rewrite());
};

/**
 * Find where an instance is in an HTML value, either as serialized, or as written by the component,
 * e.g. with an attribute without a value.
 * @param {string} value Value.
 * @param {ElementInstance} instance Instance.
 * @param {number} position Index to start from.
 * @returns {[start: number, end: number] | undefined} Range, or `undefined` if it’s not found.
 */
const findSource = (value, { def, element, props }, position) => {
  /**
   * Find the given HTML.
   * @param {string | undefined} html HTML.
   * @returns {[start: number, end: number] | undefined} Range.
   */
  const find = (html) => {
    const index = html ? value.indexOf(html, position) : -1;

    return html && index !== -1 ? [index, index + html.length] : undefined;
  };

  return find(element.outerHTML) ?? find(writeHTML(def, props));
};

/**
 * Update the references in an HTML value. Only the HTML of the instances is replaced: parsing and
 * serializing the rest would change how it’s written, and can even give elements that weren’t there
 * before, like an image out of a style sheet.
 * @param {string} value Value.
 * @param {ResolvedEditorComponentDefinition[]} defs Components available in the value.
 * @param {ReferenceUpdate[]} updates Updates.
 * @param {UpdateContext} context Context.
 * @returns {string | undefined} New value, or `undefined` if it can’t be updated.
 */
const updateHTML = (value, defs, updates, context) => {
  const plans = planInstances(updates, context, (step) => /** @type {number} */ (step.position));

  if (!plans) {
    return undefined;
  }

  const { content } = parseHTMLFragment(value);
  let result = '';
  let cursor = 0;
  const instances = findElementInstances(content, defs);

  const isUpdated = instances.every((instance, position) => {
    const { element } = instance;
    const plan = plans.get(position);
    const range = findSource(value, instance, cursor);
    // Go past an unchanged instance, so another one with the same HTML isn’t taken for it
    const newElement = plan && range ? writeElement(instance, plan, context.budget) : element;

    if (plan && (!range || !newElement)) {
      return false;
    }

    if (range) {
      const [start, end] = range;

      result += value.slice(cursor, start);
      result += plan ? /** @type {Element} */ (newElement).outerHTML : value.slice(start, end);
      cursor = end;
    }

    if (plan) {
      element.replaceWith(/** @type {Element} */ (newElement));
    }

    return true;
  });

  result += value.slice(cursor);

  if (!isUpdated) {
    return undefined;
  }

  const { content: newContent } = parseHTMLFragment(result);
  const newInstances = findElementInstances(newContent, defs);

  // Nothing else can be read differently, including an instance `fromBlockHTML` reads along with
  // the elements around it
  const isExpected =
    newContent.isEqualNode(content) &&
    newInstances.length === instances.length &&
    instances.every(({ def, props }, position) => {
      const { props: newProps = props, changes = NO_CHANGES } = plans.get(position) ?? {};
      const newInstance = newInstances[position];

      return newInstance.def.id === def.id && isExpectedValue(newInstance.props, newProps, changes);
    });

  return isExpected ? result : undefined;
};

/**
 * Update the references in a value.
 * @param {string} value Value.
 * @param {ReferenceUpdate[]} updates Updates.
 * @param {UpdateContext} context Context.
 * @returns {string | undefined} New value, or `undefined` if it can’t be updated.
 */
const updateValue = (value, updates, context) => {
  const { fieldConfig, root, parentComponentNames } = context;

  if (updates.some(addsSyntaxCharacter)) {
    return undefined;
  }

  const defs = getFieldComponentDefs({ fieldConfig, root, parentComponentNames });
  const update = getValueFormat(fieldConfig) === 'html' ? updateHTML : updateMarkdown;

  return update(value, defs, updates, context);
};

/**
 * Update references made by editor components in the value of a RichText or Markdown field. This
 * doesn’t check that nothing else has changed, which the caller does by looking for the references
 * again.
 * @param {object} args Arguments.
 * @param {string} args.value Value.
 * @param {MarkdownField | RichTextField} args.fieldConfig Field configuration.
 * @param {TextEditorSyntax | undefined} args.syntax Syntax of the field.
 * @param {ReferenceUpdate[]} args.updates Updates of the references found in the value.
 * @returns {string | undefined} New value, with LF line endings in a Markdown value, or `undefined`
 * if it can’t be updated safely.
 */
export const updateComponentValue = ({ value, fieldConfig, syntax, updates }) => {
  try {
    return updateValue(value, updates, {
      fieldConfig,
      root: { rootFieldConfig: fieldConfig, syntax },
      parentComponentNames: [],
      depth: 0,
      budget: { length: MAX_READ_LENGTH },
    });
  } catch {
    // `toBlock` and `toBlockHTML` are developer code
    return undefined;
  }
};
