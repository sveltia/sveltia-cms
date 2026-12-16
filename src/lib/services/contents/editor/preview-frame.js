import { customPreviewTemplateRegistry } from '$lib/services/api/registries';
import { escapeAttr } from '$lib/services/utils/string';

/**
 * @import { CustomPreviewTemplate } from '$lib/types/public';
 */

/**
 * Get the custom preview template registered for an entry.
 * @param {object} args Arguments.
 * @param {string} [args.collectionName] Collection name, or `_singletons` for a singleton file.
 * @param {string} [args.fileName] File name in a file/singleton collection.
 * @returns {CustomPreviewTemplate | undefined} Template, if any.
 */
export const getPreviewTemplate = ({ collectionName, fileName }) =>
  customPreviewTemplateRegistry.get(/** @type {string} */ (fileName ?? collectionName));

/**
 * Styles that show which element Click-to-Highlight would select. Of the elements marked with
 * `data-key-path` under the pointer, only the innermost one, which a click picks, gets a
 * translucent tint of the CMS accent color, faded in and out over 200ms, except on a touch screen,
 * where the hover state sticks after a tap; a focused one gets a focus ring. Wrapped in `:where()`
 * so that any rule of the preview styles or template overrides them, including the transition.
 */
export const PREVIEW_FRAME_HINT_STYLES = [
  ':where([data-key-path]) {',
  '  transition: background-color 200ms;',
  '}',
  '@media (hover: hover) {',
  '  :where([data-key-path]:hover:not(:has([data-key-path]:hover))) {',
  '    background-color: hsl(210 80% 50% / 6%);',
  '  }',
  '}',
  ':where([data-key-path]:focus-visible) {',
  '  outline: 2px solid hsl(210 80% 40%); outline-offset: 2px;',
  '}',
].join('\n');

/**
 * Build the HTML document loaded into the iframe of a preview that uses custom preview styles or a
 * custom preview template.
 * @param {object} args Arguments.
 * @param {string} [args.lang] Language of the document, if any.
 * @param {'ltr' | 'rtl' | 'auto'} [args.dir] Text direction of the document, if any.
 * @param {string[]} args.styleURLs Custom stylesheet URLs to apply.
 * @param {string} args.origin Origin of the CMS, used as the base URL of the document.
 * @returns {string} HTML string.
 */
export const buildPreviewFrameHTML = ({ lang, dir, styleURLs, origin }) => `
    <!DOCTYPE html>
    <html${lang ? ` lang="${escapeAttr(lang)}"` : ''}${dir ? ` dir="${dir}"` : ''}>
    <head>
      <meta charset="UTF-8">
      <base href="${escapeAttr(origin)}" target="_blank">
      <style>${PREVIEW_FRAME_HINT_STYLES}</style>
      ${styleURLs.map((url) => `<link rel="stylesheet" href="${escapeAttr(url)}">`).join('\n')}
    </head>
    <body></body>
    </html>
  `;
