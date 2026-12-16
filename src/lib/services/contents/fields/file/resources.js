import {
  getAssetLibraryFolderMap,
  getDefaultAssetFolder,
} from '$lib/services/contents/fields/file/helpers';
import { processResource } from '$lib/services/contents/fields/file/process';
import { allCloudStorageServices } from '$lib/services/integrations/media-libraries/cloud';
import { getDefaultMediaLibraryOptions } from '$lib/services/integrations/media-libraries/default';
import {
  findPreferredLibraryName,
  getUploadableServiceEntries,
} from '$lib/services/integrations/media-libraries/options';

/**
 * @import {
 * AssetFolderInfo,
 * AssetLibraryFolderMap,
 * EntryDraft,
 * InternalLocaleCode,
 * MediaFieldLocation,
 * MediaLibraryService,
 * SelectedResource,
 * } from '$lib/types/private';
 * @import { DefaultMediaLibraryConfig } from '$lib/types/public';
 * @import { ProcessResourceResult } from '$lib/services/contents/fields/file/process';
 */

/**
 * @typedef {object} MediaFieldAssetOptions
 * @property {AssetLibraryFolderMap} folderMap Asset library folders available to the field.
 * @property {AssetFolderInfo | undefined} folder Folder a file added by the field is uploaded to.
 * @property {boolean} enabled Whether the default (repository) media library is enabled.
 * @property {DefaultMediaLibraryConfig} libraryConfig Default media library configuration.
 * @property {[string, MediaLibraryService][]} cloudServiceEntries Cloud storage services enabled
 * for the field.
 */

/**
 * @typedef {object} RejectedFileNames
 * @property {string[]} oversizedFileNames Names of the files that exceed the size limit.
 * @property {string[]} invalidFileNames Names of the files that cannot be decoded.
 * @property {string[]} [mismatchedFileNames] Names of the files that are not one of the accepted
 * file types, even once transformed.
 */

/**
 * Get the asset folders and media library options that apply to a field handling files: a
 * File/Image field, or a custom field that adds or picks files. They come from the field’s own
 * `media_folder` and `media_library` options if any, otherwise the collection’s or the global ones.
 * @param {MediaFieldLocation} location Where the field is.
 * @returns {MediaFieldAssetOptions} Options.
 */
export const getMediaFieldAssetOptions = (location) => {
  const { fieldConfig } = location;
  const folderMap = getAssetLibraryFolderMap(location);

  const { enabled, config: libraryConfig } = getDefaultMediaLibraryOptions({
    fieldConfig: /** @type {any} */ (fieldConfig),
  });

  const cloudServiceEntries = Object.entries(allCloudStorageServices).filter(
    ([, { isEnabled }]) => isEnabled?.(/** @type {any} */ (fieldConfig)) ?? true,
  );

  return {
    folderMap,
    folder: getDefaultAssetFolder(folderMap),
    enabled,
    libraryConfig,
    cloudServiceEntries,
  };
};

/**
 * @typedef {object} DroppedFileDestination
 * @property {'repository' | 'cloud' | undefined} destination Where the files go: the first
 * location marked with the `default` option that can take them, or else the repository, or else a
 * cloud storage service that can upload them. `undefined` if no location can take the files.
 * @property {boolean} ambiguous Whether the files could go to more than one location and none is
 * marked with the `default` option, so the destination is only a fallback.
 */

/**
 * Decide where files dropped or pasted into a field go, rather than picked in the Select Assets
 * dialog. A cloud storage service without an upload function, like Cloudinary, can’t take them.
 * @param {object} args Arguments.
 * @param {boolean} args.repositoryAvailable Whether the default media library is enabled and has a
 * folder to upload the files to.
 * @param {[string, MediaLibraryService][]} args.cloudServiceEntries Cloud storage services enabled
 * for the field.
 * @param {string[]} [args.preferredLibraryNames] Names of the media libraries marked with the
 * `default` option, in order of precedence. `default` stands for the repository.
 * @returns {DroppedFileDestination} Destination.
 */
export const getDroppedFileDestination = ({
  repositoryAvailable,
  cloudServiceEntries,
  preferredLibraryNames = [],
}) => {
  const uploadableEntries = getUploadableServiceEntries(cloudServiceEntries);

  const preferredName = findPreferredLibraryName({
    preferredLibraryNames,
    repositoryAvailable,
    cloudServiceEntries: uploadableEntries,
  });

  if (preferredName) {
    return {
      destination: preferredName === 'default' ? 'repository' : 'cloud',
      ambiguous: false,
    };
  }

  if (repositoryAvailable) {
    return { destination: 'repository', ambiguous: uploadableEntries.length > 0 };
  }

  return uploadableEntries.length
    ? { destination: 'cloud', ambiguous: uploadableEntries.length > 1 }
    : { destination: undefined, ambiguous: false };
};

