import { _ } from '@sveltia/i18n';

/**
 * @import { ResolvedEditorComponentDefinition } from '$lib/types/private';
 */

/**
 * ID of the built-in More Tag component, which marks where the excerpt of an entry ends.
 */
export const MORE_COMPONENT_ID = 'more';

/**
 * The tag as written in Markdown.
 */
export const MORE_TAG = '<!--more-->';

/**
 * The tag as written in MDX, which has no HTML comments.
 */
export const MDX_MORE_TAG = '{/* more */}';

/**
 * Source of the patterns below, matching the tag in either syntax.
 */
const TAG_PATTERN_SOURCE = String.raw`(?:<!--[ \t]*more[ \t]*-->|\{\/\*[ \t]*more[ \t]*\*\/\})`;
/**
 * Pattern matching the tag on a line of its own. Both Hexo and Zola ignore the case and the spaces
 * within the comment, like `<!-- MORE -->`. Neither the tag within a line nor one with a custom
 * link text, like `<!--more Keep reading-->`, is matched, so it’s kept as text.
 */
const MORE_PATTERN = new RegExp(String.raw`^${TAG_PATTERN_SOURCE}[ \t]*$`, 'im');
/**
 * Pattern matching a string that is nothing but the tag.
 */
const WHOLE_TAG_PATTERN = new RegExp(`^${TAG_PATTERN_SOURCE}$`, 'i');

/**
 * Check if the given tag is written for MDX, which is only text in Markdown.
 * @param {string} tag Tag, or the line it’s on.
 * @returns {boolean} Result.
 */
export const isMdxMoreTag = (tag) => tag.startsWith('{');

/**
 * Get the definition of the built-in More Tag component with a localized label. It has no fields,
 * and is shown as a divider in the rich text editor. There is no HTML syntax, as the editor can’t
 * load HTML with a comment.
 * @returns {ResolvedEditorComponentDefinition} Definition.
 */
export const getMoreComponentDef = () => ({
  id: MORE_COMPONENT_ID,
  label: _('editor_components.more'),
  icon: 'insert_page_break',
  divider: true,
  fields: [],
  pattern: MORE_PATTERN,
  /**
   * Keep the tag as written.
   * @param {RegExpMatchArray} match Match.
   * @returns {{ source: string }} Values.
   */
  fromBlock: ([source]) => ({ source: source.trimEnd() }),
  /**
   * Write the tag. A node can be pasted with any values, and the divider doesn’t show them, so
   * nothing but a tag is ever written.
   * @param {Record<string, any>} props Values.
   * @returns {string} Tag.
   */
  toBlock: ({ source }) => (WHOLE_TAG_PATTERN.test(source) ? source : MORE_TAG),
  /**
   * Show nothing, as the published page does. A comment rather than an empty string keeps the text
   * before and after it apart, and unlike the tag itself, it isn’t matched again.
   * @returns {string} Preview.
   */
  toPreview: () => '<!-- -->',
});
