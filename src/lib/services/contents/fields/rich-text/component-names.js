/**
 * The names of editor components and toolbar menu items, as used in the configuration. Both the
 * editor and the config parser follow these rules.
 */

import { customComponentRegistry } from '$lib/services/api/registries';
import { BUILTIN_COMPONENTS, TOOLBAR_MENU_ITEMS } from '$lib/services/contents/fields/rich-text';
import {
  getCustomComponentId,
  getCustomComponentName,
} from '$lib/services/contents/fields/rich-text/components/definitions';
import { MORE_COMPONENT_ID } from '$lib/services/contents/fields/rich-text/components/more';

/**
 * @import { RichTextFieldDefaults } from '$lib/types/public';
 */

/**
 * Get the editor component names of a field without the `editor_components` option: the field
 * defaults, or all the built-in and custom components, except `table` and `hr`.
 * @param {RichTextFieldDefaults | undefined} defaults The `field_defaults.richtext` option.
 * @returns {string[]} Component names.
 */
export const getDefaultEditorComponentNames = (defaults) =>
  defaults?.editor_components ?? [...BUILTIN_COMPONENTS, ...customComponentRegistry.keys()];

/**
 * Get the key of an item of the `toolbar_menus` option, which is the same for any name of the item.
 * A custom component can be named with or without the `x-` prefix of its ID, and the prefix in the
 * key tells it apart from a button of the same name.
 * @param {string} name Item name.
 * @returns {string | undefined} Key, or `undefined` if the item can’t be placed in a toolbar menu.
 */
export const getToolbarMenuItemKey = (name) => {
  // The configuration can hold anything, like a number
  if (typeof name !== 'string') {
    return undefined;
  }

  const customName = getCustomComponentName(name);

  // Unlike other buttons, the built-in More Tag component and the Insert Equation button give way
  // to a custom component of the same name
  if (
    TOOLBAR_MENU_ITEMS.includes(name) &&
    !([MORE_COMPONENT_ID, 'math'].includes(name) && customName)
  ) {
    return name;
  }

  return customName ? getCustomComponentId(customName) : undefined;
};
