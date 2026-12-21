import { getStoredFocalPoint } from '$lib/services/assets/focal-point';
import { getAltTextForLocale } from '$lib/services/contents/fields/file/alt';
import { getFilePropertyValue, getImageInfo } from '$lib/services/contents/fields/image/info';
import { getImageProperty } from '$lib/services/contents/fields/image/properties';

/**
 * @import { EntryDraft, InternalLocaleCode } from '$lib/types/private';
 * @import { EditorComponentDefinition, ImageField } from '$lib/types/public';
 * @import { ImageProps } from '$lib/services/contents/fields/rich-text/image-uploads';
 */

/**
 * Get the values the built-in image component starts with for an image being inserted into the rich
 * text editor. With the `image_fields` option, the properties are filled in from the file and its
 * metadata, as when an image is selected for the field.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale the image is inserted for.
 * @param {Pick<EditorComponentDefinition, 'id' | 'fields'>} args.component Image component.
 * @param {ImageProps} args.image Source and alternative text of the image, and the credit of a
 * stock photo.
 * @returns {Promise<Record<string, any>>} Values.
 */
export const getInsertedImageProps = async ({
  draft,
  locale,
  component: { id: componentName, fields = [] },
  image: { credit, ...image },
}) => {
  const srcField = fields.find((field) => getImageProperty(field) === 'src');

  if (!srcField) {
    return image;
  }

  const info = await getImageInfo(
    {
      draft,
      locale,
      valueStoreKey: 'extraValues',
      // The component isn’t there yet, so it has no key path of its own
      keyPath: `:${srcField.name}`,
      componentName,
      fieldConfig: /** @type {ImageField} */ (srcField),
    },
    { value: image.src, credit },
  );

  const { metadata } = info;

  const values = fields.flatMap((field) => {
    const property = getImageProperty(field);

    const value =
      property === 'focus'
        ? getStoredFocalPoint(metadata?.focus)
        : property === 'description'
          ? getAltTextForLocale(metadata?.description, locale)
          : property === 'credit'
            ? metadata?.credit || info.credit
            : getFilePropertyValue(field, info, locale);

    // A coordinate can be zero
    return value || value === 0 ? [[field.name, value]] : [];
  });

  return { ...image, ...Object.fromEntries(values) };
};
