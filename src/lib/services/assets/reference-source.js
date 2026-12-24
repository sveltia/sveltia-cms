import { getMediaFieldSource, getRichTextMediaSource } from '$lib/services/assets/media-field';
import { getTypedKeyPath } from '$lib/services/contents/entry/fields';
import { MEDIA_FIELD_TYPES } from '$lib/services/contents/fields';
import { getEditorComponentNames } from '$lib/services/contents/fields/rich-text/options';

/**
 * @import {
 * Entry,
 * FlattenedEntryContent,
 * InternalLocaleCode,
 * MediaFieldSource,
 * } from '$lib/types/private';
 * @import {
 * Field,
 * FieldKeyPath,
 * MarkdownField,
 * MediaField,
 * RichTextField,
 * } from '$lib/types/public';
 */

/**
 * Create a function resolving a media field value, or a media URL found in a Markdown or RichText
 * field value, to the file it points to, the way the editor does to display it, without loading
 * the file. A relative path is resolved against the field’s own `media_folder`, if any, and the
 * media URL in a body against those of the editor components the field can contain, too.
 * @param {object} args Arguments.
 * @param {Entry} [args.entry] Entry holding the field. Omitted for an entry without a file.
 * @param {string} args.collectionName Collection name.
 * @param {string} [args.fileName] Collection file name.
 * @param {InternalLocaleCode} [args.locale] Locale the value is found in, which an entry-relative
 * path is relative to.
 * @param {FieldKeyPath} args.keyPath Key path of the value.
 * @param {FlattenedEntryContent} args.valueMap Content holding the value, which tells the variable
 * types along the key path.
 * @param {boolean} [args.isIndexFile] Whether the entry is the collection’s special index file.
 * @param {Field} args.fieldConfig Field config.
 * @returns {(src: string) => MediaFieldSource | undefined} Function resolving a field value or a
 * media URL in it.
 */
export const createMediaSourceResolver = ({
  entry,
  collectionName,
  fileName,
  locale,
  keyPath,
  valueMap,
  isIndexFile,
  fieldConfig,
}) => {
  /** @type {string | undefined} */
  let typedKeyPath;

  return (src) => {
    // Worked out on the first lookup only, as most values don’t need resolving
    typedKeyPath ??= getTypedKeyPath({ collectionName, fileName, keyPath, valueMap, isIndexFile });

    const args = { entry, collectionName, fileName, typedKeyPath, locale, value: src };
    const { widget: fieldType = 'string' } = fieldConfig;

    if (MEDIA_FIELD_TYPES.includes(fieldType)) {
      return getMediaFieldSource({ ...args, fieldConfig: /** @type {MediaField} */ (fieldConfig) });
    }

    return getRichTextMediaSource({
      ...args,
      componentNames: getEditorComponentNames(
        /** @type {MarkdownField | RichTextField} */ (fieldConfig),
      ),
    });
  };
};
