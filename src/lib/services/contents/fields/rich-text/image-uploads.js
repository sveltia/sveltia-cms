import { getAltTextForLocale } from '$lib/services/contents/fields/file/alt';
import { processResource } from '$lib/services/contents/fields/file/process';
import {
  getCredits,
  getDroppedFileDestination,
  getRejectedFileNames,
  processResources,
  toFieldValue,
} from '$lib/services/contents/fields/file/resources';
import { getPreferredLibraryNames } from '$lib/services/integrations/media-libraries/options';
import { startUniqueFileTasks } from '$lib/services/utils/file';
import { awaitLater, createConcurrencyLimiter } from '$lib/services/utils/scheduling';

/**
 * @import {
 * AssetFolderInfo,
 * EntryDraft,
 * InternalLocaleCode,
 * SelectedResource,
 * } from '$lib/types/private';
 * @import {
 * DefaultMediaLibraryConfig,
 * EditorComponentDefinition,
 * ImageField,
 * } from '$lib/types/public';
 * @import {
 * MediaFieldAssetOptions,
 * RejectedFileNames,
 * } from '$lib/services/contents/fields/file/resources';
 * @import { ProcessResourceResult } from '$lib/services/contents/fields/file/process';
 * @import { ImageEntry } from '$lib/services/contents/fields/rich-text/images';
 */

/**
 * @typedef {object} SortedImages
 * @property {ImageEntry[]} inlineImages Images inserted right away: remote images linked by their
 * URL, and files saved to the repository along with the entry.
 * @property {File[]} uploadFiles Files to be uploaded to a cloud storage service in the Select
 * Assets dialog, which asks for the credentials if needed.
 * @property {boolean} rejected Whether some files have been left out, as no location can take them.
 */

/**
 * @typedef {object} ImageProcessingArgs
 * @property {EntryDraft} draft Entry draft the images are inserted into.
 * @property {AssetFolderInfo | undefined} folder Folder to save a file to.
 * @property {DefaultMediaLibraryConfig} libraryConfig Default media library configuration.
 * @property {InternalLocaleCode} locale Locale the images are inserted for.
 * @property {() => boolean} isCurrent Function to check whether the editor still shows the content
 * the images are inserted into. The editor is reused when the pane switches to another locale or
 * another entry is opened, so an image would otherwise be inserted into the content it shows then,
 * with a path resolved for the one it was meant for.
 */

/**
 * @typedef {object} ImageInsertionCallback
 * @property {(src: string, alt: string) => void | Promise<void>} insertImage Function to insert an
 * image into the editor. The next image is only inserted once it’s done.
 */

/**
 * @typedef {ImageProcessingArgs & ImageInsertionCallback} ImageInsertionArgs
 */

/**
 * @typedef {object} ImageProps
 * @property {string} src Image URL.
 * @property {string} alt Alternative text.
 * @property {string} [credit] Credit of a stock photo, in HTML.
 */

/**
 * Get the `src` field of the image component, which holds the media library options that apply to
 * images dropped or pasted into the rich text editor.
 * @param {EditorComponentDefinition | undefined} component Image component.
 * @returns {ImageField | undefined} Field configuration.
 */
export const getImageSrcFieldConfig = (component) =>
  /** @type {ImageField | undefined} */ (component?.fields?.find(({ name }) => name === 'src'));

/**
 * Sort the images dropped or pasted into the rich text editor by how they’re inserted. A file goes
 * to the location marked with the `default` option, so it’s not saved to the repository when it
 * should go to a cloud storage service, or when the repository is disabled.
 * @param {object} args Arguments.
 * @param {ImageEntry[]} args.images Images.
 * @param {ImageField | undefined} args.srcFieldConfig Configuration of the image component’s `src`
 * field.
 * @param {MediaFieldAssetOptions} args.assetOptions Asset options for the field.
 * @returns {SortedImages} Sorted images.
 * @see https://github.com/sveltia/sveltia-cms/issues/1172
 */
export const sortDroppedImages = ({ images, srcFieldConfig, assetOptions }) => {
  const { enabled, folder, cloudServiceEntries } = assetOptions;

  const { destination } = getDroppedFileDestination({
    repositoryAvailable: enabled && !!folder,
    cloudServiceEntries,
    preferredLibraryNames: getPreferredLibraryNames(srcFieldConfig),
  });

  if (destination === 'repository') {
    return { inlineImages: images, uploadFiles: [], rejected: false };
  }

  const files = images.flatMap(({ file }) => file ?? []);

  return {
    inlineImages: images.filter(({ file }) => !file),
    uploadFiles: destination ? files : [],
    rejected: !destination && !!files.length,
  };
};

