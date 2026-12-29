/**
 * Find the RichText and Markdown fields whose editor components can reference a collection through
 * a Relation field. The values of those Relation fields are stored in the body, so they’re not
 * among the fields {@link getReferencingRelationFields} returns.
 */

import { collectors } from '$lib/services/config';
import { getCollection } from '$lib/services/contents/collection';
import { getCollectionFile } from '$lib/services/contents/collection/files';
import { resolveRelationKeyPath } from '$lib/services/contents/entry/relations';
import { RICH_TEXT_FIELD_TYPES } from '$lib/services/contents/fields';
import { forEachSubFieldConfig } from '$lib/services/contents/fields/list/subfields';
import { findRelationTargets } from '$lib/services/contents/fields/relation/helpers/targets';
import { getValueFormat } from '$lib/services/contents/fields/rich-text';
import {
  getAvailableComponentDefs,
  resolveAllowNestedComponents,
} from '$lib/services/contents/fields/rich-text/options';
import { getFieldSyntax } from '$lib/services/contents/fields/rich-text/syntax';

/**
 * @import { TextEditorSyntax } from '@sveltia/ui';
 * @import { ResolvedEditorComponentDefinition, ResolvedRichTextField } from '$lib/types/private';
 * @import { Field, MarkdownField, RelationField, RichTextField } from '$lib/types/public';
 */

/**
 * @typedef {object} ReferenceTarget
 * @property {string} collectionName Target collection name.
 * @property {string} [fileName] Target file name, for file/singleton collections.
 */

/**
 * @typedef {object} RootFieldContext
 * @property {MarkdownField | RichTextField} rootFieldConfig Configuration of the field of the
 * entry, which the editors within its components follow.
 * @property {TextEditorSyntax | undefined} syntax Syntax of the field of the entry.
 */

/**
 * Check if a field is a RichText or Markdown field.
 * @param {Field} field Field configuration.
 * @returns {field is MarkdownField | RichTextField} Result.
 */
export const isRichTextField = (field) => RICH_TEXT_FIELD_TYPES.includes(field.widget ?? 'string');

/**
 * Get the definitions of the components available in the editor of a field, at the top level or
 * within a component.
 * @param {object} args Arguments.
 * @param {MarkdownField | RichTextField} args.fieldConfig Field configuration.
 * @param {RootFieldContext} args.root Root field context.
 * @param {string[]} [args.parentComponentNames] IDs of the components the field is within.
 * @returns {ResolvedEditorComponentDefinition[]} Component definitions.
 */
export const getFieldComponentDefs = ({ fieldConfig, root, parentComponentNames = [] }) =>
  getAvailableComponentDefs({
    fieldConfig,
    format: getValueFormat(fieldConfig),
    syntax: root.syntax,
    allowNestedComponents: resolveAllowNestedComponents(root.rootFieldConfig),
    inEditorComponent: !!parentComponentNames.length,
    parentComponentNames,
  });

/**
 * Get the IDs of the components that can hold a reference to the target: ones with a Relation field
 * pointing at it, or with a RichText field in which such a component is available, at any depth.
 * @param {object} args Arguments.
 * @param {ResolvedEditorComponentDefinition[]} args.defs Components available in the root field.
 * @param {RootFieldContext} args.root Root field context.
 * @param {ReferenceTarget} args.target Target.
 * @returns {Set<string>} Component IDs.
 */
export const getReferencingComponentIds = ({ defs, root, target }) => {
  /** @type {Map<string, string[]>} */
  const children = new Map();
  /** @type {Set<string>} */
  const ids = new Set();
  // The list grows while it’s being walked, as the components within others are found
  const queue = [...defs];

  for (let index = 0; index < queue.length; index += 1) {
    const { id, fields = [] } = queue[index];

    if (!children.has(id)) {
      /** @type {string[]} */
      const childIds = [];

      /**
       * Look for a Relation field pointing at the target, or a RichText field.
       * @param {Field} field Field configuration.
       */
      const visit = (field) => {
        if (field.widget === 'relation') {
          const fieldConfig = /** @type {RelationField} */ (field);

          if (findRelationTargets({ fieldConfig, ...target }).length) {
            ids.add(id);
          }
        } else if (isRichTextField(field)) {
          getFieldComponentDefs({ fieldConfig: field, root, parentComponentNames: [id] }).forEach(
            (def) => {
              childIds.push(def.id);
              queue.push(def);
            },
          );
        } else {
          forEachSubFieldConfig(field, field.name, visit);
        }
      };

      children.set(id, childIds);
      fields.forEach(visit);
    }
  }

  // A component holding one that can reference the target can as well. Repeat until no component is
  // added, as components can allow one another
  let size = -1;

  while (size !== ids.size) {
    size = ids.size;
    children.forEach((childIds, id) => {
      if (childIds.some((childId) => ids.has(childId))) {
        ids.add(id);
      }
    });
  }

  return ids;
};

/**
 * Find every RichText or Markdown field whose editor components can reference the given collection
 * — and, for a file/singleton collection, the given file — resolved down to the collection and key
 * path where its values are stored. Only the configuration is checked, so this is cheap enough
 * to be called reactively.
 * @param {ReferenceTarget} target Target.
 * @returns {ResolvedRichTextField[]} Fields. Fields within editor components are not included, as
 * they’re found through their root field.
 */
export const getReferencingRichTextFields = (target) =>
  [...collectors.richTextFields].flatMap(({ fieldConfig, context }) => {
    const sourceCollectionName = context.collection?.name;
    const sourceCollection = sourceCollectionName ? getCollection(sourceCollectionName) : undefined;

    if (!sourceCollection) {
      return [];
    }

    const sourceCollectionFile = getCollectionFile(sourceCollection, context.collectionFile?.name);
    const isIndexFile = !!context.isIndexFile;
    const { keyPath, valuePattern } = resolveRelationKeyPath({ fieldConfig, context });

    const root = {
      rootFieldConfig: fieldConfig,
      syntax: getFieldSyntax({
        fieldConfig,
        keyPath,
        draft: /** @type {any} */ ({
          collection: sourceCollection,
          collectionFile: sourceCollectionFile,
          isIndexFile,
        }),
      }),
    };

    const defs = getFieldComponentDefs({ fieldConfig, root });

    if (!getReferencingComponentIds({ defs, root, target }).size) {
      return [];
    }

    return [
      /** @type {ResolvedRichTextField} */ ({
        fieldConfig,
        sourceCollection,
        sourceCollectionFile,
        isIndexFile,
        keyPath,
        valuePattern,
      }),
    ];
  });
