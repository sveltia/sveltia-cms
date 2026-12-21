import { locale } from '@sveltia/i18n';

/**
 * Times of the schedules of Sveltia CMS Additions, as the service gives them and as the user sees
 * them.
 */

/**
 * Get the time an entry is scheduled for.
 * @param {{ publish_at: string }} schedule Schedule.
 * @returns {Date} Date.
 */
export const parsePublishTime = (schedule) => new Date(schedule.publish_at);

/**
 * Format the time an entry is scheduled for, in the CMS’s locale and the user’s time zone.
 * @param {{ publish_at: string }} schedule Schedule.
 * @returns {string} Date and time.
 */
export const formatPublishTime = (schedule) =>
  parsePublishTime(schedule).toLocaleString(locale.current || undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

/**
 * Convert a date to the value of a `datetime-local` input, in the user’s time zone, to the minute.
 * @param {Date} date Date.
 * @returns {string} Value, e.g. `2026-12-20T09:00`.
 */
export const toDateTimeInputValue = (date) => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60 * 1000);

  return local.toISOString().slice(0, 16);
};
