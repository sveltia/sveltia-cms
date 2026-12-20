import { cmsConfig } from '$lib/services/config';

/**
 * @import { TextEditorMode, TextEditorNodeType } from '@sveltia/ui';
 * @import {
 * MarkdownField,
 * RichTextEditorButtonName,
 * RichTextEditorComponentName,
 * RichTextEditorMode,
 * RichTextField,
 * } from '$lib/types/public';
 */

/**
 * Regular expression to match the component name prefix in the key path, e.g. `body:c12:`.
 * @type {RegExp}
 */
export const COMPONENT_NAME_PREFIX_REGEX = /^.+?:\w+:/;

/**
 * Remove the component name prefix from a key path, e.g. `body:c12:src` → `src`, to look up
 * a rich text editor component’s field in the component definition. A key path without the prefix
 * is returned as is.
 * @param {string} keyPath Key path.
 * @returns {string} Key path without the prefix.
 */
export const stripComponentNamePrefix = (keyPath) =>
  keyPath.replace(COMPONENT_NAME_PREFIX_REGEX, '');

/**
 * The default `modes` property options.
 * @type {RichTextEditorMode[]}
 */
export const DEFAULT_MODES = ['rich_text', 'raw'];

/**
 * Key is a name used in Netlify/Decap CMS, value is a name used in Sveltia UI.
 * @type {Record<RichTextEditorMode, TextEditorMode>}
 */
export const NODE_NAME_MAP = {
  rich_text: 'rich-text',
  raw: 'plain-text',
};

/**
 * Buttons that format text within a paragraph, the only ones a field with `multiline: false` can
 * use. The other buttons format a whole block.
 * @type {RichTextEditorButtonName[]}
 */
export const INLINE_BUTTONS = ['bold', 'italic', 'underline', 'strikethrough', 'code', 'link'];

/**
 * Buttons that format a whole block, which a field with `multiline: false` can’t use.
 * @type {RichTextEditorButtonName[]}
 */
export const BLOCK_BUTTONS = [
  'heading-one',
  'heading-two',
  'heading-three',
  'heading-four',
  'heading-five',
  'heading-six',
  'bulleted-list',
  'numbered-list',
  'task-list',
  'quote',
  'align',
];

/**
 * Buttons only available with the `html` format, as Markdown has no syntax for them. They’re not
 * enabled by default: they have to be listed in the `buttons` option.
 * @type {RichTextEditorButtonName[]}
 */
export const HTML_ONLY_BUTTONS = ['underline', 'align'];

/**
 * Buttons not enabled by default: the HTML-only ones, and `task-list`, as task lists are a GitHub
 * Flavored Markdown extension that not every Markdown renderer supports.
 * @type {RichTextEditorButtonName[]}
 */
export const OPTIONAL_BUTTONS = [...HTML_ONLY_BUTTONS, 'task-list'];

/**
 * The default `buttons` property options: all the buttons but the optional ones.
 * @type {RichTextEditorButtonName[]}
 */
export const DEFAULT_BUTTONS = [...INLINE_BUTTONS, ...BLOCK_BUTTONS].filter(
  (name) => !OPTIONAL_BUTTONS.includes(name),
);

/**
 * Key is a name used in Netlify/Decap CMS, value is a name used in Sveltia UI. The built-in
 * `code-block`, `table` and `hr` components are implemented as buttons in Sveltia UI.
 * @type {Record<RichTextEditorButtonName | 'code-block' | 'table' | 'hr', TextEditorNodeType>}
 */
export const BUTTON_NAME_MAP = {
  bold: 'bold',
  italic: 'italic',
  underline: 'underline',
  strikethrough: 'strikethrough',
  code: 'code',
  link: 'link',
  'heading-one': 'heading-1',
  'heading-two': 'heading-2',
  'heading-three': 'heading-3',
  'heading-four': 'heading-4',
  'heading-five': 'heading-5',
  'heading-six': 'heading-6',
  'bulleted-list': 'bulleted-list',
  'numbered-list': 'numbered-list',
  'task-list': 'task-list',
  quote: 'blockquote',
  align: 'align',
  'code-block': 'code-block',
  table: 'table',
  hr: 'horizontal-rule',
};

/**
 * Built-in editor components implemented as buttons in Sveltia UI rather than as editor components.
 * They’re all blocks.
 * @type {('code-block' | 'table' | 'hr')[]}
 */
export const BUTTON_COMPONENTS = ['code-block', 'table', 'hr'];

/**
 * Built-in editor component names enabled by default. `code-block` is a button in Sveltia CMS, but
 * it’s included here for consistency with the Netlify/Decap CMS API. The `table`, `hr` and `more`
 * components are left out: they have to be enabled with the `editor_components` option.
 * @type {RichTextEditorComponentName[]}
 */
export const BUILTIN_COMPONENTS = ['code-block', 'image'];

/**
 * Names of the buttons and built-in editor components that can be moved into a custom toolbar menu,
 * in addition to custom components. The other buttons format a whole block and stay where they are,
 * and so does `code-block`, which is one of them.
 * @type {string[]}
 */
export const TOOLBAR_MENU_ITEMS = [...INLINE_BUTTONS, 'math', 'image', 'table', 'hr', 'more'];

/**
 * Get the format of the given field’s value, falling back to the `field_defaults.richtext` option.
 * MDX counts as Markdown; use `getFieldSyntax()` to tell them apart. Only the RichText field type
 * supports the `format` option, as the Markdown field type, its alias, always holds Markdown.
 * @param {MarkdownField | RichTextField} fieldConfig Field configuration.
 * @returns {'markdown' | 'html'} Format.
 */
export const getValueFormat = (fieldConfig) => {
  if (fieldConfig.widget !== 'richtext') {
    return 'markdown';
  }

  const { format = cmsConfig.current?.field_defaults?.richtext?.format } = fieldConfig;

  return format === 'html' ? 'html' : 'markdown';
};
