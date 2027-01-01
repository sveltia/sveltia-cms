/**
 * Get the bare media type from a `Content-Type` header value or a blob’s type, in lower case and
 * without any parameter, e.g. `text/html` from `Text/HTML; charset=utf-8`.
 * @param {string | null | undefined} contentType Header value or blob type, if any.
 * @returns {string} Media type. Empty if unknown.
 */
export const parseMediaType = (contentType) =>
  (contentType ?? '').split(';')[0].trim().toLowerCase();
