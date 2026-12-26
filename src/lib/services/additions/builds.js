import { getLockKey } from '$lib/services/additions/locks.svelte';
import { cmsConfig } from '$lib/services/config';
import { getCollection, getValidCollections } from '$lib/services/contents/collection';
import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import {
  getDateTimeConfigField,
  isDateTimeField,
  resolveDateTimeValue,
} from '$lib/services/contents/entry/date-time';
import { getDate, getStoredValueTimeZone } from '$lib/services/contents/fields/date-time/parse';

/**
 * Scheduled rebuilds with Sveltia CMS Additions, for the `rebuild_on_future_dates` backend option:
 * a site builder such as Hugo or Jekyll leaves out an entry dated in the future, so the site has
 * to be rebuilt when that date comes. The CMS keeps the service told of the future dates of the
 * entries on the configured branch, and the service calls the deploy hook at each one. Every tab
 * of an editor does this, so the dates stay current whoever changes an entry, even outside the
 * CMS. A rebuild left for an entry deleted meanwhile does no harm: the site is just built once
 * more. The sync itself is in `builds.svelte.js`.
 * @import { Entry, InternalEntryCollection } from '$lib/types/private';
 * @import { DateTimeField, Field } from '$lib/types/public';
 */

/**
 * Most rebuilds changed in one request, as the service allows.
 */
export const BATCH_SIZE = 500;

/**
 * Longest entry key the service takes.
 */
const MAX_KEY_LENGTH = 512;
/**
 * Furthest ahead a rebuild can be scheduled, a little under what the service allows. An entry
 * dated further ahead is scheduled once its date comes within reach.
 */
const MAX_LEAD_TIME = 2 * 365 * 24 * 60 * 60 * 1000;
/**
 * Earliest a rebuild is scheduled, so it isn’t refused as past by the time it reaches the service,
 * and comes after the build of the commit that dated the entry.
 */
const MIN_LEAD_TIME = 60 * 1000;

/**
 * Check whether rebuilding on future dates is turned on.
 * @returns {boolean} Result.
 */
export const isRebuildOnFutureDatesEnabled = () =>
  /** @type {any} */ (cmsConfig.current?.backend)?.rebuild_on_future_dates === true;

/**
 * Names of the fields an entry’s date is read from, the first one with a value being the one that
 * counts. Hugo goes by `publishDate` to leave out an entry, and by `date` only without one.
 */
const DATE_FIELD_NAMES = ['publishDate', 'publish_date', 'date'];

/**
 * Get the fields that can hold the date of a collection’s entries: the top-level DateTime fields,
 * with or without the `fields` option, named `publishDate`, `publish_date` or `date`, in that
 * order.
 * @param {InternalEntryCollection} collection Collection.
 * @returns {Field[]} Fields.
 */
export const getDateFields = (collection) =>
  DATE_FIELD_NAMES.flatMap(
    (fieldName) =>
      collection.fields?.filter((field) => isDateTimeField(field) && field.name === fieldName) ??
      [],
  );

/**
 * Get the configuration to read the stored dates of a field with. A date, or a date and time
 * without a UTC offset, that the field would read in the browser’s timezone is read in UTC instead,
 * as Hugo and Jekyll do by default. So the site is rebuilt when the site builder takes the entry to
 * be published, whatever the timezone of the editor, and editors in different timezones agree.
 * @param {DateTimeField} field Field.
 * @returns {DateTimeField} Field configuration.
 */
const getReadableField = (field) =>
  getStoredValueTimeZone(field) ? field : { ...field, input_timezone: 'utc' };

/**
 * Get how to read the date of each date field.
 * @param {Field[]} fields Date fields.
 * @returns {{ field: Field, readable: DateTimeField }[]} Fields along with the configuration to
 * read their dates with when there’s no time zone stored next to them.
 */
const getDateReaders = (fields) =>
  fields.map((field) => ({ field, readable: getReadableField(getDateTimeConfigField(field)) }));

/**
 * Get the date of an entry, if it has one: the value of the first date field that has any.
 * @param {Entry} entry Entry.
 * @param {InternalEntryCollection} collection Its collection.
 * @param {{ field: Field, readable: DateTimeField }[]} readers Its date fields.
 * @returns {Date | undefined} Date.
 */
