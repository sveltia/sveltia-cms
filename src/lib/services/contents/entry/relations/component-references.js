/**
 * Find the references to entries made by the editor components in the values of RichText and
 * Markdown fields, along with where they are.
 */

import { isObject } from '@sveltia/utils/object';

import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';
import { getField } from '$lib/services/contents/entry/fields';
import { getEntryLocaleFile } from '$lib/services/contents/entry/paths';
import { getRelationKeyPaths } from '$lib/services/contents/entry/relations';
import {
  getFieldComponentDefs,
  getReferencingComponentIds,
  isRichTextField,
} from '$lib/services/contents/entry/relations/components';
import { mapSubValues } from '$lib/services/contents/fields/list/subfields';
import { findRelationTargets } from '$lib/services/contents/fields/relation/helpers/targets';
import { getValueFormat } from '$lib/services/contents/fields/rich-text';
import { findMatches } from '$lib/services/contents/fields/rich-text/components/matches';
import { getPropsFromMatch } from '$lib/services/contents/fields/rich-text/components/props';
import { isInlineComponentDef } from '$lib/services/contents/fields/rich-text/components/utils';
import { findElementInstances } from '$lib/services/contents/fields/rich-text/instances/elements';
import { findInstances } from '$lib/services/contents/fields/rich-text/instances/find-instances';
import {
  getLineContentRanges,
  matchBlockInstance,
} from '$lib/services/contents/fields/rich-text/instances/instances';
import { isAnchoredPattern } from '$lib/services/contents/fields/rich-text/instances/segments';
import { getFieldSyntax } from '$lib/services/contents/fields/rich-text/syntax';
import { getOrCreate } from '$lib/services/utils/cache';

/**
 * @import { TextEditorSyntax } from '@sveltia/ui';
 * @import { Instance } from '$lib/services/contents/fields/rich-text/instances/instances';
 * @import {
 * ReferenceTarget,
 * RootFieldContext,
 * } from '$lib/services/contents/entry/relations/components';
 * @import {
 * Entry,
 * InternalLocaleCode,
 * ResolvedEditorComponentDefinition,
 * ResolvedRichTextField,
 * } from '$lib/types/private';
 * @import {
 * Field,
 * FieldKeyPath,
 * MarkdownField,
 * RelationField,
 * RichTextField,
 * RichTextValueFormat,
 * } from '$lib/types/public';
 */

/**
 * How deep components can be nested in one another. A `fromBlock` returning its whole match as the
 * value of a RichText field would otherwise make the scan go on forever.
 */
const MAX_DEPTH = 16;

/**
 * A component instance on the way to a reference.
 * @typedef {object} ComponentStep
 * @property {ResolvedEditorComponentDefinition} def Component definition.
 * @property {Record<string, any>} props Field values of the instance.
 * @property {MarkdownField | RichTextField} fieldConfig Configuration of the RichText field the
 * instance is in.
 * @property {FieldKeyPath} [propKeyPath] Key path of that field within the `props` of the previous
 * step. `undefined` for the first step, whose field is that of the entry.
 * @property {Instance} [instance] Instance in a Markdown value, with its position in the value with
 * LF line endings.
 * @property {Element} [element] Element of an instance in an HTML value, in a parsed copy of it.
 * @property {number} [position] Position of an instance in an HTML value among all the instances in
 * it, in the order they appear.
 */

/**
 * A reference to an entry made by a Relation field of an editor component.
 * @typedef {object} ComponentReference
 * @property {Entry} entry Entry holding the reference.
 * @property {InternalLocaleCode} locale Locale of the content.
 * @property {FieldKeyPath} keyPath Key path of the value of the RichText field of the entry.
 * @property {MarkdownField | RichTextField} fieldConfig Configuration of that field.
 * @property {RichTextValueFormat} format Format of that value.
 * @property {ComponentStep[]} steps Component instances the reference is in, the outermost first.
 * The last one holds the Relation field.
 * @property {RelationField} relationFieldConfig Configuration of the Relation field.
 * @property {FieldKeyPath} relationKeyPath Key path of the value within the `props` of the last
 * step, e.g. `authors.1`.
 * @property {string | number | boolean} value Referencing value.
 */

