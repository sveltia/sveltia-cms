import { cmsConfig } from '$lib/services/config';
import {
  BUTTON_COMPONENTS,
  BUTTON_NAME_MAP,
  COMPONENT_NAME_PREFIX_REGEX,
  INLINE_BUTTONS,
} from '$lib/services/contents/fields/rich-text';
import {
  getDefaultEditorComponentNames,
  getToolbarMenuItemKey,
} from '$lib/services/contents/fields/rich-text/component-names';
import { getComponentDef } from '$lib/services/contents/fields/rich-text/components/definitions';
import {
  getCustomImageComponentId,
  getImageComponentId,
  isImageComponentId,
} from '$lib/services/contents/fields/rich-text/components/image';
import { reportUnavailableTagComponent } from '$lib/services/contents/fields/rich-text/components/tag-components';
import {
  supportsHTML,
  supportsSyntax,
} from '$lib/services/contents/fields/rich-text/components/utils';

/**
 * @import { TextEditorNodeType, TextEditorSyntax, TextEditorToolbarMenu } from '@sveltia/ui';
 * @import { ResolvedEditorComponentDefinition } from '$lib/types/private';
 * @import {
 * MarkdownField,
 * RichTextEditorButtonName,
 * RichTextField,
 * RichTextValueFormat,
 * } from '$lib/types/public';
 */

/**
 * Get the names of the editor components enabled for the given RichText/Markdown field. The
 * `editor_components` option defaults to the field defaults, then all the built-in and custom
 * components. The `image` component is replaced with `linked-image` unless the `linked_images`
 * option is disabled, and with an uncaptioned variant if the `captioned_images` option is disabled,
 * e.g. `uncaptioned-linked-image`. With the `image_fields` option, it’s replaced with one that has
 * those fields instead.
 * @param {MarkdownField | RichTextField} fieldConfig Field configuration.
 * @returns {string[]} Component names.
 */
export const getEditorComponentNames = (fieldConfig) => {
  const defaultConfig = cmsConfig.current?.field_defaults?.richtext ?? {};

  const {
    editor_components: editorComponents = getDefaultEditorComponentNames(defaultConfig),
    linked_images: linked = defaultConfig.linked_images ?? true,
    captioned_images: captioned = defaultConfig.captioned_images ?? true,
    image_fields: imageFields = defaultConfig.image_fields,
  } = fieldConfig;

  const imageComponentId = Array.isArray(imageFields)
    ? getCustomImageComponentId(imageFields)
    : getImageComponentId({ linked, captioned });

  return editorComponents.map((name) => (name === 'image' ? imageComponentId : name));
};

/**
 * Get the definitions of the editor components enabled for the given RichText/Markdown field,
 * leaving out any unknown component.
 * @param {MarkdownField | RichTextField} fieldConfig Field configuration.
 * @returns {ResolvedEditorComponentDefinition[]} Component definitions.
 */
export const getEditorComponentDefs = (fieldConfig) =>
  /** @type {ResolvedEditorComponentDefinition[]} */ (
    getEditorComponentNames(fieldConfig)
      .map((name) => getComponentDef(name))
      .filter((def) => !!def)
  );

/**
 * Get the toolbar buttons of a rich text editor. The `code-block`, `table` and `hr` components are
 * implemented as buttons, which are added when the components are enabled. Unknown button names
 * are left out.
 * @param {RichTextEditorButtonName[]} buttonNames Names of the buttons in the `buttons` option.
 * @param {string[]} componentNames Names of the enabled editor components.
 * @returns {TextEditorNodeType[]} Sveltia UI button names.
 */
export const getToolbarButtons = (buttonNames, componentNames) =>
  [...buttonNames, ...BUTTON_COMPONENTS.filter((name) => componentNames.includes(name))]
    // @ts-ignore
    .map((name) => BUTTON_NAME_MAP[name])
    .filter(Boolean);

/**
 * Get the custom toolbar menus of a rich text editor, with the items named as Sveltia UI knows
 * them: button names, and editor component IDs. An item that can’t be placed in a menu is left out.
 * The editor in turn ignores one that isn’t enabled.
 * @param {object} args Arguments.
 * @param {MarkdownField | RichTextField} args.fieldConfig Field configuration.
 * @param {string[]} args.componentNames Names of the enabled editor components, as returned by
 * {@link getEditorComponentNames}.
 * @returns {TextEditorToolbarMenu[]} Menus.
 */
