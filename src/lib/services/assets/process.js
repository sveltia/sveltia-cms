import { formatFileName } from '$lib/services/assets/file-name';
import { hasCachedThumbnail } from '$lib/services/assets/info';
import { createAssetNameTemplate, fillAssetNameTemplate } from '$lib/services/assets/name';
import { uploadingAssets } from '$lib/services/assets/state';
import {
  canConvertHEIC,
  getDefaultMediaLibraryOptions,
  getReplacementTransformations,
  transformFile,
} from '$lib/services/integrations/media-libraries/default';
import { getGitHash } from '$lib/services/utils/file';
import { setSourceFile } from '$lib/services/utils/media/image/source-file';
import { isValidImage } from '$lib/services/utils/media/image/validate';
import { createConcurrencyLimiter } from '$lib/services/utils/scheduling';
import { createRawState, createRootEffect } from '$lib/services/utils/state.svelte';

/**
 * @import { ImageEdit } from '$lib/services/assets/image-editor/geometry';
 * @import { AssetNameContext } from '$lib/services/assets/name';
 * @import { ProcessedAssets } from '$lib/types/private';
 * @import { SharedMediaLibraryOptions } from '$lib/types/public';
 */

/**
 * @typedef {object} ProcessFileResult
 * @property {File} file Processed file.
 * @property {File | undefined} originalFile Pre-transformation file if a transformation was
 * applied.
 * @property {boolean} oversized Whether the file exceeds the maximum allowed size.
 * @property {boolean} invalid Whether the file is corrupt or mislabeled and therefore cannot be
 * uploaded.
 * @property {ImageEdit} [edit] What a transformation has done to an image, if it’s been cropped or
 * padded.
 */

/**
 * Limit the files being processed at the same time, across every caller: the Asset Library, a file
 * field and a cloud storage upload. The decoding itself is limited by `limitImageDecoding()` in
 * `media/image/decode.js`, along with the thumbnails being generated, but a batch also reads and
 * hashes each file, and holding the files that haven’t started yet here lets the Asset Library drop
 * them when the selection changes.
 */
const limitFileProcessing = createConcurrencyLimiter(4);

/**
 * Check whether a thumbnail has been generated for the given file, which proves it can be decoded,
 * e.g. because the file was shown in the asset selection dialog. Decoding a large photo again takes
 * a good fraction of a second, for every file in a batch.
 * @param {File} file File.
 * @returns {Promise<boolean>} Whether a thumbnail exists.
 */
const hasThumbnail = async (file) => {
  try {
    return await hasCachedThumbnail(await getGitHash(file));
  } catch {
    // The file couldn’t be read or the cache couldn’t be queried; either way decoding the file
    // gives the answer, and a file that can’t be read is reported as invalid rather than failing
    // the whole batch
    return false;
  }
};

/**
 * Process a file right away, as {@link processFile} does once there is room for it. Only for a
 * caller that already holds a {@link limitFileProcessing} slot.
 * @type {typeof processFile}
 */
const processFileNow = async (
  file,
  {
    slugify_filename: slugifyFilename = false,
    transformations,
    max_file_size: maxFileSize = Infinity,
  } = {},
  { nameTemplate, nameContext } = {},
) => {
  // Check the original file object, whose hash is likely memoized already; a renamed copy would
  // have to be read again to be hashed
  const usable = await isValidImage(file, {
    convertHEIC: canConvertHEIC(transformations),
    wasDecoded: hasThumbnail,
  });

  if (nameTemplate || slugifyFilename) {
    const { name, type, lastModified } = file;

    let newName = nameTemplate
      ? fillAssetNameTemplate({
          nameTemplate: createAssetNameTemplate(nameTemplate),
          originalName: name,
          ...nameContext,
        })
      : name;

    newName = formatFileName(newName, { slugificationEnabled: slugifyFilename });

    file = new File([file], newName, { type, lastModified });
  }

  if (!usable) {
    return { file, originalFile: undefined, oversized: false, invalid: true };
  }

  const preTransformFile = file;
  /** @type {ImageEdit | undefined} */
  let edit;

  if (transformations) {
    try {
      file = await transformFile(file, transformations, (_edit) => {
        edit = _edit;
      });
    } catch {
      // A HEIC image that can’t be decoded; it can’t be uploaded as is, as nothing could display it
      return { file, originalFile: undefined, oversized: false, invalid: true };
    }
  }

  // A converted image has no Exif data
  setSourceFile(file, preTransformFile);

  return {
    file,
    originalFile: file !== preTransformFile ? preTransformFile : undefined,
    oversized: file.size > maxFileSize,
    invalid: false,
    ...(edit ? { edit } : {}),
  };
};

