import { addMessage } from '$lib/services/config/parser/utils/validator';
import { isValidSize, MAX_SIZE, MIN_SIZE } from '$lib/services/contents/editor/preview-size';

/**
 * @import { ConfigParserCollectors, ConfigParserContext } from '$lib/types/private';
 * @import { EditorOptions } from '$lib/types/public';
 */

/**
 * Parse and validate the `editor` option, at whichever level it’s given. An invalid size only gets
 * a warning, as it’s simply left out of the size menu. The types are checked against the JSON
 * schema.
 * @param {object} args Arguments.
 * @param {EditorOptions} [args.editor] The `editor` option.
 * @param {ConfigParserContext} args.context Context.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
export const parseEditorOptions = ({ editor, context, collectors }) => {
  const sizes = editor?.preview_sizes;

  if (!Array.isArray(sizes)) {
    return;
  }

  sizes.forEach((size, index) => {
    if (!isValidSize(size)) {
      addMessage({
        type: 'warning',
        strKey: 'invalid_preview_size',
        values: {
          name: size?.label || `editor.preview_sizes[${index}]`,
          min: String(MIN_SIZE),
          max: String(MAX_SIZE),
        },
        context,
        collectors,
      });
    }
  });
};
