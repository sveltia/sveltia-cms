/**
 * How the length of a text compares with the recommended range.
 * @typedef {'empty' | 'too_short' | 'slightly_short' | 'good' | 'slightly_long' | 'too_long'
 * } TextLengthStatus
 */

/**
 * Regular expression matching a full-width character, which takes up about twice the space of a
 * Latin letter in a search result: a Chinese, Japanese or Korean character, or a full-width form.
 */
const FULL_WIDTH_REGEX =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303F\u30FB\u30FC\uFF01-\uFF60\uFFE0-\uFFE6]/u;

/**
 * Regular expression matching a half-width Katakana or Hangul character, which the scripts above
 * cover but takes up the space of a Latin letter.
 */
const HALF_WIDTH_REGEX = /[\uFF61-\uFFDC]/;

/**
 * Get the length of a text as shown in a search result, where a full-width character counts as two.
 * @param {string} text Text.
 * @returns {number} Length.
 */
export const getTextLength = (text) =>
  [...text.trim()].reduce(
    (length, char) =>
      length + (FULL_WIDTH_REGEX.test(char) && !HALF_WIDTH_REGEX.test(char) ? 2 : 1),
    0,
  );

/**
 * Check whether the given value is a valid range for the `length` option.
 * @param {unknown} value Option value.
 * @returns {value is [number, number]} Result.
 */
export const isLengthRange = (value) =>
  Array.isArray(value) &&
  value.length === 2 &&
  value.every((number) => Number.isInteger(number) && number >= 0) &&
  value[1] > 0 &&
  value[0] <= value[1];

/**
 * Compare the length of a text with the recommended range. A text shorter than half the minimum, or
 * longer than the maximum by more than 20%, is way off; anything closer is only slightly off.
 * @param {number} length Length.
 * @param {[number, number]} range Recommended minimum and maximum lengths.
 * @returns {TextLengthStatus} Status.
 */
export const getLengthStatus = (length, [min, max]) => {
  if (length === 0) {
    return 'empty';
  }

  if (length < min) {
    return length < min / 2 ? 'too_short' : 'slightly_short';
  }

  if (length > max) {
    return length > max * 1.2 ? 'too_long' : 'slightly_long';
  }

  return 'good';
};
