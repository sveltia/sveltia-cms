import { getRichTextItemProperty } from '$lib/services/config/image-fields';
import { checkPropertyList } from '$lib/services/config/parser/fields/image';
import { addMessage, checkUnsupportedOptions } from '$lib/services/config/parser/utils/validator';
import {
  BLOCK_BUTTONS,
  BUTTON_COMPONENTS,
  DEFAULT_BUTTONS,
  INLINE_BUTTONS,
} from '$lib/services/contents/fields/rich-text';
import {
  getDefaultEditorComponentNames,
  getToolbarMenuItemKey,
} from '$lib/services/contents/fields/rich-text/component-names';
import {
  getComponentDef,
  getCustomComponentName,
} from '$lib/services/contents/fields/rich-text/components/definitions';
import { isInlineComponentDef } from '$lib/services/contents/fields/rich-text/components/utils';

/**
 * @import { FieldParserArgs, UnsupportedOption } from '$lib/types/private';
 * @import { MarkdownField, RichTextField } from '$lib/types/public';
 */

/**
 * Unsupported options for RichText fields.
 * @type {UnsupportedOption[]}
 */
const UNSUPPORTED_OPTIONS = [
  // Deprecated camelCase option in Netlify/Decap CMS config, should be converted to snake_case.
  { prop: 'editorComponents', newProp: 'editor_components' },
];

/**
 * Check whether the given editor component is a block, which a single-line field can’t hold. The
 * built-in ones implemented as buttons are, while any other one is unless its resolved definition
 * is matched within a paragraph, as a pattern-based inline component or the built-in `image` is.
 * An unknown component isn’t reported here.
 * @param {string} name Component name.
 * @returns {boolean} Result.
 */
const isBlockComponent = (name) => {
  if (/** @type {string[]} */ (BUTTON_COMPONENTS).includes(name)) {
    return true;
  }

  const definition = getComponentDef(name);

  return !!definition && !isInlineComponentDef(definition);
};

/**
 * Warn about the block-level buttons and editor components listed for a single-line field, which
 * the editor leaves out, as it only holds inline content.
 * @param {FieldParserArgs} args Arguments.
 */
const checkSingleLineOptions = ({ config, context, collectors }) => {
  const {
    multiline = context.cmsConfig?.field_defaults?.richtext?.multiline ?? true,
    buttons,
    editor_components: editorComponents,
  } = /** @type {MarkdownField | RichTextField} */ (config);

  if (multiline !== false) {
    return;
  }

  /**
   * Each option with its listed names, and the check for a block-level item.
   * @type {[string, string[] | undefined, (name: string) => boolean][]}
   */
  const options = [
    // An unknown button name is reported against the JSON schema instead
    ['buttons', buttons, (name) => /** @type {string[]} */ (BLOCK_BUTTONS).includes(name)],
    ['editor_components', editorComponents, isBlockComponent],
  ];

  options.forEach(([option, names, isBlock]) => {
    if (!Array.isArray(names)) {
      return;
    }

    names.filter(isBlock).forEach((name) => {
      addMessage({
        type: 'warning',
        strKey: 'single_line_block_item',
        values: { option, name },
        context,
        collectors,
      });
    });
  });
};

/**
 * Check the `image_fields` option, which can also come from the field defaults.
 * @param {FieldParserArgs} args Arguments.
 */
const checkImageFields = ({ config, context, collectors }) => {
  const defaults = context.cmsConfig?.field_defaults?.richtext;

  const {
    image_fields: items = defaults?.image_fields,
    linked_images: linked = defaults?.linked_images,
    captioned_images: captioned = defaults?.captioned_images,
  } = /** @type {MarkdownField | RichTextField} */ (config);

  if (!Array.isArray(items)) {
    return;
  }

  checkPropertyList({
    items,
    option: 'image_fields',
    getProperty: getRichTextItemProperty,
    context,
    collectors,
  });

  if (linked !== undefined || captioned !== undefined) {
    addMessage({ type: 'warning', strKey: 'image_fields_precedence', context, collectors });
  }
};

/**
 * Check the items of the `toolbar_menus` option, which can also come from the field defaults: each
 * has to be a button or component that can be moved into a menu, and be listed once. When the field
 * has the option itself, warn about an item that isn’t enabled as well.
 * @param {FieldParserArgs} args Arguments.
 */
const checkToolbarMenus = ({ config, context, collectors }) => {
  const defaults = context.cmsConfig?.field_defaults?.richtext;

  const {
    toolbar_menus: menus = defaults?.toolbar_menus,
    math = defaults?.math,
    buttons = defaults?.buttons ?? DEFAULT_BUTTONS,
    editor_components: editorComponents = getDefaultEditorComponentNames(defaults),
  } = /** @type {MarkdownField | RichTextField} */ (config);

  if (!Array.isArray(menus)) {
    return;
  }

  const isFieldOption = 'toolbar_menus' in config;
  // Either option can be `null` if its key is left empty
  const buttonNames = /** @type {string[]} */ (Array.isArray(buttons) ? buttons : []);
  const componentNames = Array.isArray(editorComponents) ? editorComponents : [];
  /** @type {Set<string>} */
  const listed = new Set();

  /**
   * Report a problem with an item.
   * @param {string} strKey Message key.
   * @param {string} name Item name.
   */
  const warn = (strKey, name) => {
    addMessage({ type: 'warning', strKey, values: { name }, context, collectors });
  };

  menus
    .flatMap((menu) => (Array.isArray(menu?.items) ? menu.items : []))
    .forEach((/** @type {string} */ name) => {
      const key = getToolbarMenuItemKey(name);

      if (!key) {
        warn('toolbar_menu_item_unsupported', name);

        return;
      }

      if (listed.has(key)) {
        warn('toolbar_menu_item_duplicate', name);

        return;
      }

      listed.add(key);

      // The Insert Equation button comes with the `math` option
      if (key === 'math') {
        if (isFieldOption && !math) {
          warn('toolbar_menu_math_disabled', name);
        }

        return;
      }

      // The name without the `x-` prefix, as `editor_components` takes either
      const target = getCustomComponentName(key) ?? key;

      const enabled = /** @type {string[]} */ (INLINE_BUTTONS).includes(name)
        ? buttonNames.includes(name)
        : componentNames.some((item) => (getCustomComponentName(item) ?? item) === target);

      if (isFieldOption && !enabled) {
        warn('toolbar_menu_item_disabled', name);
      }
    });
};

/**
 * Parse and validate a RichText field configuration.
 * @param {FieldParserArgs} args Arguments.
 */
export const parseRichTextFieldConfig = (args) => {
  checkUnsupportedOptions({ ...args, UNSUPPORTED_OPTIONS });
  checkSingleLineOptions(args);
  checkImageFields(args);
  checkToolbarMenus(args);

  const { config, context, collectors } = args;

  // Its editor components can have Relation fields, whose references are looked up later
  collectors.richTextFields.add({
    fieldConfig: /** @type {MarkdownField | RichTextField} */ (config),
    context,
  });
};
