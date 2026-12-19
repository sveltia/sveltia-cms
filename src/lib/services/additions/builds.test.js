import { beforeEach, describe, expect, test, vi } from 'vitest';

import {
  getBuildChanges,
  getDateFields,
  getWantedBuilds,
  isRebuildOnFutureDatesEnabled,
  recordChanges,
  toKnownBuilds,
} from '$lib/services/additions/builds';
import { cmsConfig } from '$lib/services/config';
import { getCollection, getValidCollections } from '$lib/services/contents/collection';
import { getEntriesByCollection } from '$lib/services/contents/collection/entries';

vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));
vi.mock('$lib/services/contents/collection', () => ({
  getCollection: vi.fn(),
  getValidCollections: vi.fn(() => []),
}));
vi.mock('$lib/services/contents/collection/entries', () => ({
  getEntriesByCollection: vi.fn(() => []),
}));
vi.mock('$lib/services/additions/locks.svelte', () => ({
  getLockKey: vi.fn((collectionName, subPath) => `${collectionName}/${subPath}@main`),
}));

const NOW = Date.parse('2026-12-18T00:00:00Z');
const DATE_FIELD = { name: 'date', widget: 'datetime', picker_utc: true };

/**
 * Create an entry with a date.
 * @param {string} subPath Entry path.
 * @param {any} date Value of its date field.
 * @param {string} [locale] Locale it’s stored in.
 * @returns {any} Entry.
 */
const createEntry = (subPath, date, locale = '_default') => ({
  subPath,
  locales: { [locale]: { content: { date } } },
});

/**
 * Set up the collections.
 * @param {Record<string, { fields: any[], entries: any[], locale?: string }>} collections
 * Collections by name.
 */
const setCollections = (collections) => {
  vi.mocked(getValidCollections).mockReturnValue(
    /** @type {any} */ (Object.keys(collections).map((name) => ({ name }))),
  );
  vi.mocked(getCollection).mockImplementation(
    (name) =>
      /** @type {any} */ (
        collections[name]
          ? {
              name,
              fields: collections[name].fields,
              _i18n: { defaultLocale: collections[name].locale ?? '_default' },
            }
          : undefined
      ),
  );
  vi.mocked(getEntriesByCollection).mockImplementation(
    (name) => /** @type {any} */ (collections[name]?.entries ?? []),
  );
};

beforeEach(() => {
  cmsConfig.current = undefined;
  setCollections({});
});

describe('isRebuildOnFutureDatesEnabled', () => {
  test('reads the backend option', () => {
    expect(isRebuildOnFutureDatesEnabled()).toBe(false);

    cmsConfig.current = /** @type {any} */ ({ backend: { rebuild_on_future_dates: true } });
    expect(isRebuildOnFutureDatesEnabled()).toBe(true);

    cmsConfig.current = /** @type {any} */ ({ backend: { rebuild_on_future_dates: 'yes' } });
    expect(isRebuildOnFutureDatesEnabled()).toBe(false);
  });
});

describe('getDateFields', () => {
  test('finds the DateTime fields holding a date, the publish date first', () => {
    const [date, publishDate, publishDate2] = ['date', 'publishDate', 'publish_date'].map(
      (name) => ({ name, widget: 'datetime' }),
    );

    expect(
      getDateFields(
        /** @type {any} */ ({ fields: [{ name: 'title' }, date, publishDate2, publishDate] }),
      ),
    ).toEqual([publishDate, publishDate2, date]);
  });

  test('finds none in a collection without one, or without fields', () => {
    expect(getDateFields(/** @type {any} */ ({ fields: [{ name: 'date' }] }))).toEqual([]);
    expect(getDateFields(/** @type {any} */ ({}))).toEqual([]);
  });
});