/**
 * Process the resources selected in the Select Assets dialog, or dropped or pasted into a field.
 * A file to be uploaded that doesn’t come with a folder of its own, including a stock photo that
 * isn’t hotlinked, goes to the given folder, whose public path also applies to an existing asset
 * stored there.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {SelectedResource[]} args.resources Resources. A missing `folder` is filled in.
 * @param {AssetFolderInfo | undefined} args.folder Field’s folder.
 * @param {DefaultMediaLibraryConfig} args.libraryConfig Default media library configuration.
 * @param {string} [args.accept] File types a file to be uploaded is checked against once processed.
 * @param {InternalLocaleCode} [args.locale] Locale the resources are selected for.
 * @returns {Promise<ProcessResourceResult[]>} Results, in the same order as the resources.
 */
export const processResources = ({ draft, resources, folder, libraryConfig, accept, locale }) =>
  Promise.all(
    resources.map((resource) => {
      if (resource.file && !resource.folder) {
        resource.folder = folder;
      }

      return processResource({ draft, resource, folder, libraryConfig, accept, locale });
    }),
  );

/**
 * Collect the credits of the stock photos among the resources that can be used, so they can be
 * shown to the user. A photo that couldn’t be used needs no credit.
 * @param {ProcessResourceResult[]} results Results of {@link processResources}.
 * @returns {string} Photo credits in HTML, one per line. Empty if there is none.
 */
export const getCredits = (results) =>
  results.flatMap(({ value, credit }) => (value && credit) || []).join('\n');

/**
 * Collect the names of the files that couldn’t be used, so they can be reported to the user.
 * @param {ProcessResourceResult[]} results Results of {@link processResources}.
 * @returns {RejectedFileNames} File names.
 */
export const getRejectedFileNames = (results) => ({
  oversizedFileNames: results.flatMap(({ oversizedFileName }) => oversizedFileName ?? []),
  invalidFileNames: results.flatMap(({ invalidFileName }) => invalidFileName ?? []),
  mismatchedFileNames: results.flatMap(({ mismatchedFileName }) => mismatchedFileName ?? []),
});

/**
 * Get the value to store in a field for a processed resource. Spaces are encoded as `%20` in a
 * rich text editor component, because some Markdown parsers don’t support unencoded spaces in URLs.
 * @param {string} value Value, e.g. an asset path.
 * @param {boolean} inEditorComponent Whether the field is part of a rich text editor component.
 * @returns {string} Value to store.
 */
export const toFieldValue = (value, inEditorComponent) =>
  inEditorComponent ? value.replaceAll(' ', '%20') : value;

/**
 * Work out what a File/Image field takes from the resources the user has selected, once they have
 * been processed.
 * @param {object} args Arguments.
 * @param {ProcessResourceResult[]} args.resources Results of {@link processResources}.
 * @param {boolean} args.multiple Whether the field takes multiple files.
 * @param {string | string[] | undefined} args.previousValue Value of a single-file field before
 * the selection, which is restored if none of the resources can be used, so that a failed upload or
 * replacement doesn’t leave an empty or invalid reference behind. Without one, the field is left
 * empty.
 * @param {boolean} args.inEditorComponent Whether the field is part of a rich text editor
 * component.
 * @returns {{
 * values: string[],
 * value: string | string[] | undefined,
 * credit: string,
 * alt: Record<string, string> | undefined,
 * rejected: RejectedFileNames,
 * }} Values of the usable resources, to be added to a multiple-file field; value to be stored in a
 * single-file field, or `undefined` for a multiple-file field; photo credits, one per line; the
 * alternative text of the file stored in a single-file field, from the metadata of an existing
 * asset; and the names of the files that couldn’t be used.
 */
export const resolveSelectionResult = ({
  resources,
  multiple,
  previousValue,
  inEditorComponent,
}) => {
  const values = resources.flatMap(({ value }) => value ?? []);
  /** @type {string | string[] | undefined} */
  let value = undefined;

  if (!multiple) {
    // A single-value field takes the last file, like it would if they were picked in turn
    value = values.length
      ? toFieldValue(/** @type {string} */ (values.at(-1)), inEditorComponent)
      : (previousValue ?? '');
  }

  return {
    values,
    value,
    credit: getCredits(resources),
    alt: multiple ? undefined : resources.findLast(({ value: v }) => !!v)?.alt,
    rejected: getRejectedFileNames(resources),
  };
};
