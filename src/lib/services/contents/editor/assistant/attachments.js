/**
 * Files the user attaches to a message for the AI Assistant: images, and any file holding text.
 */

import { isImageOnlyHTML } from '$lib/services/contents/fields/rich-text/images';
import { prepareImage } from '$lib/services/integrations/ai/image-analysis';
import {
  RASTER_IMAGE_EXTENSION_REGEX,
  SUPPORTED_IMAGE_TYPES_WITH_HEIC,
  VECTOR_IMAGE_EXTENSION_REGEX,
} from '$lib/services/utils/media/image';

/**
 * @import { AiImageInput } from '$lib/types/private';
 */

/**
 * Attached file, converted to what’s sent to the model.
 * @typedef {object} Attachment
 * @property {string} id Unique ID.
 * @property {string} name File name.
 * @property {AiImageInput} [image] Image, if the file is one.
 * @property {string} [text] Text, if the file isn’t an image. A long one is cut short.
 */

/**
 * Reason a file can’t be attached.
 * - `unsupported`: it’s neither an image nor text in a supported encoding.
 * - `too_large`: it’s too large to be read.
 * - `too_many`: the message has as many files as it can take.
 * @typedef {'unsupported' | 'too_large' | 'too_many'} AttachmentProblem
 */

/**
 * Maximum number of files attached to a message.
 */
export const MAX_ATTACHMENTS = 10;
/**
 * Maximum size of a text file in bytes. It’s cut short at {@link MAX_TEXT_LENGTH} anyway.
 */
export const MAX_TEXT_FILE_SIZE = 5_000_000;
/**
 * Maximum length of the text of a file.
 */
export const MAX_TEXT_LENGTH = 50_000;

/**
 * Maximum width and height of an image. Enough to read the text in a screenshot.
 */
const MAX_IMAGE_SIZE = 1568;

/**
 * Accepted file types for the file picker. A dropped or pasted file is checked by its content.
 */
export const ACCEPTED_FILE_TYPES = [
  ...SUPPORTED_IMAGE_TYPES_WITH_HEIC,
  'text/*',
  ...['csv', 'htm', 'html', 'json', 'md', 'mdx', 'toml', 'txt', 'xml', 'yaml', 'yml'].map(
    (extension) => `.${extension}`,
  ),
].join(',');

/**
 * Check whether a file is an image. The type is missing on some platforms, e.g. that of a HEIC
 * photo, so the name is checked as well.
 * @param {File} file File.
 * @returns {boolean} Result.
 */
const isImage = ({ name, type }) =>
  type.startsWith('image/') ||
  (!type && (RASTER_IMAGE_EXTENSION_REGEX.test(name) || VECTOR_IMAGE_EXTENSION_REGEX.test(name)));

/**
 * Get the encoding of a text file: UTF-16 if it starts with a byte order mark, as Windows apps
 * write it, or else UTF-8. Any other encoding can’t be told.
 * @param {Uint8Array} bytes File content.
 * @returns {string} Encoding.
 */
const getEncoding = ([first, second]) =>
  first === 0xff && second === 0xfe
    ? 'utf-16le'
    : first === 0xfe && second === 0xff
      ? 'utf-16be'
      : 'utf-8';

/**
 * Read the text in a file.
 * @param {File} file File.
 * @returns {Promise<string | undefined>} Text, or `undefined` if it holds something else.
 */
const readText = async (file) => {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const text = new TextDecoder(getEncoding(bytes), { fatal: true }).decode(bytes);

    return text.includes('\0') ? undefined : text;
  } catch {
    return undefined;
  }
};

/**
 * Convert a file to an attachment.
 * @param {File} file File.
 * @returns {Promise<{ attachment: Attachment } | { problem: AttachmentProblem }>} Attachment, or
 * the reason the file can’t be attached.
 */
export const createAttachment = async (file) => {
  const base = { id: crypto.randomUUID(), name: file.name };

  if (isImage(file)) {
    try {
      const { type, data } = await prepareImage(file, { maxSize: MAX_IMAGE_SIZE });

      return { attachment: { ...base, image: { type, data } } };
    } catch {
      return { problem: 'unsupported' };
    }
  }

  if (file.size > MAX_TEXT_FILE_SIZE) {
    return { problem: 'too_large' };
  }

  const text = await readText(file);

  if (text === undefined) {
    return { problem: 'unsupported' };
  }

  return {
    attachment: {
      ...base,
      text: text.length > MAX_TEXT_LENGTH ? `${text.slice(0, MAX_TEXT_LENGTH)}… [truncated]` : text,
    },
  };
};

/**
 * Get the files to attach from what’s pasted in the message box. Text copied from an office app
 * comes with an image of it, which isn’t what the user wants. On the other hand, a file copied in a
 * file manager can come with its name, and an image copied from a web page with its address.
 * @param {DataTransfer | null} clipboardData Clipboard data.
 * @returns {File[]} Files. Empty if the text is to be pasted.
 */
export const getPastedFiles = (clipboardData) => {
  const files = [...(clipboardData?.files ?? [])];

  if (!clipboardData || !files.length) {
    return [];
  }

  const html = clipboardData.getData('text/html');

  return !html || !clipboardData.getData('text/plain') || isImageOnlyHTML(html) ? files : [];
};

/**
 * Limits on the attachments sent with a conversation.
 */
export class AttachmentBudget {
  /** Number of images that can still be sent. */
  images;

  /** Length of the text that can still be sent. */
  textLength;

  /**
   * Initialize a new instance.
   * @param {object} options Options.
   * @param {boolean} options.vision Whether the model accepts images.
   */
  constructor({ vision }) {
    this.images = vision ? 10 : 0;
    this.textLength = 200_000;
  }
}

/**
 * Get what’s sent to the model for the attachments of a message: the images, and the text of the
 * files. One that goes over the budget is only mentioned, so start with the latest message.
 * @param {Attachment[]} attachments Attachments.
 * @param {AttachmentBudget} budget Budget, which is updated in place.
 * @returns {{ images: AiImageInput[], text: string }} Images, and the text to add to the message.
 */
export const getAttachmentContent = (attachments, budget) => {
  /** @type {AiImageInput[]} */
  const images = [];

  const parts = attachments.map(({ name, image, text = '' }) => {
    // The name is quoted, so it can’t be taken for something else
    const label = JSON.stringify(name);

    if (image) {
      if (!budget.images) {
        return `[Attached image ${label}, which is not included]`;
      }

      budget.images -= 1;
      images.push(image);

      return `[Attached image ${label}]`;
    }

    if (text.length > budget.textLength) {
      return `[Attached file ${label}, which is not included]`;
    }

    budget.textLength -= text.length;

    return `<attachment name=${label}>\n${text}\n</attachment>`;
  });

  return { images, text: parts.join('\n\n') };
};
