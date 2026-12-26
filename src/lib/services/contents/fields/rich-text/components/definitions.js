import { customComponentRegistry } from '$lib/services/api/registries';
import { createDelimitedPattern } from '$lib/services/contents/fields/rich-text/components/delimiters';
import {
  getCustomImageComponentDef,
  getImageComponentDefs,
} from '$lib/services/contents/fields/rich-text/components/image';
import {
  isInlinePatternComponent,
  resolveInlinePatternComponent,
} from '$lib/services/contents/fields/rich-text/components/inline-pattern';
import {
  getMoreComponentDef,
  MORE_COMPONENT_ID,
} from '$lib/services/contents/fields/rich-text/components/more';
import {
  isTagComponent,
  resolveTagComponent,
} from '$lib/services/contents/fields/rich-text/components/tag-components';

/**
 * @import { ResolvedEditorComponentDefinition } from '$lib/types/private';
 * @import { CustomEditorComponentDefinition } from '$lib/types/public';
 */

/**
 * Prefix of the IDs of custom components, which avoids conflicts with the built-in components and
 * Lexical’s built-in node types, such as `code`.
 */
const CUSTOM_COMPONENT_ID_PREFIX = 'x-';

/**
 * Get the ID of the definition of a custom component.
 * @param {string} name Name registered with the `CMS.registerEditorComponent()` API.
 * @returns {string} ID, like `x-youtube`.
 */
export const getCustomComponentId = (name) => `${CUSTOM_COMPONENT_ID_PREFIX}${name}`;

/**
 * Check if the given ID is of a custom component, rather than a built-in one.
 * @param {string} id ID of a component definition.
 * @returns {boolean} Result.
 */
export const isCustomComponentId = (id) => id.startsWith(CUSTOM_COMPONENT_ID_PREFIX);

/**
 * Remove the prefix from the ID of a custom component.
 * @param {string} id ID of a component definition.
 * @returns {string} Name, or the given string if it has no prefix.
 */
export const stripCustomComponentPrefix = (id) =>
  isCustomComponentId(id) ? id.slice(CUSTOM_COMPONENT_ID_PREFIX.length) : id;

/**
 * Resolve a custom component name, which is either the name registered with the
 * `CMS.registerEditorComponent()` API, like `youtube`, or the ID of its definition returned by
 * {@link getComponentDef}, like `x-youtube`. The latter is stored as the `__sc_component_name`
 * value of a component in an entry draft, and passed to the fields within the component.
 * @param {string | undefined} name Component name or ID.
 * @returns {string | undefined} Name registered with the API, or `undefined` if the name doesn’t
 * belong to a custom component, e.g. a built-in component name.
 */
export const getCustomComponentName = (name) => {
  if (!name) {
    return undefined;
  }

  if (customComponentRegistry.has(name)) {
    return name;
  }

  const unprefixedName = stripCustomComponentPrefix(name);

  return unprefixedName !== name && customComponentRegistry.has(unprefixedName)
    ? unprefixedName
    : undefined;
};

/**
 * Convert the definition of a custom component to the shape of a field-based one with a pattern.
 * @param {CustomEditorComponentDefinition} definition Definition passed to the
 * `CMS.registerEditorComponent()` API.
 * @returns {ResolvedEditorComponentDefinition} Resolved definition.
 */
const resolveCustomComponent = (definition) => {
  if (isInlinePatternComponent(definition)) {
    return resolveInlinePatternComponent(definition);
  }

  if (isTagComponent(definition)) {
    return resolveTagComponent(definition);
  }

  const resolved = /** @type {ResolvedEditorComponentDefinition} */ (definition);
  const { pattern, delimiters } = resolved;

  return delimiters
    ? { ...resolved, pattern: createDelimitedPattern(pattern, delimiters) }
    : resolved;
};

/**
 * Get a component definition.
 * @param {string} name Component name. For a custom component, this can be either the name
 * registered with the API or the prefixed ID of its definition. See {@link getCustomComponentName}.
 * @returns {ResolvedEditorComponentDefinition | undefined} Definition. A pattern-based inline
 * component is converted to the shape of a field-based one with `resolveInlinePatternComponent()`,
 * one with the `tag` or `jsx` option with `resolveTagComponent()`, and one with the `delimiters`
 * option gets a pattern from `createDelimitedPattern()`.
 */
export const getComponentDef = (name) => {
  const customComponentName = getCustomComponentName(name);

  if (customComponentName) {
    const registeredDef = customComponentRegistry.get(customComponentName);

    const customComponentDef = resolveCustomComponent(
      /** @type {CustomEditorComponentDefinition} */ (registeredDef),
    );

    return {
      ...customComponentDef,
      // Only the built-in More Tag component is shown as a divider, so ignore a property of the
      // same name that a custom definition may have
      ...('divider' in customComponentDef && { divider: false }),
      id: getCustomComponentId(customComponentName),
      // The label is optional; fall back to the registered name
      label: customComponentDef.label ?? customComponentName,
    };
  }

  if (name === MORE_COMPONENT_ID) {
    return getMoreComponentDef();
  }

  return getCustomImageComponentDef(name) ?? getImageComponentDefs().find(({ id }) => id === name);
};
