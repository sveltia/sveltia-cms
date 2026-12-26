// @vitest-environment happy-dom
import { beforeEach, describe, expect, test } from 'vitest';

import { fillTemplate } from '$lib/services/common/template';
import { getCollection } from '$lib/services/contents/collection';
import { getTableCellValue } from '$lib/services/contents/collection/view/table';
import { getEntrySummary } from '$lib/services/contents/entry/summary';
import { getFieldDisplayValue } from '$lib/services/contents/entry/values';
import { getComputedValue } from '$lib/services/contents/fields/compute/helpers';
import { createMockEntry, initTestConfig, setEntries } from '$lib/test/config';

/**
 * @import { InternalEntryCollection } from '$lib/types/private';
 */

const DATE_OPTIONS = {
  widget: 'datetime',
  input_timezone: 'America/New_York',
  output_utc: true,
  format: 'YYYY-MM-DD HH:mm',
};

const FIELDS = [
  { name: 'title', widget: 'string' },
  { name: 'start', ...DATE_OPTIONS },
  { name: 'days', widget: 'list', field: { name: 'day', ...DATE_OPTIONS } },
  { name: 'related', widget: 'relation', collection: 'posts', value_field: '{{slug}}' },
  {
    name: 'event',
    widget: 'relation',
    collection: 'posts',
    value_field: '{{slug}}',
    display_fields: ['start'],
  },
  {
    name: 'any_event',
    widget: 'relation',
    collections: ['posts', 'notes'],
    value_field: '{{slug}}',
    display_fields: ['start'],
  },
];

// 22:00 on February 28 in New York
const VALUES = {
  title: 'Hi',
  start: '2027-03-01 03:00',
  'days.0': '2027-03-01 03:00',
  related: 'hi',
  event: 'hi',
  any_event: 'hi',
};

/**
 * Get the collection.
 * @returns {InternalEntryCollection} Collection.
 */
const getPosts = () => /** @type {InternalEntryCollection} */ (getCollection('posts'));

/**
 * Get the value a Compute field with the given template has.
 * @param {string} value Template.
 * @returns {any} Value.
 */
const compute = (value) =>
  getComputedValue({
    collectionName: 'posts',
    fieldConfig: /** @type {any} */ ({ name: 'computed', widget: 'compute', value }),
    keyPath: 'computed',
    locale: '_default',
    valueMap: VALUES,
  });

const entry = createMockEntry({ slug: 'hi', content: { _default: VALUES } });

beforeEach(async () => {
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  await initTestConfig({
    collections: [
      {
        name: 'posts',
        folder: 'content/posts',
        fields: FIELDS,
        summary: "{{start}} / {{start | date('MMM D, HH:mm')}} / {{start | date('HH:mm', 'utc')}}",
      },
      { name: 'notes', folder: 'content/notes', fields: FIELDS.slice(0, 2) },
    ],
  });
  setEntries([entry]);
});

describe('a DateTime field stored in UTC in a custom format', () => {
  test('is listed in the field’s time zone', () => {
    expect(getEntrySummary(getPosts(), entry, { useTemplate: true })).toBe(
      '2027-02-28 22:00 / Feb 28, 22:00 / 03:00',
    );
    expect(
      getTableCellValue({
        collection: getPosts(),
        entry,
        column: /** @type {any} */ ({ key: 'start', fieldConfig: FIELDS[1] }),
      }),
    ).toEqual({ type: 'text', value: '2027-02-28 22:00' });
  });

  test.each([
    ['start', '2027-02-28 22:00'],
    ['days', '2027-02-28 22:00'],
    ['related.@start', '2027-02-28 22:00'],
    ['event', '2027-02-28 22:00'],
    ['any_event', '2027-02-28 22:00'],
  ])('is displayed in the field’s time zone: %s', (keyPath, expected) => {
    expect(
      getFieldDisplayValue({
        collectionName: 'posts',
        keyPath,
        valueMap: VALUES,
        locale: '_default',
      }),
    ).toBe(expected);
  });

  test.each([
    ['{{fields.start}}', '2027-03-01 03:00'],
    ["{{fields.start | date('MMM D, HH:mm')}}", 'Mar 1, 03:00'],
    ["{{fields.start | ternary('a', 'b')}}", 'a'],
    ['{{fields.days}}', '2027-03-01 03:00'],
    ['{{fields.related.@start}}', '2027-03-01 03:00'],
    ['{{fields.event}}', '2027-03-01 03:00'],
    ['{{fields.any_event}}', '2027-03-01 03:00'],
    ["{{fields.related.@start | date('MMM D, HH:mm')}}", 'Mar 1, 03:00'],
  ])('keeps the stored time in a Compute field: %s', (template, expected) => {
    expect(compute(template)).toBe(expected);
  });

  test('keeps the stored time in a preview path', () => {
    expect(
      fillTemplate("{{fields.start | date('YYYY-MM-DD')}}", {
        type: 'preview_path',
        entryFilePath: 'content/posts/hi.md',
        collection: getPosts(),
        content: VALUES,
        locale: '_default',
        currentSlug: 'hi',
      }),
    ).toBe('2027-03-01');
  });
});