describe('getWantedBuilds', () => {
  test('lists the entries dated in the future, within reach', () => {
    setCollections({
      posts: {
        fields: [DATE_FIELD],
        entries: [
          createEntry('past', '2026-12-01T00:00:00Z'),
          createEntry('soon', '2026-12-18T00:00:30Z'),
          createEntry('future', '2026-12-25T09:00:00Z'),
          createEntry('far', '2030-01-01T00:00:00Z'),
          createEntry('empty', ''),
          createEntry('invalid', 'someday'),
          createEntry('number', 123),
          /** @type {any} */ ({ subPath: 'other-locale', locales: {} }),
        ],
      },
      // Without a date field, nothing to rebuild for
      pages: { fields: [{ name: 'title', widget: 'string' }], entries: [createEntry('a', '')] },
      // Gone from the configuration
      missing: { fields: [], entries: [] },
    });
    vi.mocked(getCollection).mockImplementation((name) =>
      name === 'missing'
        ? undefined
        : /** @type {any} */ ({
            name,
            fields: name === 'posts' ? [DATE_FIELD] : [{ name: 'title', widget: 'string' }],
            _i18n: { defaultLocale: '_default' },
          }),
    );

    const { builds, keys } = getWantedBuilds(NOW);

    expect([...builds]).toEqual([
      // Rebuilt a minute from now rather than not at all
      ['posts/soon@main', NOW + 60 * 1000],
      ['posts/future@main', Date.parse('2026-12-25T09:00:00Z')],
    ]);
    expect([...keys]).toEqual([
      'posts/past@main',
      'posts/soon@main',
      'posts/future@main',
      'posts/far@main',
      'posts/empty@main',
      'posts/invalid@main',
      'posts/number@main',
      'posts/other-locale@main',
    ]);
  });

  test('reads a date, or a date and time without an offset, in UTC', () => {
    const field = { name: 'date', widget: 'datetime' };

    setCollections({
      posts: {
        fields: [field],
        entries: [
          createEntry('date-only', '2026-12-25'),
          createEntry('no-offset', '2026-12-25T09:00'),
          createEntry('seconds', '2026-12-25T09:00:30.500'),
          createEntry('offset', '2026-12-25T09:00:00+09:00'),
        ],
      },
    });

    expect([...getWantedBuilds(NOW).builds]).toEqual([
      ['posts/date-only@main', Date.parse('2026-12-25T00:00:00Z')],
      ['posts/no-offset@main', Date.parse('2026-12-25T09:00:00Z')],
      ['posts/seconds@main', Date.parse('2026-12-25T09:00:30.500Z')],
      ['posts/offset@main', Date.parse('2026-12-25T00:00:00Z')],
    ]);
  });

  test('reads a custom format without an offset in UTC too', () => {
    setCollections({
      posts: {
        fields: [{ name: 'date', widget: 'datetime', format: 'YYYY-MM-DD HH:mm:ss' }],
        entries: [createEntry('jekyll', '2026-12-25 09:00:00')],
      },
    });

    expect([...getWantedBuilds(NOW).builds]).toEqual([
      ['posts/jekyll@main', Date.parse('2026-12-25T09:00:00Z')],
    ]);
  });

  test('goes by the publish date of an entry that has one, as Hugo does', () => {
    /**
     * Create an entry with both dates.
     * @param {string} subPath Entry path.
     * @param {string} publishDate Publish date.
     * @returns {any} Entry.
     */
    const createDatedEntry = (subPath, publishDate) => ({
      subPath,
      locales: { _default: { content: { date: '2026-12-25T09:00:00Z', publishDate } } },
    });

    setCollections({
      posts: {
        fields: [DATE_FIELD, { name: 'publishDate', widget: 'datetime' }],
        entries: [
          createDatedEntry('later', '2026-12-28T09:00:00Z'),
          createDatedEntry('out-already', '2026-12-01T09:00:00Z'),
          createDatedEntry('without', ''),
        ],
      },
    });

    expect([...getWantedBuilds(NOW).builds]).toEqual([
      ['posts/later@main', Date.parse('2026-12-28T09:00:00Z')],
      ['posts/without@main', Date.parse('2026-12-25T09:00:00Z')],
    ]);
  });

  test('leaves out an entry whose key the service would refuse', () => {
    setCollections({
      posts: {
        fields: [DATE_FIELD],
        entries: [
          createEntry('a'.repeat(600), '2026-12-25T09:00:00Z'),
          createEntry('short', '2026-12-25T09:00:00Z'),
        ],
      },
    });

    const { builds, keys } = getWantedBuilds(NOW);

    expect([...builds.keys()]).toEqual(['posts/short@main']);
    expect([...keys]).toEqual(['posts/short@main']);
  });

  test('reads a value in the timezone the field sets', () => {
    setCollections({
      posts: {
        fields: [{ name: 'date', widget: 'datetime', input_timezone: 'Asia/Tokyo' }],
        entries: [createEntry('tokyo', '2026-12-25T09:00')],
      },
    });

    expect([...getWantedBuilds(NOW).builds]).toEqual([
      ['posts/tokyo@main', Date.parse('2026-12-25T00:00:00Z')],
    ]);
  });

  test('reads the date in the default locale', () => {
    setCollections({
      posts: {
        fields: [DATE_FIELD],
        locale: 'en',
        entries: [createEntry('hello', '2026-12-25T09:00:00Z', 'en')],
      },
    });

    expect([...getWantedBuilds(NOW).builds.keys()]).toEqual(['posts/hello@main']);
  });
});

