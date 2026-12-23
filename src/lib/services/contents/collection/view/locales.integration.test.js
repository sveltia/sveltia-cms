// @vitest-environment happy-dom
import { beforeAll, describe, expect, test } from 'vitest';

import { OTHER_GROUP_NAME } from '$lib/services/common/view';
import { cmsConfigErrors } from '$lib/services/config';
import { getCollection } from '$lib/services/contents/collection';
import { filterEntries } from '$lib/services/contents/collection/view/filter';
import { groupEntries } from '$lib/services/contents/collection/view/group';
import { createMockEntry, initTestConfig } from '$lib/test/config';

/**
 * @import { InternalEntryCollection } from '$lib/types/private';
 */

const conditions = [
  { field: '_locales', eq: 'en' },
  { field: '_locales', ne: 'en' },
  { field: '_locales', in: ['fr', 'de'] },
  { field: '_locales', not_in: ['fr', 'de'] },
  { field: '_locales', pattern: '^d' },
];

const views = {
  view_filters: conditions.map((condition, index) => ({ label: `${index}`, ...condition })),
  view_groups: [
    { label: 'Available in English', field: '_locales', eq: 'en' },
    { label: 'Languages', field: '_locales' },
  ],
};

const fields = [{ name: 'title', widget: 'string', i18n: true }];

const entries = [
  createMockEntry({ slug: 'both', content: { fr: {}, en: {} } }),
  createMockEntry({ slug: 'english', content: { en: {} } }),
  // An entry lacking the default locale
  createMockEntry({ slug: 'german', content: { de: {} } }),
];

/**
 * Get a configured collection.
 * @param {string} name Collection name.
 * @returns {InternalEntryCollection} Collection.
 */
const collectionOf = (name) => /** @type {InternalEntryCollection} */ (getCollection(name));

/**
 * Filter the entries of a collection.
 * @param {string} name Collection name.
 * @param {any} condition Filtering conditions.
 * @returns {string[]} Slugs of the matching entries.
 */
const filter = (name, condition) =>
  filterEntries(entries, collectionOf(name), [condition]).map(({ slug }) => slug);

/**
 * Group the entries of a collection.
 * @param {string} name Collection name.
 * @param {any} condition Grouping conditions.
 * @returns {[string, string[]][]} Group names and the slugs in each.
 */
const group = (name, condition) =>
  groupEntries(entries, collectionOf(name), condition).map((item) => [
    item.name,
    item.entries.map(({ slug }) => slug),
  ]);

describe('The `_locales` key of view filters and groups', () => {
  beforeAll(async () => {
    // The configuration loader requires a secure context, which happy-dom doesn’t report
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });

    await initTestConfig({
      i18n: { structure: 'multiple_files', locales: ['en', 'fr', 'de'] },
      collections: [{ name: 'posts', folder: 'content/posts', i18n: true, fields, ...views }],
    });

    // The configuration, including the `_locales` key in each view option, is valid
    expect(cmsConfigErrors.current).toEqual([]);
  });

  test('should filter entries by the locales they exist in', () => {
    expect(conditions.map((condition) => filter('posts', condition))).toEqual([
      ['both', 'english'],
      ['german'],
      ['both', 'german'],
      ['english'],
      ['german'],
    ]);
  });

  test('should group entries by comparison', () => {
    expect(group('posts', { field: '_locales', eq: 'en' })).toEqual([
      ['Available in English', ['both', 'english']],
      [OTHER_GROUP_NAME, ['german']],
    ]);
  });

  test('should group entries by the combination of locales', () => {
    expect(group('posts', { field: '_locales' })).toEqual([
      ['de', ['german']],
      ['en', ['english']],
      ['en,fr', ['both']],
    ]);
  });
});
