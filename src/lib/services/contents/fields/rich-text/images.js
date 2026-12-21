import { getTimestampFileName, matchFileExtensionToType } from '$lib/services/utils/file';
import {
  RASTER_IMAGE_EXTENSION_REGEX,
  SUPPORTED_IMAGE_TYPES,
  VECTOR_IMAGE_EXTENSION_REGEX,
} from '$lib/services/utils/media/image';
import { decodeURIComponentSafely } from '$lib/services/utils/url';

/**
 * An image to be inserted into the rich text editor.
 * @typedef {object} ImageEntry
 * @property {File} [file] Image file to be uploaded. `undefined` for a remote image that is linked
 * rather than downloaded.
 * @property {string} [src] Image URL. Used when there is no file to upload.
 * @property {string} [alt] Alternative text.
 */

/**
 * Regular expression matching a base64-encoded image data URL, capturing its MIME type.
 */
const DATA_URL_REGEX = /^data:(?<type>image\/.+?);base64,.+/;
/**
 * The name browsers give to an image pasted from the clipboard, which says nothing about the image.
 */
const GENERIC_PASTED_FILE_NAME = 'image.png';

/**
 * Check whether the given file name has a known image extension.
 * @param {string} name File name.
 * @returns {boolean} Result.
 */
const hasImageExtension = (name) =>
  RASTER_IMAGE_EXTENSION_REGEX.test(name) || VECTOR_IMAGE_EXTENSION_REGEX.test(name);

/**
 * Get the name of a pasted image file from the URL of the remote image it was copied from. The
 * last path segment is decoded, and its extension is replaced to match the file’s MIME type, which
 * can differ from the remote image’s: a browser typically puts a PNG image on the clipboard,
 * whatever the format of the image copied.
 * @param {string} url Remote image URL starting with `http:` or `https:`.
 * @param {string} type MIME type of the pasted file, one of the supported image types.
 * @returns {string | undefined} File name, e.g. `my photo.png` for `/my%20photo.jpg`. `undefined`
 * if the URL doesn’t end with a file name that has an image extension.
 */
const getRemoteImageFileName = (url, type) => {
  const name = decodeURIComponentSafely(
    // `split()` always yields at least one segment, so `pop()` never returns `undefined`
    /** @type {string} */ (new URL(url).pathname.split('/').pop()),
  );

  return hasImageExtension(name) ? matchFileExtensionToType(name, type) : undefined;
};

/**
 * Check whether the given file is in a supported image format.
 * @param {File | DataTransferItem} file File, or clipboard or drag data item.
 * @returns {boolean} Result.
 */
const isSupportedImage = ({ type }) => SUPPORTED_IMAGE_TYPES.includes(type);
/**
 * Check whether the given clipboard or drag data item is a supported image file.
 * @param {DataTransferItem} item Item.
 * @returns {boolean} Result.
 */
const isImageFileItem = (item) => item.kind === 'file' && isSupportedImage(item);
/**
 * Check whether the given data includes a supported image file.
 * @param {DataTransfer} dataTransfer Data.
 * @returns {boolean} Result.
 */
const hasImageFile = (dataTransfer) => [...dataTransfer.items].some(isImageFileItem);

/**
 * Parse the given HTML and find the first image in it.
 * @param {string} html HTML string.
 * @returns {HTMLImageElement | null} Image element, if any.
 */
const findImageInHTML = (html) =>
  new DOMParser().parseFromString(html, 'text/html').querySelector('img');

/**
 * Check whether the given HTML is just an image, maybe within a link, without any text, like an
 * image copied or dragged from a web page, rather than a passage that holds text as well.
 * @param {string} html HTML string.
 * @returns {boolean} Result.
 */
export const isImageOnlyHTML = (html) => {
  const { body } = new DOMParser().parseFromString(html, 'text/html');

  return !!body.querySelector('img') && !body.textContent?.trim();
};

/**
 * Get the images pasted into the rich text editor. A remote image copied within the browser comes
 * with both the file and HTML holding an `<img>`, so the file name and alternative text are scraped
 * from the HTML; the event is stopped in that case, so the editor doesn’t paste the HTML as well.
 * Images pasted as local files are used as they are. Either way, a file that has the generic name
 * browsers give to pasted images is renamed after the current date and time.
 * @param {ClipboardEvent} event `paste` event.
 * @returns {Promise<ImageEntry[]>} Images. Empty if nothing pasted is an image.
 */
