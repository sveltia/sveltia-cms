import { getAssetByPath } from '$lib/services/assets';
import { isPDF } from '$lib/services/assets/kinds';
import { getMediaFieldSource } from '$lib/services/assets/media-field';
import { getMediaFieldKind } from '$lib/services/contents/fields';
import { getMediaFieldPreview } from '$lib/services/contents/fields/file/preview';
import { convertFileItemToAsset } from '$lib/services/contents/fields/file/process';
import { getSourceThumbnailURL } from '$lib/services/utils/media/video/youtube';
import { hasHttpScheme } from '$lib/services/utils/url';

/**
 * @import {
 * Asset,
 * AssetKind,
 * Entry,
 * EntryDraft,
 * InternalLocaleCode,
 * TypedFieldKeyPath,
 * } from '$lib/types/private';
 * @import { MediaField } from '$lib/types/public';
 */

/**
 * Where the file a File/Image field value refers to is.
 * @typedef {object} FileSource
 * @property {File} [file] File held in the draft, which hasn’t been saved yet.
 * @property {Asset} [asset] Repository asset.
 * @property {string} [url] URL of a file on an external location, or the blob URL of the file in
 * the draft.
 * @property {import('$lib/services/utils/media/video/youtube').YouTubeVideo} [youtube] YouTube
 * video of a Video field.
 */

/**
 * What the thumbnail of a File/Image field value is drawn from: an asset, or the kind and URL of a
 * media file. All are `undefined` if there is no thumbnail.
 * @typedef {object} ThumbnailSource
 * @property {Asset} [asset] Asset.
 * @property {AssetKind} [kind] Media kind.
 * @property {string} [src] Source URL.
 */

/**
 * Check if the value is a URL an Image or Video field shows as is, even if it’s the public URL of
 * an asset.
 * @param {string} value Field value.
 * @param {MediaField} [fieldConfig] Field configuration.
 * @returns {boolean} Result.
 */
const isMediaURL = (value, fieldConfig) =>
  !!getMediaFieldKind(fieldConfig?.widget) && hasHttpScheme(value);

/**
 * Get the file a File/Image field value refers to: the one held in the draft if it hasn’t been
 * saved yet, a repository asset, or a URL.
 * @param {object} args Arguments.
 * @param {string} args.value Field value. It can be an absolute path, entry-relative path, blob URL
 * or a complete/external URL.
 * @param {EntryDraft | null | undefined} args.draft Entry draft, which holds unsaved files.
 * @param {Entry} [args.entry] Associated entry. Can be `undefined` when editing a new draft.
 * @param {string} args.collectionName Collection name.
 * @param {string} [args.fileName] Collection file name. File/singleton collection only.
 * @param {string} [args.componentName] Custom editor component name for a field-level asset folder.
 * @param {MediaField} [args.fieldConfig] Field configuration.
 * @param {TypedFieldKeyPath} [args.typedKeyPath] Field key path for field-level media folders.
 * @param {InternalLocaleCode} [args.locale] Locale the value is referenced in, which an
 * entry-relative path is relative to. Default: the default locale.
 * @returns {FileSource | undefined} Source, or `undefined` if the value is empty or the file is not
 * found.
 */
export const getFileSource = ({ draft, ...urlArgs }) => {
  const { value, fieldConfig } = urlArgs;

  // A value read from a file may be a number or another non-string value
  if (!value || typeof value !== 'string') {
    return undefined;
  }

  if (value.startsWith('blob:')) {
    const file = draft?.files[value]?.file;

    return file ? { file, url: value } : undefined;
  }

  // An asset takes precedence over the URL a Cloudinary file name is turned into
  const asset = isMediaURL(value, fieldConfig) ? undefined : getAssetByPath(urlArgs);

  return asset ? { asset } : getMediaFieldSource(urlArgs);
};

/**
 * Get what the thumbnail of a File/Image field value is drawn from.
 * @param {object} args Arguments.
 * @param {FileSource | undefined} args.source File the value refers to.
 * @param {boolean} [args.isFolder] Whether the value is a folder path.
 * @param {Omit<Parameters<typeof getMediaFieldPreview>[0], 'thumbnail' | 'kind'>} args.urlArgs
 * Field value and what’s needed to locate the file it refers to.
 * @returns {Promise<ThumbnailSource>} Thumbnail source.
 */
export const getThumbnailSource = async ({ source, isFolder = false, urlArgs }) => {
  const { value, fieldConfig } = urlArgs;
  const { asset, file } = source ?? {};
  const youtubeThumbnailURL = getSourceThumbnailURL(source);

  // A folder has no thumbnail, nor has an empty value
  if (isFolder || !value) {
    return {};
  }

  if (asset) {
    return { asset };
  }

  if (youtubeThumbnailURL) {
    return { kind: 'image', src: youtubeThumbnailURL };
  }

  if (isMediaURL(value, fieldConfig)) {
    return { kind: getMediaFieldKind(fieldConfig?.widget), src: value };
  }

  // Only a media file can be previewed by its URL; a PDF thumbnail is made from an asset
  if (file && isPDF(file.name)) {
    return {
      asset: await convertFileItemToAsset({ file, blobURL: value, folder: undefined }),
    };
  }

  return getMediaFieldPreview({ ...urlArgs, thumbnail: true });
};