describe('getBuildChanges', () => {
  test('schedules new and moved dates, and cancels those of entries no longer dated ahead', () => {
    const known = new Map([
      ['posts/same@main', 2],
      ['posts/moved@main', NOW + 3_600_000],
      ['posts/undated@main', NOW + 3_600_000],
      ['posts/unknown@main', NOW + 3_600_000],
      ['posts/past@main', NOW - 1000],
    ]);

    const wanted = {
      builds: new Map([
        ['posts/same@main', 2],
        ['posts/moved@main', NOW + 7_200_000],
        ['posts/new@main', NOW + 10_800_000],
      ]),
      keys: new Set([
        'posts/same@main',
        'posts/moved@main',
        'posts/new@main',
        'posts/undated@main',
        'posts/past@main',
      ]),
    };

    expect(getBuildChanges(known, wanted, NOW)).toEqual([
      { key: 'posts/moved@main', build_at: new Date(NOW + 7_200_000).toISOString() },
      { key: 'posts/new@main', build_at: new Date(NOW + 10_800_000).toISOString() },
      // One for an entry not looked at, or already past, is left alone
      { key: 'posts/undated@main', build_at: null },
    ]);
  });
});

describe('getBuildChanges for imminent rebuilds', () => {
  test('leaves a rebuild due within the next minute as it is', () => {
    const known = new Map([
      ['posts/soon@main', NOW + 30 * 1000],
      ['posts/passed@main', NOW + 30 * 1000],
    ]);

    const wanted = {
      // Wanted a little later on this sync, and no longer at all once its date has passed
      builds: new Map([['posts/soon@main', NOW + 60 * 1000]]),
      keys: new Set(['posts/soon@main', 'posts/passed@main']),
    };

    expect(getBuildChanges(known, wanted, NOW)).toEqual([]);
  });
});

describe('getBuildChanges for an entry postponed in the last minute', () => {
  test('moves the rebuild to the new date', () => {
    const known = new Map([['posts/hello@main', NOW + 30 * 1000]]);
    const time = NOW + 7 * 24 * 3_600_000;

    const wanted = {
      builds: new Map([['posts/hello@main', time]]),
      keys: new Set(['posts/hello@main']),
    };

    expect(getBuildChanges(known, wanted, NOW)).toEqual([
      { key: 'posts/hello@main', build_at: new Date(time).toISOString() },
    ]);
  });
});

describe('toKnownBuilds and recordChanges', () => {
  test('read the service’s list, and record what it has taken', () => {
    const known = toKnownBuilds([{ key: 'posts/a@main', build_at: '2026-12-25T09:00:00.000Z' }]);

    expect([...known]).toEqual([['posts/a@main', Date.parse('2026-12-25T09:00:00Z')]]);

    recordChanges(known, [
      { key: 'posts/a@main', build_at: null },
      { key: 'posts/b@main', build_at: '2026-12-26T09:00:00.000Z' },
    ]);

    expect([...known]).toEqual([['posts/b@main', Date.parse('2026-12-26T09:00:00Z')]]);
  });
});
