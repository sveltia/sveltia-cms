/**
 * Time zone conversion that doesn’t involve the browser’s time zone. Day.js keeps an instant in
 * another zone as a `Date` in the browser’s zone shifted by the offsets, and its `valueOf()` takes
 * a browser offset of zero for a missing one, so the result can be an hour off around the browser’s
 * DST change, e.g. in `Europe/London`. So the epoch is never taken from such an instance.
 */

import { getOffsetFormatter } from './timezone.js';

/**
 * Match the offset in a `longOffset` time zone name, like `GMT+09:00` or `GMT-00:25:21`. UTC is
 * `GMT` alone.
 */
const OFFSET_NAME_REGEX =
  /GMT(?<sign>[+-])(?<hours>\d{2}):(?<minutes>\d{2})(?::(?<seconds>\d{2}))?/;

/**
 * Match a UTC offset written in a value, like `+09:00` or `-0800`.
 */
const OFFSET_TEXT_PARTS_REGEX = /^(?<sign>[+-])(?<hours>\d{2}):?(?<minutes>\d{2})$/;

/**
 * Get the number of minutes of an offset.
 * @param {Record<string, string | undefined> | undefined} groups Sign, hours, minutes and seconds.
 * @returns {number} Offset in minutes, or `0` without groups.
 */
const toMinutes = (groups) => {
  if (!groups) {
    return 0;
  }

  const { sign, hours, minutes, seconds = '0' } = groups;
  const total = Number(hours) * 60 + Number(minutes) + Number(seconds) / 60;

  return sign === '-' ? -total : total;
};

/**
 * Get the offset written in a value.
 * @param {string} offset Offset like `+09:00` or `-0800`.
 * @returns {number} Offset in minutes.
 */
export const parseOffset = (offset) => toMinutes(offset.match(OFFSET_TEXT_PARTS_REGEX)?.groups);

/**
 * Get the UTC offset of a time zone at an instant.
 * @param {number} epoch Instant in milliseconds.
 * @param {string} timeZone IANA time zone name.
 * @returns {number} Offset in minutes, or `0` for an invalid instant.
 * @throws {RangeError} When the time zone is invalid.
 */
export const getZoneOffset = (epoch, timeZone) => {
  const formatter = getOffsetFormatter(timeZone);

  // Out of the range of a `Date` as well
  if (Number.isNaN(new Date(epoch).getTime())) {
    return 0;
  }

  const { value } = /** @type {Intl.DateTimeFormatPart} */ (
    formatter.formatToParts(epoch).find(({ type }) => type === 'timeZoneName')
  );

  return toMinutes(value.match(OFFSET_NAME_REGEX)?.groups);
};

/**
 * Get the instant of a wall-clock time in a time zone. A time skipped by a DST change is moved
 * forward, and a repeated one is resolved the same way as `dayjs.tz()` does, starting from the
 * zone’s current offset.
 * @param {number} wallTime Wall-clock time as milliseconds since the epoch, as if it was in UTC.
 * @param {string} timeZone IANA time zone name.
 * @returns {{ epoch: number, offset: number }} Instant in milliseconds and the zone’s offset in
 * minutes to write it with.
 * @throws {RangeError} When the time zone is invalid.
 */
export const getEpochInTimeZone = (wallTime, timeZone) => {
  /**
   * Get the instant of the wall-clock time at an offset.
   * @param {number} offset Offset in minutes.
   * @returns {number} Instant in milliseconds.
   */
  const at = (offset) => wallTime - offset * 60_000;
  const currentOffset = getZoneOffset(Date.now(), timeZone);
  const firstOffset = getZoneOffset(at(currentOffset), timeZone);

  if (firstOffset === currentOffset) {
    return { epoch: at(currentOffset), offset: currentOffset };
  }

  const secondOffset = getZoneOffset(at(firstOffset), timeZone);

  if (firstOffset === secondOffset) {
    return { epoch: at(firstOffset), offset: firstOffset };
  }

  // The time is skipped by the DST change
  return {
    epoch: at(Math.min(firstOffset, secondOffset)),
    offset: Math.max(firstOffset, secondOffset),
  };
};
