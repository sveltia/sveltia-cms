// @vitest-environment happy-dom
import { beforeEach, describe, expect, test } from 'vitest';

import { getFieldDisplayValue } from '$lib/services/contents/entry/values';
import { formatSummary as formatObjectSummary } from '$lib/services/contents/fields/object/helpers';
import { formatComponentSummary } from '$lib/services/contents/fields/rich-text/components/summary';
import { createMockEntry, initTestConfig, setEntries } from '$lib/test/config';

const FLAGS_FIELD = {
  name: 'flags',
  widget: 'select',
  multiple: true,
  options: [
    { label: 'No', value: false },
    { label: 'Yes', value: true },
  ],
};

/**
 * Get the display value of a key path in the given values.
 * @param {string} keyPath Key path.
 * @param {Record<string, any>} valueMap Values.
 * @param {Record<string, any>} [options] Other arguments.
 * @returns {string} Display value.
 */
const display = (keyPath, valueMap, options = {}) =>
  getFieldDisplayValue({
    collectionName: 'posts',
    keyPath,
    valueMap,
    locale: '_default',
    ...options,
  });

beforeEach(async () => {
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });

  await initTestConfig({
    collections: /** @type {any} */ ([
      {
        name: 'posts',
        folder: 'content/posts',
        fields: [
          FLAGS_FIELD,
          {
            name: 'batches',
            widget: 'list',
            field: { name: 'batch', widget: 'relation', collection: 'tests', multiple: true },
          },
          { name: 'meta', widget: 'object', fields: [{ name: 'count', widget: 'number' }] },
        ],
      },
      { name: 'tests', folder: 'content/tests', fields: [{ name: 'title', widget: 'string' }] },
    ]),
  });

  setEntries(
    ['one', 'two'].map((slug) =>
      createMockEntry({ slug, folder: 'content/tests', content: { _default: { title: slug } } }),
    ),
  );
});

describe('getFieldDisplayValue() with a real configuration', () => {
  test('applies transformations to the values of a multiple field', () => {
    const transformations = [{ method: 'default', args: { defaultValue: 'none' } }];
    const flags = { 'flags.0': false, 'flags.1': true };

    expect(display('flags', flags, { transformations })).toBe('No, Yes');
    expect(display('flags', flags, { transformations: [{ method: 'upper' }] })).toBe('NO, YES');
    expect(display('flags', {}, { transformations })).toBe('none');
  });

  test('reads the values held by each item of a List field with a multiple subfield', () => {
    const valueMap = { 'batches.0.0': 'one', 'batches.0.1': 'two', 'batches.1.0': 'one' };
    const transformations = [{ method: 'default', args: { defaultValue: 'none' } }];

    expect(display('batches', valueMap)).toBe('one, two, one');
    expect(display('batches', valueMap, { transformations })).toBe('one, two, one');
    expect(display('batches', {}, { transformations })).toBe('none');
  });
});

describe('summaries', () => {
  test('don’t show an empty value as “null”', () => {
    expect(
      formatComponentSummary({
        template: "[{{when | date('YYYY')}}] {{when | upper}} {{when | default('-')}}",
        values: { when: null },
      }),
    ).toBe('[]  -');
  });

  test('apply `ternary` to the stored value in an Object field summary', () => {
    /**
     * Format the summary of the Object field.
     * @param {Record<string, number>} valueMap Values.
     * @returns {string} Summary.
     */
    const summary = (valueMap) =>
      formatObjectSummary({
        collectionName: 'posts',
        locale: '_default',
        keyPath: 'meta',
        valueMap,
        summaryTemplate: "{{count | ternary('some', 'none')}}",
      });

    expect(summary({ 'meta.count': 0 })).toBe('none');
    expect(summary({ 'meta.count': 2 })).toBe('some');
  });

  test('take an empty list as false in `ternary`', () => {
    expect(
      formatComponentSummary({
        template: "{{items | ternary('some', 'none')}}",
        values: { items: [] },
      }),
    ).toBe('none');
  });
});
