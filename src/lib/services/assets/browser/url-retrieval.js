import { getPathInfo } from '@sveltia/utils/file';

import {
  getTimestampFileName,
  matchFileExtensionToType,
  sanitizeFileName,
} from '$lib/services/utils/file';
import mime from '$lib/services/utils/mime';
import { decodeURIComponentSafely } from '$lib/services/utils/url';

/**
 * @import { MediaLibraryAssetKind } from '$lib/types/private';
 */

/**
 * @typedef {'network' | 'http' | 'type' | 'size' | 'timeout' | 'aborted'} URLRetrievalError
 * Why a file couldn’t be retrieved: `network` if the request failed, typically because the server
 * doesn’t allow cross-origin requests; `http` if the server responded with an error status; `type`
 * if the file isn’t of the kind asked for, e.g. a web page instead of an image; `size` if the file
 * exceeds the size limit; `timeout` if the server took too long; `aborted` if the retrieval was
 * cancelled.
 */

/**
 * @typedef {{ file: File, error?: undefined } | { file?: undefined, error: URLRetrievalError }}
 * URLRetrievalResult
 */

/**
 * How long to wait for a file to be retrieved, in milliseconds.
 */
export const RETRIEVAL_TIMEOUT = 30_000;

/**
 * Generic media types a server sends when it doesn’t know or tell the file’s type, which is then
 * told from the file name instead.
 */
const GENERIC_TYPES = ['', 'application/octet-stream', 'binary/octet-stream'];

/**
 * Check if the given URL can be retrieved: an absolute `http:` or `https:` URL.
 * @param {string} url URL, as entered.
 * @returns {boolean} Result.
 */
export const isRetrievableURL = (url) => {
  try {
    return ['http:', 'https:'].includes(new URL(url.trim()).protocol);
  } catch {
    return false;
  }
};

/**
 * Get the file name given in a `Content-Disposition` header, if any. The `filename*` parameter,
 * encoded as per RFC 5987, takes precedence over `filename`.
 * @param {string | null} header Header value.
 * @returns {string | undefined} File name.
 */
export const parseContentDisposition = (header) => {
  if (!header) {
    return undefined;
  }

  const encoded = header.match(/filename\*\s*=\s*(?:[\w-]+)?'[^']*'([^;]+)/i)?.[1];

  if (encoded) {
    return decodeURIComponentSafely(encoded.trim().replace(/^"(.*)"$/, '$1'));
  }

  return header
    .match(/filename\s*=\s*(?:"([^"]*)"|([^;\s]+))/i)
    ?.slice(1)
    .find(Boolean);
};

/**
 * Get the name a retrieved file comes with: the one given in the `Content-Disposition` header, if
 * the server exposes it to the CMS, or else the last segment of the URL path, sanitized.
 * @param {object} args Arguments.
 * @param {string} args.url URL the file was retrieved from, after any redirects.
 * @param {string | null} args.contentDisposition `Content-Disposition` header value, if any.
 * @returns {string} File name. Empty if nothing usable is given.
 */
export const getSourceFileName = ({ url, contentDisposition }) =>
  sanitizeFileName(
    parseContentDisposition(contentDisposition) ??
      decodeURIComponentSafely(
        // `split()` always yields at least one segment, so `pop()` never returns `undefined`
        /** @type {string} */ (new URL(url).pathname.split('/').pop()),
      ),
  );

/**
 * Get the media type of a retrieved file: the one the server sent, or, if that’s a generic one,
 * the one told by the file name.
 * @param {string | null} contentType `Content-Type` header value, if any.
 * @param {string} name Source file name, as given by {@link getSourceFileName}.
 * @returns {string} Media type. Empty if unknown.
 */
export const getFileType = (contentType, name) => {
  const type = (contentType ?? '').split(';')[0].trim().toLowerCase();

  return GENERIC_TYPES.includes(type) ? (mime.getType(name) ?? '') : type;
};

/**
 * Get the name to give a retrieved file. The extension is added or replaced to match the file’s
 * media type, if known, e.g. for a `.php` script serving an image. A name made of the current date
 * and time is used if the source gives none.
 * @param {string} name Source file name, as given by {@link getSourceFileName}.
 * @param {string} type Media type of the file. Empty if unknown.
 * @returns {string} File name.
 */
