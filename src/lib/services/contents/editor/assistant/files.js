/**
 * Files that haven’t been saved yet, whose URL means nothing outside the browser. The model is
 * given a reference in its place, which tells the file name, and is turned back into the URL when
 * the model uses it in a new value.
 */

/**
 * @import { EntryDraft } from '$lib/types/private';
 */

/**
 * Scheme of a reference.
 */
const FILE_REFERENCE_SCHEME = 'unsaved-file:';

/**
 * Get the URLs of the files of an entry and their references.
 * @param {Pick<EntryDraft, 'files'>} draft Entry draft.
 * @returns {[url: string, reference: string][]} URLs and references, e.g.
 * `unsaved-file:1b2c…/photo.jpg`.
 */
const getReferences = ({ files }) =>
  Object.entries(files).map(([url, { file }]) => [
    url,
    // The characters left as they are could end a link in Markdown
    `${FILE_REFERENCE_SCHEME}${url.split('/').at(-1)}/${encodeURIComponent(file.name).replaceAll(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`)}`,
  ]);

/**
 * Replace the URLs of unsaved files with their references.
 * @param {string} text Text.
 * @param {Pick<EntryDraft, 'files'>} draft Entry draft.
 * @returns {string} Text.
 */
export const replaceFileURLs = (text, draft) =>
  text.includes('blob:')
    ? getReferences(draft).reduce((str, [url, reference]) => str.replaceAll(url, reference), text)
    : text;

/**
 * Replace the references of unsaved files with their URLs.
 * @param {string} text Text.
 * @param {Pick<EntryDraft, 'files'>} draft Entry draft.
 * @returns {string | undefined} Text, or `undefined` if there’s a reference to an unknown file.
 */
export const restoreFileURLs = (text, draft) => {
  if (!text.includes(FILE_REFERENCE_SCHEME)) {
    return text;
  }

  const result = getReferences(draft).reduce(
    (str, [url, reference]) => str.replaceAll(reference, url),
    text,
  );

  return result.includes(FILE_REFERENCE_SCHEME) ? undefined : result;
};

/**
 * Replace the URLs of unsaved files with the file names, for the user to read.
 * @param {string} text Text.
 * @param {Pick<EntryDraft, 'files'>} draft Entry draft.
 * @returns {string} Text.
 */
export const showFileNames = (text, { files }) =>
  Object.entries(files).reduce(
    (str, [url, { file }]) => str.replaceAll(url, () => file.name),
    text,
  );
