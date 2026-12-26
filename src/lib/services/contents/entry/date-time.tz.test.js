// @vitest-environment happy-dom
import { afterAll, beforeEach, describe, expect, test } from 'vitest';

import { getCollection } from '$lib/services/contents/collection';
import { sortEntries } from '$lib/services/contents/collection/view/sort';
import { extractDateTime } from '$lib/services/contents/entry';
import { getFieldDisplayValue } from '$lib/services/contents/entry/values';
import { createMockEntry, initTestConfig } from '$lib/test/config';

const { TZ } = process.env;

afterAll(() => {
  process.env.TZ = TZ;
});

/**
 * Create an entry.
 * @param {string} slug Slug.
 * @param {string} wallTime Wall time.
 * @param {string} timeZone Zone.
 * @returns {any} Entry.
 */
const createEntry = (slug, wallTime, timeZone) =>
  createMockEntry({
    slug,
    content: { _default: { 'start.datetime': wallTime, 'start.timezone': timeZone } },
  });

beforeEach(async () => {
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });

  await initTestConfig({
    collections: /** @type {any} */ ([
      {
        name: 'posts',
        folder: 'content/posts',
        fields: [
          {
            name: 'start',
            widget: 'datetime',
            format: 'YYYY-MM-DD HH:mm',
            fields: ['datetime', 'timezone'],
          },
        ],
      },
    ]),
  });
});

describe.each(['UTC', 'Pacific/Kiritimati', 'America/Los_Angeles'])(
  'a date in a browser in %s',
  (browserZone) => {
    const tokyo = createEntry('tokyo', '2027-03-01 14:30', 'Asia/Tokyo');
    const newYork = createEntry('new-york', '2027-03-01 10:00', 'America/New_York');

    beforeEach(() => {
      process.env.TZ = browserZone;
    });

    test('is shown and read in the zone of the entry', () => {
      const collection = /** @type {any} */ (getCollection('posts'));
      const { content } = tokyo.locales._default;

      expect(
        getFieldDisplayValue({
          collectionName: 'posts',
          keyPath: 'start',
          valueMap: content,
          locale: '_default',
        }),
      ).toBe('2027-03-01 14:30');
      expect(extractDateTime({ fields: collection.fields, content })).toMatchObject({
        day: '01',
        hour: '14',
        minute: '30',
      });
    });

    test('is sorted by instant', () => {
      const sorted = sortEntries([newYork, tokyo], /** @type {any} */ (getCollection('posts')), {
        key: 'start.datetime',
        order: 'ascending',
      });

      expect(sorted.map(({ slug }) => slug)).toEqual(['tokyo', 'new-york']);
    });
  },
);
