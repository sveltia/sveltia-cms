import { getAssetKey } from '$lib/services/assets';
import { getRelativePath } from '$lib/services/assets/subfolders';
import { getDirName } from '$lib/services/utils/file';
import { formatYouTubeVideo, parseYouTubeVideo } from '$lib/services/utils/media/video/youtube';

/**
 * @import {
 * Asset,
 * SelectedResource,
 * } from '$lib/types/private';
 * @import { YouTubeOutputFormat } from '$lib/types/public';
 */

/**
 * Get the subfolder an unsaved asset is going to be saved to, which its provisional path holds.
 * @param {Asset} asset Unsaved asset.
 * @param {string | undefined} targetFolderPath Path of the target folder.
 * @returns {string} Subfolder path relative to the target folder. Empty for the folder root.
 */
export const getUnsavedAssetSubfolderPath = ({ path }, targetFolderPath) =>
  targetFolderPath !== undefined ? getDirName(getRelativePath(path, targetFolderPath)) : '';

/**
 * Get the selection once an unsaved image has been edited: the edited image takes the place of the
 * original, or is added to the selection if the original wasn’t selected.
 * @param {object} args Arguments.
 * @param {SelectedResource[]} args.resources Currently selected resources.
 * @param {Asset} args.asset Asset that has been edited.
 * @param {Asset} args.editedAsset Asset for the edited image.
 * @param {boolean} [args.multiple] Whether multiple resources can be selected.
 * @returns {SelectedResource[]} New selection.
 */
export const getSelectionWithEditedAsset = ({
  resources,
  asset,
  editedAsset,
  multiple = false,
}) => {
  const key = getAssetKey(asset);
  const index = resources.findIndex((r) => !!r.asset && getAssetKey(r.asset) === key);
  const resource = { asset: editedAsset, replace: !!editedAsset.replace };

  if (index !== -1) {
    return resources.with(index, resource);
  }

  return multiple ? [...resources, resource] : [resource];
};

/**
 * Get the resources to hand over to the field once the Insert button is clicked. An unsaved asset
 * becomes the file to be saved, along with its target folder and subfolder.
 * @param {object} args Arguments.
 * @param {SelectedResource[]} args.resources Selected resources.
 * @param {string | undefined} args.targetFolderPath Path of the target folder.
 * @param {YouTubeOutputFormat} [args.youtubeFormat] Format to convert a YouTube link or embed code
 * to, for a Video field with YouTube enabled. A URL is inserted as is without it.
 * @returns {SelectedResource[]} Resources.
 */
export const getInsertedResources = ({ resources, targetFolderPath, youtubeFormat }) =>
  resources.map((resource) => {
    const { asset, replace, url } = resource;
    const youtube = youtubeFormat && url && !asset ? parseYouTubeVideo(url) : undefined;

    if (youtube) {
      return { url: formatYouTubeVideo(youtube, youtubeFormat) };
    }

    if (!asset?.unsaved) {
      return $state.snapshot(resource);
    }

    // The `File` is taken as is: `$state.snapshot()` would clone it with `structuredClone()`, and
    // the copy would then have to be read and hashed all over again
    return {
      file: asset.file,
      folder: $state.snapshot(asset.folder),
      subfolderPath: getUnsavedAssetSubfolderPath(asset, targetFolderPath),
      // A resource selected by hand doesn’t say, but the asset knows if it replaces a file
      replace: replace ?? asset.replace,
      ...(asset.unsavedMetadata ? { metadata: $state.snapshot(asset.unsavedMetadata) } : {}),
    };
  });

/**
 * Get the selection with a newly selected resource. A single selection is replaced as a whole: the
 * list box only deselects the options it shows, so an earlier pick hidden by a search or left in
 * another folder would otherwise stay selected.
 * @param {object} args Arguments.
 * @param {SelectedResource[]} args.resources Currently selected resources.
 * @param {SelectedResource} args.resource Newly selected resource.
 * @param {(resource: SelectedResource) => boolean} args.isSame Function telling whether a selected
 * resource is the same as the new one, so that it is not listed twice.
 * @param {boolean} [args.multiple] Whether multiple resources can be selected.
 * @returns {SelectedResource[]} New selection.
 */
export const getSelectionWithResource = ({ resources, resource, isSame, multiple = false }) =>
  multiple ? [...resources.filter((r) => !isSame(r)), resource] : [resource];

/**
 * Get the resources selected on a location the user has just switched to. The URL entered under
 * Enter URL is kept while another location is browsed, so it’s selected again on coming back, while
 * the selection made on any other location starts afresh.
 * @param {object} args Arguments.
 * @param {string} args.libraryName Name of the location switched to.
 * @param {string} args.enteredURL URL entered under Enter URL, if any.
 * @returns {SelectedResource[]} Resources.
 */
export const getLocationResources = ({ libraryName, enteredURL }) => {
  const url = libraryName === 'enter-url' ? enteredURL.trim() : '';

  return url ? [{ url }] : [];
};