/**
 * Maximum number of dropped or pasted files processed at the same time. Processing can decode and
 * encode an image, which is heavy on memory, so only a few run at once.
 */
const MAX_CONCURRENT_FILES = 4;
/**
 * Get the source of an image component for a processed file, as the image field of the component
 * stores it, with any space encoded, so the Markdown image is still valid.
 * @param {string | undefined} value Value of the processed file, e.g. an asset path.
 * @returns {string | undefined} Image source.
 */
const toImageSrc = (value) => (value ? toFieldValue(value, true) : value);

/**
 * Insert the images dropped or pasted into the rich text editor that go in right away, in order. A
 * file is saved to the repository along with the entry first, and a remote image is linked by its
 * URL. The files are processed a few at a time, while the images are inserted in their original
 * order. Nothing more is processed or inserted once the editor shows other content.
 * @param {ImageInsertionArgs & { images: ImageEntry[] }} args Arguments.
 * @returns {Promise<{ done: boolean } & Omit<SelectedImageResult, 'images'>>} Whether every image
 * has been handled, `false` if the editor has moved on to other content in the meantime, along with
 * the credits of the files that are existing assets, and the names of the files that couldn’t be
 * used, like an oversized one, both empty unless every image has been handled.
 */
export const insertInlineImages = async ({
  draft,
  images,
  folder,
  libraryConfig,
  locale,
  isCurrent,
  insertImage,
}) => {
  const limit = createConcurrencyLimiter(MAX_CONCURRENT_FILES);
  const files = images.flatMap(({ file }) => file ?? []);

  // Identical files dropped together share one result. A file isn’t processed once the editor shows
  // other content, so it’s not cached for a draft that isn’t shown any more
  const fileResults = await startUniqueFileTasks(files, (file) =>
    limit(async () =>
      isCurrent()
        ? processResource({ draft, resource: { file, folder }, libraryConfig, locale })
        : undefined,
    ),
  );

  const values = images.map(({ file, src }) =>
    file
      ? fileResults[files.indexOf(file)].then((result) => toImageSrc(result?.value))
      : Promise.resolve(src),
  );

  // The results are awaited in order below, so a failure after an earlier one isn’t reported as
  // an unhandled rejection
  values.forEach(awaitLater);

  // eslint-disable-next-line no-restricted-syntax
  for (const [index, { file, alt = '' }] of images.entries()) {
    // eslint-disable-next-line no-await-in-loop
    const src = await values[index];

    if (file && !isCurrent()) {
      return { done: false, credit: '', rejected: getRejectedFileNames([]) };
    }

    if (src) {
      // eslint-disable-next-line no-await-in-loop
      await insertImage(src, alt);
    }
  }

  // Every file has been processed by now. Identical files share a result, which counts once
  const results = /** @type {ProcessResourceResult[]} */ (
    (await Promise.all(new Set(fileResults))).filter(Boolean)
  );

  return { done: true, credit: getCredits(results), rejected: getRejectedFileNames(results) };
};

/**
 * @typedef {object} SelectedImageResult
 * @property {ImageProps[]} images Properties of the image components to insert, in the order the
 * images were selected. An existing asset comes with the alternative text its metadata has for the
 * locale.
 * @property {string} credit Credits of the stock photos among the images, in HTML, one per line,
 * to show to the user. Empty if there is none.
 * @property {RejectedFileNames} rejected Names of the files that couldn’t be used, like an
 * oversized one, to report to the user.
 */

/**
 * Process the images selected in the Select Assets dialog, which uploads the files to a cloud
 * storage service or saves them to the repository along with the entry, and get the properties of
 * the image components to insert, like the Image field does. Nothing is returned if the editor
 * shows other content once they’re processed.
 * @param {ImageProcessingArgs & { resources: SelectedResource[], accept?: string }} args
 * Arguments. `accept` is the file types a file to be uploaded is checked against once processed.
 * @returns {Promise<SelectedImageResult>} Result.
 */
export const processSelectedImages = async ({
  draft,
  resources,
  folder,
  libraryConfig,
  accept,
  locale,
  isCurrent,
}) => {
  const results = await processResources({
    draft,
    resources,
    folder,
    libraryConfig,
    accept,
    locale,
  });

  if (!isCurrent()) {
    return { images: [], credit: '', rejected: getRejectedFileNames([]) };
  }

  return {
    images: results.flatMap(({ value, alt, credit }) =>
      value
        ? [
            {
              src: /** @type {string} */ (toImageSrc(value)),
              alt: getAltTextForLocale(alt, locale) ?? '',
              ...(credit ? { credit } : {}),
            },
          ]
        : [],
    ),
    credit: getCredits(results),
    rejected: getRejectedFileNames(results),
  };
};