export const getToolbarMenus = ({ fieldConfig, componentNames }) => {
  const {
    toolbar_menus: menus = cmsConfig.current?.field_defaults?.richtext?.toolbar_menus ?? [],
  } = fieldConfig;

  const imageComponentName = componentNames.find(isImageComponentId);

  /**
   * Get the Sveltia UI ID of the given item.
   * @param {string} name Button or component name.
   * @returns {string} ID.
   */
  const getItemId = (name) => {
    if (/** @type {string[]} */ ([...INLINE_BUTTONS, ...BUTTON_COMPONENTS]).includes(name)) {
      return BUTTON_NAME_MAP[/** @type {keyof typeof BUTTON_NAME_MAP} */ (name)];
    }

    // The Insert Equation button, which Sveltia UI adds with the `math` option
    if (getToolbarMenuItemKey(name) === 'math') {
      return name;
    }

    const componentName = name === 'image' ? (imageComponentName ?? name) : name;

    // The names left by the filter below are all of known components
    return /** @type {ResolvedEditorComponentDefinition} */ (getComponentDef(componentName)).id;
  };

  // A key or list entry left empty in the configuration comes as `null`
  if (!Array.isArray(menus)) {
    return [];
  }

  return menus.filter(Boolean).map(({ label, icon, items }) => ({
    label,
    icon,
    items: (Array.isArray(items) ? items : [])
      // The editor’s own names, like `horizontal-rule`, are not supported in the configuration
      .filter((name) => !!getToolbarMenuItemKey(name))
      .map(getItemId),
  }));
};

/**
 * Get the `allow_nested_components` option of the given RichText/Markdown field, falling back to
 * the field defaults, then `true`. A rich text editor within an editor component takes the option
 * from its root field, so pass that field’s configuration.
 * @param {MarkdownField | RichTextField | undefined} fieldConfig Field configuration.
 * @returns {boolean | 'exclude_self'} Option value.
 */
export const resolveAllowNestedComponents = (fieldConfig) =>
  fieldConfig?.allow_nested_components ??
  cmsConfig.current?.field_defaults?.richtext?.allow_nested_components ??
  true;

/**
 * Get the definitions of the editor components available in a rich text editor.
 * @param {object} args Arguments.
 * @param {MarkdownField | RichTextField} args.fieldConfig Field configuration.
 * @param {RichTextValueFormat} args.format Value format. Only the components with HTML syntax can
 * be used in HTML.
 * @param {TextEditorSyntax | undefined} [args.syntax] Syntax of the field. A component written as
 * a tag is only available with the syntax of the tag.
 * @param {boolean | 'exclude_self'} args.allowNestedComponents Resolved `allow_nested_components`
 * option. See {@link resolveAllowNestedComponents}.
 * @param {boolean} args.inEditorComponent Whether the editor is within an editor component.
 * @param {string[]} args.parentComponentNames IDs of the editor components the editor is within.
 * @returns {ResolvedEditorComponentDefinition[]} Component definitions.
 */
export const getAvailableComponentDefs = ({
  fieldConfig,
  format,
  syntax,
  allowNestedComponents,
  inEditorComponent,
  parentComponentNames,
}) => {
  if (inEditorComponent && !allowNestedComponents) {
    return [];
  }

  return (
    getEditorComponentDefs(fieldConfig)
      .filter((def) => format !== 'html' || supportsHTML(def))
      .filter((def) => {
        reportUnavailableTagComponent(def);

        return supportsSyntax(def, syntax);
      })
      // Compare the definition IDs, because the parent component names are the IDs, which are
      // prefixed for custom components, e.g. `x-youtube`
      .filter(
        (def) => allowNestedComponents !== 'exclude_self' || !parentComponentNames.includes(def.id),
      )
  );
};

/**
 * Get the keys of the extra values that belong to the editor components of a rich text field but
 * are no longer present in the editor. Left in place, they would trigger validation errors when the
 * entry is saved.
 * @param {Record<string, any>} extraValues Extra values of the locale.
 * @param {string} keyPath Key path of the rich text field.
 * @param {(prefix: string) => boolean} isPresent Function that tells whether the component with
 * the given key path prefix, e.g. `body:c12:`, is present in the editor.
 * @returns {string[]} Keys.
 */
export const getStaleExtraValueKeys = (extraValues, keyPath, isPresent) =>
  Object.keys(extraValues).filter((key) => {
    const [prefix] = key.match(COMPONENT_NAME_PREFIX_REGEX) ?? [];

    return !!prefix?.startsWith(`${keyPath}:`) && !isPresent(prefix);
  });
