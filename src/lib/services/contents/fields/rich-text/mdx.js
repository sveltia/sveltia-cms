import { cmsConfig } from '$lib/services/config';
import { getRootFieldName } from '$lib/services/contents/fields/rich-text/options';

/**
 * @import { EntryDraft, FileConfig, InternalCollection } from '$lib/types/private';
 * @import { FieldKeyPath, MarkdownField, RichTextField } from '$lib/types/public';
 */

/**
 * Check if the given field holds MDX. It does with the `mdx` format, or, unless another format is
 * specified, if it’s the body of an `.mdx` file. A field within a rich text editor component goes
 * by the field the component is in, as the component is part of its value.
 * @param {object} args Arguments.
 * @param {MarkdownField | RichTextField | undefined} args.fieldConfig Configuration of the field,
 * or of the field the component is in, if it can be found.
 * @param {FieldKeyPath} args.keyPath Key path of the field.
 * @param {EntryDraft | null | undefined} args.draft Entry draft the field is in, if any.
 * @returns {boolean} Result.
 */
export const isMdxField = ({ fieldConfig, keyPath, draft }) => {
  const format =
    fieldConfig?.widget === 'richtext'
      ? (fieldConfig.format ?? cmsConfig.current?.field_defaults?.richtext?.format)
      : undefined;

  if (format || !draft) {
    return format === 'mdx';
  }

  const { collection, collectionFile, isIndexFile } = draft;

  const file = /** @type {FileConfig | undefined} */ (
    collectionFile?._file ??
      /** @type {InternalCollection & { _file?: FileConfig }} */ (collection)._file
  );

  const { extension } = (isIndexFile && file?.indexFile) || file || {};

  return extension === 'mdx' && getRootFieldName(keyPath) === (file?.bodyField?.key ?? 'body');
};