/**
 * @callback IsReference
 * @param {RelationField} fieldConfig Relation field configuration.
 * @param {string | number | boolean} value Value.
 * @param {InternalLocaleCode} locale Locale of the content holding the value.
 * @returns {boolean} Whether the value is a reference to collect.
 */

/**
 * What the scan of the values of a field of the entry needs.
 * @typedef {object} RootScan
 * @property {RootFieldContext} root Root field context.
 * @property {ResolvedEditorComponentDefinition[]} defs Components available in the field.
 * @property {Set<string>} ids IDs of the components that can hold a reference.
 * @property {Map<MarkdownField | RichTextField, Map<string, ResolvedEditorComponentDefinition[]>>}
 * nestedDefs Components available in the fields within components, keyed by field and the IDs of
 * the components they’re in.
 */

/**
 * @typedef {object} ScanArgs
 * @property {Entry} entry Entry to scan.
 * @property {ResolvedRichTextField[]} fields Fields of its collection (and file).
 * @property {InternalLocaleCode} locale Locale to look into.
 */

/**
 * Check, much faster than {@link findInstances} does, if a Markdown value can have an instance of
 * any of the given components. It never returns `false` for a value that has one.
 * @param {string} value Value with LF line endings.
 * @param {ResolvedEditorComponentDefinition[]} defs Component definitions.
 * @returns {boolean} Result.
 */
export const mayHaveInstances = (value, defs) => {
  const blockDefs = defs.filter((def) => !isInlineComponentDef(def));

  // As in the editor, a block component starts on a line of its own
  for (
    let index = 0;
    blockDefs.length && index < value.length;
    index = value.indexOf('\n', index) + 1 || value.length
  ) {
    if (value[index] !== '\n') {
      const text = value.slice(index);

      if (blockDefs.some((def) => matchBlockInstance(text, def))) {
        return true;
      }
    }
  }

  const lines = getLineContentRanges(value);

  return defs.filter(isInlineComponentDef).some((def) => {
    /**
     * Check if the component is found in the given text.
     * @param {string} text Text.
     * @returns {boolean} Result.
     */
    const isFound = (text) => !findMatches(text, def)[Symbol.iterator]().next().done;

    // A tag is read with the whole value
    if (def.tag) {
      return isFound(value);
    }

    // An anchored pattern is matched against pieces of lines, which only the full scan makes out
    return (
      isAnchoredPattern(def.pattern) ||
      lines.some(([start, end]) => isFound(value.slice(start, end)))
    );
  });
};

/**
 * Call the given function for each Relation and RichText field value in the values of a component.
 * @param {any} values Values of an object, which can be anything `fromBlock` returns.
 * @param {Field[]} fields Fields the object is made of.
 * @param {string} prefix Key path of the object, with a trailing period, or an empty string.
 * @param {(value: any, field: Field, keyPath: FieldKeyPath) => void} callback Function.
 */
const forEachValue = (values, fields, prefix, callback) => {
  if (!isObject(values)) {
    return;
  }

  /**
   * Visit the value of a field.
   * @param {any} value Value.
   * @param {Field} field Field configuration.
   * @param {FieldKeyPath} keyPath Key path.
   */
  const visit = (value, field, keyPath) => {
    if (field.widget === 'relation' || isRichTextField(field)) {
      callback(value, field, keyPath);

      return;
    }

    mapSubValues(
      value,
      field,
      (obj, subFields, index) => {
        const path = index === undefined ? keyPath : `${keyPath}.${index}`;

        forEachValue(obj, subFields, `${path}.`, callback);
      },
      (item, subField, index) => {
        visit(item, subField, `${keyPath}.${index}`);
      },
    );
  };

  fields.forEach((field) => {
    visit(/** @type {any} */ (values)[field.name], field, `${prefix}${field.name}`);
  });
};

/**
 * Find the instances of the components in a value.
 * @param {string} value Value.
 * @param {object} args Arguments.
 * @param {MarkdownField | RichTextField} args.fieldConfig Field configuration.
 * @param {RootFieldContext} args.root Root field context.
 * @param {ResolvedEditorComponentDefinition[]} args.defs Components available in the field.
 * @param {Set<string>} args.ids IDs of the components that can hold a reference.
 * @param {boolean} args.includeUnreadable Whether to include the instances in a value with syntax
 * that can’t be read, which can’t be changed.
 * @returns {Pick<ComponentStep, 'def' | 'props' | 'instance' | 'element' | 'position'>[]} Instances
 * of those components, with their values.
 */