/**
 * Process a file by applying renaming, slugification, transformation, and validation, once there
 * is room for it among the files being processed.
 * @param {File} file File to process.
 * @param {SharedMediaLibraryOptions} [options] Processing options.
 * @param {object} [extraOptions] Extra options.
 * @param {string} [extraOptions.nameTemplate] The `filename_template` media library option to
 * rename the file with right away. A file added to an entry is named when the entry is saved
 * instead, as the template can refer to the entry content.
 * @param {AssetNameContext} [extraOptions.nameContext] Entry values to fill the template with, for
 * a file that goes to a cloud storage service from an entry: unlike a file saved with the entry,
 * it’s uploaded, and has to be named, right away.
 * @returns {Promise<ProcessFileResult>} Result of processing the file. An invalid file is returned
 * as is, because there’s nothing to transform and it won’t be uploaded anyway.
 */
export const processFile = (file, options, extraOptions) =>
  limitFileProcessing(() => processFileNow(file, options, extraOptions));

/**
 * Sort processed files by whether they can be uploaded. A file that is both invalid and oversized
 * is reported as invalid only, as its size doesn’t matter once it can’t be uploaded anyway.
 * @param {ProcessFileResult[]} results Results of {@link processFile}.
 * @returns {{ validFiles: File[], oversizedFiles: File[], invalidFiles: File[] }} Processed files,
 * grouped.
 */
export const partitionProcessedFiles = (results) => ({
  validFiles: results
    .filter(({ oversized, invalid }) => !oversized && !invalid)
    .map(({ file }) => file),
  oversizedFiles: results
    .filter(({ oversized, invalid }) => oversized && !invalid)
    .map(({ file }) => file),
  invalidFiles: results.filter(({ invalid }) => invalid).map(({ file }) => file),
});

/**
 * Get the initial state of {@link processedAssets}, before any file is processed.
 * @returns {ProcessedAssets} State.
 */
const getInitialProcessedAssets = () => ({
  processing: false,
  validFiles: [],
  oversizedFiles: [],
  invalidFiles: [],
  transformedFileMap: new WeakMap(),
});

/**
 * Assets currently being processed. Updated whenever {@link uploadingAssets} changes.
 * @type {{ current: ProcessedAssets }}
 */
export const processedAssets = createRawState(getInitialProcessedAssets());

createRootEffect(() => {
  // Set when a newer selection supersedes this run. Processing a file is asynchronous and can take
  // a while — transcoding a large image, for one — so a run that started earlier may well settle
  // after a later one has, and it must not overwrite the newer results with its own stale ones.
  let superseded = false;
  const { files: originalFiles, originalAssets } = uploadingAssets.current;
  const { config } = getDefaultMediaLibraryOptions();

  processedAssets.current = getInitialProcessedAssets();

  (async () => {
    if (originalFiles.length && config.transformations) {
      processedAssets.current = { ...getInitialProcessedAssets(), processing: true };
    }

    // A file replacing an existing asset takes over its name, so it’s not renamed
    const nameTemplate = originalAssets?.length ? undefined : config.filename_template;

    /**
     * Get the processing options for a file. An image replacing an existing asset is kept in, or
     * converted to, the format of that asset.
     * @param {number} index File index.
     * @returns {SharedMediaLibraryOptions} Options.
     */
    const getOptions = (index) => {
      const originalAsset = originalAssets?.[index];

      return originalAsset
        ? {
            ...config,
            transformations: getReplacementTransformations(
              config.transformations,
              originalAsset.name,
            ),
          }
        : config;
    };

    // A file still waiting for its turn when a newer selection comes in is skipped, so it doesn’t
    // hold up the files of that selection
    const results = await Promise.all(
      originalFiles.map((file, index) =>
        limitFileProcessing(async () =>
          superseded ? undefined : processFileNow(file, getOptions(index), { nameTemplate }),
        ),
      ),
    );

    if (superseded) {
      return;
    }

    const processedResults = /** @type {ProcessFileResult[]} */ (results);

    processedAssets.current = {
      processing: false,
      ...partitionProcessedFiles(processedResults),
      transformedFileMap: new WeakMap(
        processedResults
          .filter(({ originalFile }) => originalFile !== undefined)
          .map(({ file, originalFile }) => [file, /** @type {File} */ (originalFile)]),
      ),
    };
  })();

  // Called before the next run starts
  return () => {
    superseded = true;
  };
});