export const getPastedImages = async (event) => {
  const { clipboardData } = event;
  const pastedItems = clipboardData?.items;

  if (!pastedItems) {
    return [];
  }

  /** @type {ImageEntry[]} */
  let images = [];
  const fileIndex = [...pastedItems].findIndex(isImageFileItem);

  const htmlIndex = [...pastedItems].findIndex(
    ({ kind, type }) => kind === 'string' && type === 'text/html',
  );

  if (fileIndex > -1 && htmlIndex > -1) {
    const file = pastedItems[fileIndex].getAsFile();

    if (!file) {
      return [];
    }

    // Clear the clipboard to prevent the editor from pasting the HTML
    pastedItems.clear();
    event.stopPropagation();

    let alt = '';
    let fileName = file.name;

    /** @type {HTMLImageElement | null} */
    const img = await new Promise((resolve) => {
      pastedItems[htmlIndex].getAsString((str) => {
        resolve(findImageInHTML(str));
      });
    });

    if (img) {
      alt = img.alt;

      if (/^https?:/.test(img.src)) {
        fileName = getRemoteImageFileName(img.src, file.type) ?? fileName;
      }
    }

    images = [{ file: new File([file], fileName, { type: file.type }), alt }];
  } else {
    images = [...clipboardData.files].filter(isSupportedImage).map((file) => ({ file }));
  }

  return images.map(({ file, alt }, index) => {
    if (file?.name === GENERIC_PASTED_FILE_NAME) {
      const suffix = images.length > 1 ? `-${index + 1}` : '';

      file = new File([file], getTimestampFileName('png', suffix), { type: file.type });
    }

    return { file, alt };
  });
};

/**
 * Get what a drop carries that may hold images: the dropped files, which take precedence, or else
 * the HTML of dragged content, like an image from another page.
 * @param {DataTransfer | null} dataTransfer Dropped data.
 * @returns {{ files: File[] } | { html: string }} Files or HTML.
 */
const getDropSource = (dataTransfer) => {
  const files = [...(dataTransfer?.files ?? [])];

  return files.length ? { files } : { html: dataTransfer?.getData('text/html') ?? '' };
};

/**
 * Get the images dropped onto the rich text editor. Local files are used as they are. A remote
 * image dragged from another page comes as HTML holding an `<img>` rather than a file, so its
 * `src` and `alt` are used to link it instead; the image is only downloaded when the `src` is a
 * data URL, because fetching it from another site would most likely fail due to its CORS policy.
 * @param {DragEvent} event `drop` event.
 * @returns {Promise<ImageEntry[]>} Images. Empty if nothing dropped is an image, or the dropped
 * data URL couldn’t be read.
 */
export const getDroppedImages = async ({ dataTransfer }) => {
  const source = getDropSource(dataTransfer);

  if ('files' in source) {
    return source.files.filter(isSupportedImage).map((file) => ({ file }));
  }

  const img = source.html ? findImageInHTML(source.html) : null;

  if (!img) {
    return [];
  }

  const { src, alt } = img;
  const type = src.match(DATA_URL_REGEX)?.groups?.type ?? '';
  /** @type {File | undefined} */
  let file = undefined;

  if (SUPPORTED_IMAGE_TYPES.includes(type)) {
    try {
      const blob = await (await fetch(src)).blob();
      // Drop the structured syntax suffix, e.g. `svg+xml` → `svg`
      const extension = type.split('/')[1].replace(/\+.*$/, '');

      file = new File([blob], getTimestampFileName(extension), { type });
    } catch {
      return [];
    }
  }

  return [{ file, src, alt }];
};

/**
 * Check whether the pasted content is an image, without reading the files, so the default action
 * can be prevented before the images are read. Used in the plain text mode, where the `<textarea>`
 * would otherwise paste nothing. Content that comes with text, like cells copied from a
 * spreadsheet or a passage from a word processor, which also put an image of it on the clipboard,
 * is left to the `<textarea>`, unless the text is just the HTML of an image without any text, like
 * an image copied from a web page.
 * @param {ClipboardEvent} event `paste` event.
 * @returns {boolean} Result.
 */
export const hasPastedImages = ({ clipboardData }) => {
  if (!clipboardData || !hasImageFile(clipboardData)) {
    return false;
  }

  if (!clipboardData.getData('text/plain')) {
    return true;
  }

  return isImageOnlyHTML(clipboardData.getData('text/html'));
};

/**
 * Check whether the dropped content is images, without reading the files, so the default action
 * can be prevented before the images are read. Used in the plain text mode, where the `<textarea>`
 * would otherwise insert nothing, or the image URL. Like a paste, HTML that holds text as well as
 * an image, like a passage dragged from a web page, is left to the `<textarea>`, which inserts the
 * text.
 * @param {DragEvent} event `drop` event.
 * @returns {boolean} Result.
 */
export const hasDroppedImages = ({ dataTransfer }) => {
  const source = getDropSource(dataTransfer);

  if ('files' in source) {
    return source.files.some(isSupportedImage);
  }

  return !!source.html && isImageOnlyHTML(source.html);
};