const findComponents = (value, { fieldConfig, root, defs, ids, includeUnreadable }) => {
  const referencingDefs = defs.filter(({ id }) => ids.has(id));

  if (!referencingDefs.length) {
    return [];
  }

  if (getValueFormat(fieldConfig) === 'html') {
    const template = document.createElement('template');

    template.innerHTML = value;

    return findElementInstances(template.content, defs)
      .map((instance, position) => ({ ...instance, position }))
      .filter(({ def }) => ids.has(def.id));
  }

  const text = value.replaceAll('\r\n', '\n');

  if (!mayHaveInstances(text, referencingDefs)) {
    return [];
  }

  // Every component is looked for, as another one can take the place of a referencing one
  return findInstances(text, defs, {
    fieldConfig,
    rootFieldConfig: root.rootFieldConfig,
    syntax: root.syntax,
    /**
     * Ignore an instance `fromBlock` has thrown on.
     */
    onSkip: () => {},
  }).flatMap((instance) => {
    const { def, match, isProtected, isUnreadable } = instance;
    const isSkipped = isProtected && !(includeUnreadable && isUnreadable);
    const props = !isSkipped && ids.has(def.id) ? getPropsFromMatch(def, match) : undefined;

    return props ? [{ def, props, instance }] : [];
  });
};

/**
 * Create a function finding the references to the target made by editor components in an entry.
 * @param {object} args Arguments.
 * @param {ReferenceTarget} args.target Target.
 * @param {IsReference} args.isReference Function telling which values are references to collect.
 * @param {boolean} [args.includeUnreadable] Whether to include the references in a value with
 * syntax that can’t be read, like broken MDX, which the editor doesn’t load and which can’t be
 * changed.
 * @returns {(args: ScanArgs) => ComponentReference[]} Function returning the references of an
 * entry in the order they appear, given the fields `getReferencingRichTextFields()` returned for
 * the same target.
 */
