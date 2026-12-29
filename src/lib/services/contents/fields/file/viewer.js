import { isURL } from '@sveltia/utils/string';

import { fetchExternalAssetBlob } from '$lib/services/assets/external/data';
import { getAssetBlob, getAssetBlobURL } from '$lib/services/assets/info';
import { canPreviewFile, getAssetKind, getMediaKindFromPath } from '$lib/services/assets/kinds';
import mime from '$lib/services/utils/mime';
import { getURLFileName } from '$lib/services/utils/url';

/**
 * @import {
 * Asset,
 * AssetKind,
 * ExternalAsset,
 * } from '$lib/types/private';
 * @import { FileSource } from '$lib/services/contents/fields/file/source';
 */

/**
 * A file a File/Image field value refers to, which can be shown in the file viewer.
 * @typedef {object} ViewableFile
 * @property {string} name File name. Empty for a data URL.
 * @property {AssetKind} kind Asset kind.
 * @property {string | null | undefined} type MIME type, if known.
 * @property {Asset} [asset] Repository asset.
 * @property {() => Promise<string | undefined>} getURL Function to get the URL of the file.
 * @property {() => Promise<string>} getText Function to get the content of a text file.
 */

/**
 * Get the name of the file a field value links to.
 * @param {string} url URL.
 * @returns {string} Decoded file name, or an empty string for a URL that doesn’t have one, like a
 * data URL.
 */
const getLinkedFileName = (url) => {
  if (!isURL(url) || url.startsWith('data:')) {
    return '';
  }

  return getURLFileName(url, { ignoreTrailingSlashes: true });
};

/**
 * Describe a file that hasn’t been saved yet.
 * @param {File} file File held in the draft.
 * @param {string} blobURL Blob URL of the file, which is the field value. It displays the file
 * without running any script in it, see `getDisplayBlob()`.
 * @returns {ViewableFile} File.
 */
const describeUnsavedFile = (file, blobURL) => {
  const { name, type } = file;
  const nameType = mime.getType(name);

  return {
    name,
    kind: getAssetKind(name),
    // A file can be renamed, but the blob URL keeps the type it was made with, and a PDF is framed
    // without a sandbox, so only the file’s own type can tell that it’s one
    type: nameType === 'application/pdf' ? type : (nameType ?? type),
    // eslint-disable-next-line jsdoc/require-jsdoc
    getURL: async () => blobURL,
    // eslint-disable-next-line jsdoc/require-jsdoc
    getText: () => file.text(),
  };
};

/**
 * Describe a file in the repository.
 * @param {Asset} asset Asset.
 * @returns {ViewableFile} File.
 */
const describeAsset = (asset) => ({
  name: asset.name,
  kind: asset.kind,
  type: mime.getType(asset.name),
  asset,
  // eslint-disable-next-line jsdoc/require-jsdoc
  getURL: () => getAssetBlobURL(asset),
  // eslint-disable-next-line jsdoc/require-jsdoc
  getText: async () => asset.text ?? (await getAssetBlob(asset)).text(),
});

/**
 * Describe a file on an external location.
 * @param {string} url URL.
 * @param {AssetKind} [fieldKind] Kind of media the field takes, if limited to one.
 * @returns {ViewableFile} File.
 */
const describeURL = (url, fieldKind) => {
  const name = getLinkedFileName(url);
  const type = mime.getType(name);

  // The extension tells the kind, but an image or video URL doesn’t necessarily have one. It comes
  // first, as any URL on a host like `images.example.com` is otherwise taken as an image
  const kind = type
    ? getAssetKind(name)
    : (getMediaKindFromPath(url) ?? fieldKind ?? getAssetKind(name));

  return {
    name,
    kind,
    type,
    // eslint-disable-next-line jsdoc/require-jsdoc
    getURL: async () => url,
    // eslint-disable-next-line jsdoc/require-jsdoc
    getText: async () =>
      (await fetchExternalAssetBlob(/** @type {ExternalAsset} */ ({ downloadURL: url }))).text(),
  };
};

/**
 * Get the file to be shown in the file viewer, if it can be previewed: a media file, a PDF document
 * or a plaintext file.
 * @param {FileSource | undefined} source Source of the file.
 * @param {AssetKind} [fieldKind] Kind of media the field takes, if limited to one.
 * @returns {ViewableFile | undefined} File, or `undefined` if there is no file or it can’t be
 * previewed.
 */
export const getViewableFile = (source, fieldKind = undefined) => {
  const { file, asset, url, youtube } = source ?? {};

  // A YouTube video has a player of its own in the preview, and isn’t a file to view
  if (youtube) {
    return undefined;
  }

  /** @type {ViewableFile | undefined} */
  let viewableFile;

  if (file) {
    viewableFile = describeUnsavedFile(file, /** @type {string} */ (url));
  } else if (asset) {
    viewableFile = describeAsset(asset);
  } else if (url) {
    viewableFile = describeURL(url, fieldKind);
  }

  return viewableFile && canPreviewFile(viewableFile.kind, viewableFile.name)
    ? viewableFile
    : undefined;
};