const getEntryDate = (entry, collection, readers) => {
  const { defaultLocale } = collection._i18n;
  const content = entry.locales[defaultLocale]?.content ?? {};
  /** @type {{ value: any, config: DateTimeField } | undefined} */
  let found;

  readers.some(({ field, readable }) => {
    const { fieldConfig, keyPath } = resolveDateTimeValue({
      fieldConfig: field,
      keyPath: field.name,
      valueMap: content,
    });

    if (!content[keyPath]) {
      return false;
    }

    const config = /** @type {DateTimeField} */ (/** @type {unknown} */ (fieldConfig));

    found = {
      value: content[keyPath],
      // A time zone stored next to the date says how to read it
      config: config === getDateTimeConfigField(field) ? readable : getReadableField(config),
    };

    return true;
  });

  return typeof found?.value === 'string'
    ? getDate(found.value, found.config, defaultLocale)
    : undefined;
};

/**
 * Get when each entry of the entry collections dated in the future needs the site rebuilt, and
 * the keys of every entry looked at, which have none unless listed.
 * @param {number} now Current time.
 * @returns {{ builds: Map<string, number>, keys: Set<string> }} Rebuild times by entry key, and
 * the keys of the entries looked at.
 */
export const getWantedBuilds = (now) => {
  /** @type {Map<string, number>} */
  const builds = new Map();
  /** @type {Set<string>} */
  const keys = new Set();

  getValidCollections({ type: 'entry' }).forEach(({ name }) => {
    const collection = /** @type {InternalEntryCollection} */ (getCollection(name));
    const readers = collection ? getDateReaders(getDateFields(collection)) : [];

    if (!readers.length) {
      return;
    }

    getEntriesByCollection(name).forEach((entry) => {
      const key = getLockKey(name, entry.subPath);

      // The service would refuse the whole request, along with the rebuilds of other entries
      if (key.length > MAX_KEY_LENGTH) {
        return;
      }

      const time = getEntryDate(entry, collection, readers)?.getTime();

      keys.add(key);

      // One dated within the next minute is rebuilt a minute from now: the build its own commit
      // starts may finish before its date, which leaves it out
      if (time !== undefined && time > now && time <= now + MAX_LEAD_TIME) {
        builds.set(key, Math.max(time, now + MIN_LEAD_TIME));
      }
    });
  });

  return { builds, keys };
};

/**
 * Work out what to tell the service: the rebuilds to schedule or move, and those to cancel for the
 * entries looked at that no longer need one. A rebuild the service has for an entry not looked at,
 * e.g. one deleted in another tab, is left alone, as is one due within the next minute.
 * @param {Map<string, number>} known Rebuild times the service has, by entry key.
 * @param {{ builds: Map<string, number>, keys: Set<string> }} wanted What
 * {@link getWantedBuilds} returned.
 * @param {number} now Current time.
 * @returns {{ key: string, build_at: string | null }[]} Changes.
 */
export const getBuildChanges = (known, { builds, keys }, now) => {
  /**
   * Check whether a time is within the next minute. A rebuild the service has that is due by then
   * is left as it is, unless the entry is now dated later: one set for an entry dated within the
   * minute would otherwise move on every sync, or be canceled once the entry’s date has passed,
   * before the site is rebuilt.
   * @param {number | undefined} time Time.
   * @returns {boolean} Result.
   */
  const isImminent = (time) => time !== undefined && time > now && time <= now + MIN_LEAD_TIME;

  return [
    ...[...builds]
      .filter(
        ([key, time]) =>
          known.get(key) !== time && !(isImminent(known.get(key)) && isImminent(time)),
      )
      .map(([key, time]) => ({ key, build_at: new Date(time).toISOString() })),
    ...[...known]
      .filter(([key, time]) => time > now && keys.has(key) && !builds.has(key) && !isImminent(time))
      .map(([key]) => ({ key, build_at: null })),
  ];
};

/**
 * Read the rebuilds the service has.
 * @param {{ key: string, build_at: string }[]} builds Rebuilds, as the service lists them.
 * @returns {Map<string, number>} Rebuild times by entry key.
 */
export const toKnownBuilds = (builds) =>
  new Map(builds.map(({ key, build_at: buildAt }) => [key, Date.parse(buildAt)]));

/**
 * Record changes the service has taken.
 * @param {Map<string, number>} known Rebuild times the service has, by entry key, to update.
 * @param {{ key: string, build_at: string | null }[]} changes Changes.
 */
export const recordChanges = (known, changes) => {
  changes.forEach(({ key, build_at: buildAt }) => {
    if (buildAt) {
      known.set(key, Date.parse(buildAt));
    } else {
      known.delete(key);
    }
  });
};