export const createComponentReferenceScanner = ({
  target,
  isReference,
  includeUnreadable = false,
}) => {
  /**
   * Get the components available in a field. Those of a field within components are cached by the
   * field and the components it’s in.
   * @param {RootScan} scan Scan of the field of the entry.
   * @param {MarkdownField | RichTextField} fieldConfig Field configuration.
   * @param {ComponentStep[]} steps Instances the value of the field is in.
   * @returns {ResolvedEditorComponentDefinition[]} Component definitions.
   */
  const getDefs = ({ root, defs, nestedDefs }, fieldConfig, steps) => {
    if (!steps.length) {
      return defs;
    }

    const parentComponentNames = steps.map(({ def }) => def.id);

    return getOrCreate(
      getOrCreate(nestedDefs, fieldConfig, () => new Map()),
      JSON.stringify(parentComponentNames),
      () => getFieldComponentDefs({ fieldConfig, root, parentComponentNames }),
    );
  };

  /**
   * Scan a value of a RichText field.
   * @param {string} value Value.
   * @param {object} args Arguments.
   * @param {MarkdownField | RichTextField} args.fieldConfig Field configuration.
   * @param {RootScan} args.scan Scan of the field of the entry.
   * @param {ComponentStep[]} args.steps Instances the value is in.
   * @param {FieldKeyPath} [args.propKeyPath] Key path of the field within the last instance.
   * @param {(steps: ComponentStep[], relation: Pick<ComponentReference,
   * 'relationFieldConfig' | 'relationKeyPath' | 'value'>) => void} args.onFind Function called with
   * each Relation field value.
   */
  const scanValue = (value, args) => {
    const { fieldConfig, scan, steps, propKeyPath, onFind } = args;

    const components = findComponents(value, {
      fieldConfig,
      root: scan.root,
      defs: getDefs(scan, fieldConfig, steps),
      ids: scan.ids,
      includeUnreadable,
    });

    components.forEach((found) => {
      const nextSteps = [...steps, { ...found, fieldConfig, propKeyPath }];

      // `fromBlock` is developer code, whose values can be anything
      try {
        forEachValue(found.props, found.def.fields, '', (item, field, keyPath) => {
          if (field.widget === 'relation') {
            const relationFieldConfig = /** @type {RelationField} */ (field);
            const isList = Array.isArray(item);

            // Another Relation field of the component can hold the same value for another entry
            if (!findRelationTargets({ fieldConfig: relationFieldConfig, ...target }).length) {
              return;
            }

            (isList ? item : [item]).forEach((entryValue, index) => {
              if (['string', 'number', 'boolean'].includes(typeof entryValue)) {
                onFind(nextSteps, {
                  relationFieldConfig,
                  relationKeyPath: isList ? `${keyPath}.${index}` : keyPath,
                  value: entryValue,
                });
              }
            });
          } else if (typeof item === 'string' && nextSteps.length < MAX_DEPTH) {
            scanValue(item, {
              fieldConfig: /** @type {MarkdownField | RichTextField} */ (field),
              scan,
              steps: nextSteps,
              propKeyPath: keyPath,
              onFind,
            });
          }
        });
      } catch (ex) {
        // eslint-disable-next-line no-console
        console.error(ex);
      }
    });
  };

  /**
   * What the scan of a field needs, which only depends on its configuration and syntax, so it’s
   * worked out once for all the entries.
   * @type {WeakMap<MarkdownField | RichTextField, Map<TextEditorSyntax | undefined,
   * RootScan>>}
   */
  const rootCache = new WeakMap();

  /**
   * Get the root context of a field, the components available in it, the ones that can hold a
   * reference, and a cache of the components available within them.
   * @param {MarkdownField | RichTextField} fieldConfig Field configuration.
   * @param {TextEditorSyntax | undefined} syntax Syntax.
   * @returns {RootScan} Result.
   */
  const getRoot = (fieldConfig, syntax) =>
    getOrCreate(
      getOrCreate(rootCache, fieldConfig, () => new Map()),
      syntax,
      () => {
        const root = { rootFieldConfig: fieldConfig, syntax };
        const defs = getFieldComponentDefs({ fieldConfig, root });

        return {
          root,
          defs,
          ids: getReferencingComponentIds({ defs, root, target }),
          nestedDefs: new Map(),
        };
      },
    );

  return ({ entry, fields, locale }) => {
    const content = getEntryLocaleFile(entry, { locale })?.content;

    if (!content || !fields.length) {
      return [];
    }

    const [{ sourceCollection, sourceCollectionFile }] = fields;
    const isIndexFile = isCollectionIndexFile(sourceCollection, entry);

    const keyPaths = new Set(
      fields
        // The index file has its own fields, listed separately
        .filter((field) => field.isIndexFile === isIndexFile)
        .flatMap(({ keyPath, valuePattern }) =>
          getRelationKeyPaths({ content, keyPath, valuePattern }),
        ),
    );

    /** @type {ComponentReference[]} */
    const references = [];

    keyPaths.forEach((keyPath) => {
      const value = content[keyPath];

      // The configuration of this very value, which depends on the type of a variable list item
      const config = getField({
        collectionName: sourceCollection.name,
        fileName: sourceCollectionFile?.name,
        isIndexFile,
        keyPath,
        valueMap: content,
      });

      if (typeof value !== 'string' || !config || !isRichTextField(config)) {
        return;
      }

      // A value the scan can’t handle is left out rather than failing the whole list
      try {
        const syntax = getFieldSyntax({
          fieldConfig: config,
          keyPath,
          draft: /** @type {any} */ ({
            collection: sourceCollection,
            collectionFile: sourceCollectionFile,
            isIndexFile,
          }),
        });

        scanValue(value, {
          fieldConfig: config,
          scan: getRoot(config, syntax),
          steps: [],
          /**
           * Collect a reference.
           * @param {ComponentStep[]} steps Instances the value is in.
           * @param {Pick<ComponentReference, 'relationFieldConfig' | 'relationKeyPath' | 'value'>}
           * relation Relation field value.
           */
          onFind: (steps, relation) => {
            if (isReference(relation.relationFieldConfig, relation.value, locale)) {
              references.push({
                entry,
                locale,
                keyPath,
                fieldConfig: config,
                format: getValueFormat(config),
                steps,
                ...relation,
              });
            }
          },
        });
      } catch (ex) {
        // eslint-disable-next-line no-console
        console.error(ex);
      }
    });

    return references;
  };
};
