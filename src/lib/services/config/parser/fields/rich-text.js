import { getRichTextItemProperty } from '$lib/services/config/image-fields';
import { checkPropertyList } from '$lib/services/config/parser/fields/image';
import { addMessage, checkUnsupportedOptions } from '$lib/services/config/parser/utils/validator';
import { BLOCK_BUTTONS, BUTTON_COMPONENTS } from '$lib/services/contents/fields/rich-text';
import { getComponentDef } from '$lib/services/contents/fields/rich-text/components/definitions';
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
 * Parse and validate a RichText field configuration.
 * @param {FieldParserArgs} args Arguments.
 */
export const parseRichTextFieldConfig = (args) => {
  checkUnsupportedOptions({ ...args, UNSUPPORTED_OPTIONS });
  checkSingleLineOptions(args);
  checkImageFields(args);
};
