import { customEditorSyntaxRegistry } from '$lib/services/api/registries';
import { MARKDOWN_EXTENSIONS } from '$lib/services/contents/file/constants';

/**
 * @import { EditorSyntax } from '$lib/types/public';
 */

/**
 * Get the Markdown file extensions: the built-in ones, and those of the syntaxes registered with
 * `CMS.registerEditorSyntax()` that have the `extensions` option. The registry is read every time,
 * so a syntax registered after the configuration is parsed counts as soon as it’s registered.
 * @returns {string[]} Extensions, without a dot.
 */
export const getMarkdownExtensions = () => [
  ...MARKDOWN_EXTENSIONS,
  ...[...customEditorSyntaxRegistry.values()].flatMap(({ extensions = [] }) => extensions),
];

/**
 * Check if the given file extension is a Markdown one, which can have front matter.
 * @param {string | undefined} extension File extension, without a dot.
 * @returns {boolean} Result.
 */
export const isMarkdownExtension = (extension) =>
  extension !== undefined && getMarkdownExtensions().includes(extension);

/**
 * Find the syntax registered for the given file extension with the `extensions` option, which is
 * the first one registered if more than one has it.
 * @param {string | undefined} extension File extension, without a dot.
 * @returns {(EditorSyntax & { name: string }) | undefined} Syntax, or `undefined` if there is none.
 */
export const findSyntaxByExtension = (extension) =>
  extension === undefined
    ? undefined
    : [...customEditorSyntaxRegistry.values()].find(({ extensions }) =>
        extensions?.includes(extension),
      );