export const getRetrievedFileName = (name, type) =>
  getPathInfo(name).filename
    ? matchFileExtensionToType(name, type)
    : getTimestampFileName((type && mime.getExtension(type)) || 'bin');

/**
 * Check if a file of the given media type is of the kind asked for. Anything but a web page goes
 * for a file of any kind; the field checks the file against the types it accepts once it’s
 * inserted, after any transformation, which can change the format.
 * @param {string} type Media type. Empty if unknown.
 * @param {MediaLibraryAssetKind | undefined} kind Kind asked for.
 * @returns {boolean} Result.
 */
export const isExpectedType = (type, kind) => {
  if (kind === 'image') {
    return type.startsWith('image/');
  }

  return !['text/html', 'application/xhtml+xml'].includes(type);
};

/**
 * Get the key of the message telling why a file couldn’t be retrieved, under
 * `assets_dialog.retrieve_url_error`.
 * @param {URLRetrievalError} error Error.
 * @param {MediaLibraryAssetKind | undefined} kind Kind of file asked for.
 * @returns {string} Message key.
 */
export const getRetrievalErrorKey = (error, kind) => {
  if (error === 'type') {
    return kind === 'image' ? 'image_type' : 'file_type';
  }

  return error;
};

/**
 * Cancel the download of a response body that isn’t wanted, e.g. a web page or a file too large.
 * A failure to cancel doesn’t matter.
 * @param {Response} response Response.
 */
export const discardBody = (response) => {
  response.body?.cancel().catch(() => undefined);
};

/**
 * Retrieve a file from the given URL. This only works if the server allows cross-origin requests,
 * as a browser can’t read the response otherwise. No cookies or other credentials are sent, and no
 * referrer either, so the request can’t act on the user’s behalf on the server.
 * @param {object} args Arguments.
 * @param {string} args.url URL, which has been checked with {@link isRetrievableURL}.
 * @param {MediaLibraryAssetKind} [args.kind] Kind of file asked for.
 * @param {number} [args.maxSize] Maximum file size in bytes.
 * @param {AbortSignal} [args.signal] Signal to cancel the retrieval.
 * @param {number} [args.timeout] Timeout in milliseconds.
 * @returns {Promise<URLRetrievalResult>} Retrieved file, or why it couldn’t be retrieved.
 */
export const retrieveFileFromURL = async ({
  url,
  kind,
  maxSize = Infinity,
  signal,
  timeout = RETRIEVAL_TIMEOUT,
}) => {
  // The timeout only covers waiting for the server to respond, as a large file can take a while
  // to download on a slow connection, which the user can still cancel
  const timeoutController = new AbortController();
  const timeoutSignal = timeoutController.signal;
  const timer = setTimeout(() => timeoutController.abort(), timeout);
  const signals = signal ? [signal, timeoutSignal] : [timeoutSignal];

  /**
   * Get the error for an exception thrown while fetching or reading the response.
   * @param {unknown} ex Exception.
   * @returns {URLRetrievalResult} Result.
   */
  const getErrorResult = (ex) => {
    if (signal?.aborted) {
      return { error: 'aborted' };
    }

    if (timeoutSignal.aborted) {
      return { error: 'timeout' };
    }

    // eslint-disable-next-line no-console
    console.error(ex);

    return { error: 'network' };
  };

  /** @type {Response} */
  let response;

  try {
    response = await fetch(url.trim(), {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.any(signals),
    });
  } catch (ex) {
    return getErrorResult(ex);
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    discardBody(response);

    return { error: 'http' };
  }

  const { headers } = response;
  const contentLength = Number(headers.get('Content-Length') ?? 0);

  const sourceName = getSourceFileName({
    url: response.url || url.trim(),
    contentDisposition: headers.get('Content-Disposition'),
  });

  const type = getFileType(headers.get('Content-Type'), sourceName);

  if (!isExpectedType(type, kind)) {
    discardBody(response);

    return { error: 'type' };
  }

  if (contentLength > maxSize) {
    discardBody(response);

    return { error: 'size' };
  }

  /** @type {Blob} */
  let blob;

  try {
    blob = await response.blob();
  } catch (ex) {
    return getErrorResult(ex);
  }

  // `Content-Length` may be missing, or be that of the compressed body
  if (blob.size > maxSize) {
    return { error: 'size' };
  }

  const fileName = getRetrievedFileName(sourceName, type);

  return { file: new File([blob], fileName, { type }) };
};
