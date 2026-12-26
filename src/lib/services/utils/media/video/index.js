// cspell:ignore quicktime

/**
 * MIME types of the videos a Video field accepts by default: `.mp4`, `.webm`, `.ogv`, `.mov` and
 * `.m4v` files. A browser may not play every one of them, e.g. Firefox can’t play most `.mov`
 * files.
 */
export const SUPPORTED_VIDEO_TYPES = [
  'video/mp4',
  'video/webm',
  'video/ogg',
  'video/quicktime',
  'video/x-m4v',
];

/**
 * Format the given duration in the `hh:mm:ss` format. Note that it assumes the duration is less
 * than 24 hours.
 * @param {number} duration Duration in seconds.
 * @returns {string} Formatted duration, or `–` if the duration is not a finite number. A media
 * element reports `Infinity` for a stream or a WebM file recorded with `MediaRecorder`, which has
 * no duration in its header, and a `Date` can’t hold that.
 */
export const formatDuration = (duration) =>
  Number.isFinite(duration) ? new Date(duration * 1000).toISOString().substr(11, 8) : '–';

/**
 * Format the given duration like {@link formatDuration} but without the leading zeros, e.g. `0:24`
 * instead of `00:00:24`, for a place with little room. The hours are only left out if there are
 * none.
 * @param {number} duration Duration in seconds.
 * @returns {string} Formatted duration, or `–` if the duration is not a finite number.
 */
export const formatShortDuration = (duration) => formatDuration(duration).replace(/^00:0?/, '');
