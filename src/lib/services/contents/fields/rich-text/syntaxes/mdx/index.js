/**
 * The built-in MDX syntax: the one of Sveltia UI, with the parts the CMS adds to it. Everything
 * that only MDX needs is here, so a syntax registered with `CMS.registerEditorSyntax()` is made the
 * same way.
 */

import { mdxSyntax } from '@sveltia/ui';

import { MDX_MORE_TAG } from '$lib/services/contents/fields/rich-text/components/more';
import { convertImageToMdx } from '$lib/services/contents/fields/rich-text/syntaxes/mdx/image';
import { addImportStatement } from '$lib/services/contents/fields/rich-text/syntaxes/mdx/import';
import { convertMdxToMarkdown } from '$lib/services/contents/fields/rich-text/syntaxes/mdx/preview';

/**
 * @import { CmsEditorSyntax } from '$lib/types/private';
 * @import { EditorSyntax } from '$lib/types/public';
 */

/**
 * MDX with what the CMS adds: the `import` statement a component with the `jsx.import` option
 * needs, the built-in image components written as MDX, and the preview.
 * @type {CmsEditorSyntax}
 */
export const mdxEditorSyntax = {
  ...mdxSyntax,
  convertToMarkdown: convertMdxToMarkdown,
  convertImage: convertImageToMdx,
  moreTag: MDX_MORE_TAG,
  /**
   * Add the `import` statement of a component about to be inserted to the statements of the field,
   * if it has one.
   * @type {NonNullable<EditorSyntax['onInsertComponent']>}
   */
  onInsertComponent: ({ component: { jsx }, statements }) =>
    jsx ? addImportStatement(statements, jsx) : undefined,
};
