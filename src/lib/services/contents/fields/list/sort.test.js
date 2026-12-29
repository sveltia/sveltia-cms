import { describe, expect, test } from 'vitest';

import { getSortedOrder } from './sort';

/**
 * @import { ListField } from '$lib/types/public';
 */

/**
 * Sort the items with the given List field configuration.
 * @param {Record<string, any>} config Configuration.
 * @param {any[]} items Items.
 * @param {string} [locale] Locale.
 * @returns {any[]} Items in the new order.
 */
const sort = (config, items, locale = 'en') => {
  const order = getSortedOrder({
    fieldConfig: /** @type {ListField} */ ({ name: 'list', widget: 'list', ...config }),
    items,
    locale,
  });

  return order ? order.map((index) => items[index]) : items;
};

const ascending = { sort_by: {} };
const descending = { sort_by: { direction: 'descending' } };

describe('getSortedOrder', () => {
  test('returns nothing without the option, or with fewer than two items', () => {
    const config = /** @type {any} */ ({ name: 'list', widget: 'list' });

    expect(
      getSortedOrder({ fieldConfig: config, items: ['b', 'a'], locale: 'en' }),
    ).toBeUndefined();
    expect(
      getSortedOrder({ fieldConfig: { ...config, sort_by: {} }, items: ['a'], locale: 'en' }),
    ).toBeUndefined();
  });

  test('returns the current indexes in the new order, or nothing if in order', () => {
    const config = /** @type {any} */ ({ name: 'list', widget: 'list', sort_by: {} });

    expect(getSortedOrder({ fieldConfig: config, items: ['c', 'a', 'b'], locale: 'en' })).toEqual([
      1, 2, 0,
    ]);
    expect(
      getSortedOrder({ fieldConfig: config, items: ['a', 'b', 'c'], locale: 'en' }),
    ).toBeUndefined();
  });

  test('sorts a simple list in natural order, ignoring case and accents', () => {
    expect(sort(ascending, ['item10', 'item2', 'Item1'])).toEqual(['Item1', 'item2', 'item10']);
    expect(sort(descending, ['item2', 'item10', 'Item1'])).toEqual(['item10', 'item2', 'Item1']);
    // Same base letters are ties, which keep their order in both directions
    expect(sort(ascending, ['b', 'é', 'E', 'e'])).toEqual(['b', 'é', 'E', 'e']);
    expect(sort(descending, ['é', 'E', 'e', 'b'])).toEqual(['é', 'E', 'e', 'b']);
  });

  test('puts empty and missing values last in both directions', () => {
    const items = ['', 'b', undefined, 'a', null, '  '];

    expect(sort(ascending, items)).toEqual(['a', 'b', '', undefined, null, '  ']);
    expect(sort(descending, items)).toEqual(['b', 'a', '', undefined, null, '  ']);
  });

  test('compares numbers and booleans by value, before text', () => {
    expect(sort(ascending, [10, -5, 'x', -10, 1.5, 1.25, true])).toEqual([
      -10,
      -5,
      true,
      1.25,
      1.5,
      10,
      'x',
    ]);
    expect(sort(descending, ['x', 2, 3])).toEqual(['x', 3, 2]);
    expect(sort(ascending, [Number.NaN, 1])).toEqual([1, Number.NaN]);
    expect(sort(ascending, [{}, 'a'])).toEqual(['a', {}]);
  });

  test('reads a Number field stored as a string as a number', () => {
    const config = { sort_by: {}, field: { name: 'n', widget: 'number' } };

    expect(sort(config, ['-5', '-10', '1.5', 'oops', '1.25'])).toEqual([
      '-10',
      '-5',
      '1.25',
      '1.5',
      'oops',
    ]);
    expect(sort(config, [{}, 1])).toEqual([1, {}]);
  });

  test('compares dates by the date the value means', () => {
    const config = {
      sort_by: { field: 'date' },
      fields: [{ name: 'date', widget: 'datetime', format: 'DD/MM/YYYY' }],
    };

    const items = [{ date: '01/02/2026' }, { date: 'oops' }, { date: '15/01/2026' }, {}];

    expect(sort(config, items)).toEqual([items[2], items[0], items[1], items[3]]);
    expect(sort({ ...config, sort_by: { field: 'date', direction: 'descending' } }, items)).toEqual(
      [items[0], items[2], items[1], items[3]],
    );
  });

  test('sorts by the date of a DateTime field with the `fields` option', () => {
    const config = {
      sort_by: { field: 'when' },
      fields: [
        {
          name: 'when',
          widget: 'object',
          _dateTimeFields: true,
          fields: [{ name: 'datetime', widget: 'datetime', _dateTimeProperty: 'datetime' }],
        },
      ],
    };

    const items = [{ when: { datetime: '2026-02-01T00:00' } }, {}, { when: { datetime: '2025' } }];

    expect(sort(config, items)).toEqual([items[2], items[0], items[1]]);
  });

  test('compares dates in the time zone stored next to them', () => {
    const config = {
      sort_by: { field: 'when' },
      fields: [
        {
          name: 'when',
          widget: 'object',
          _dateTimeFields: true,
          fields: [
            {
              name: 'datetime',
              widget: 'datetime',
              _dateTimeProperty: 'datetime',
              _timeZoneName: 'timezone',
            },
            { name: 'timezone', _dateTimeProperty: 'timezone' },
          ],
        },
      ],
    };

    const items = [
      { when: { datetime: '2026-02-01T10:00', timezone: 'America/New_York' } },
      { when: { datetime: '2026-02-01T11:00', timezone: 'Asia/Tokyo' } },
    ];

    expect(sort(config, items)).toEqual([items[1], items[0]]);
    expect(sort({ ...config, sort_by: { field: 'when.datetime' } }, items)).toEqual([
      items[1],
      items[0],
    ]);
  });

  test('sorts by a path with a wildcard or an explicit variable type', () => {
    const config = {
      fields: [
        {
          name: 'author',
          widget: 'object',
          types: [{ name: 'person', fields: [{ name: 'name' }] }],
        },
      ],
    };

    const items = ['b', 'a'].map((name) => ({ author: { type: 'person', name } }));

    ['author<person>.name', '*.author.name'].forEach((field) => {
      expect(sort({ ...config, sort_by: { field } }, items)).toEqual([items[1], items[0]]);
    });
  });

  test('sorts by a nested path, with or without the `fields.` prefix', () => {
    const config = {
      fields: [{ name: 'author', widget: 'object', fields: [{ name: 'name' }] }],
    };

    const items = [{ author: { name: 'b' } }, { author: null }, { author: { name: 'a' } }];
    const sorted = [items[2], items[0], items[1]];

    expect(sort({ ...config, sort_by: { field: 'author.name' } }, items)).toEqual(sorted);
    expect(sort({ ...config, sort_by: { field: 'fields.author.name' } }, items)).toEqual(sorted);
  });

  test('sorts by a list item on the way, and by a key of a value', () => {
    const config = {
      sort_by: { field: 'books.0.title' },
      fields: [{ name: 'books', widget: 'list', fields: [{ name: 'title' }] }],
    };

    const items = [{ books: [{ title: 'b' }] }, { books: [] }, { books: [{ title: 'a' }] }];

    expect(sort(config, items)).toEqual([items[2], items[0], items[1]]);

    // Nothing is known about the key of a KeyValue field, so the value is compared as it is
    const keyValue = {
      sort_by: { field: 'meta.rank' },
      fields: [{ name: 'meta', widget: 'keyvalue' }],
    };

    const entries = [{ meta: { rank: 'b' } }, { meta: { rank: 'a' } }];

    expect(sort(keyValue, entries)).toEqual([entries[1], entries[0]]);
  });

  test('treats an item whose variable type lacks the field as having no value', () => {
    const config = {
      sort_by: { field: 'title' },
      types: [
        { name: 'a', fields: [{ name: 'title' }] },
        { name: 'b', fields: [{ name: 'body' }] },
      ],
    };

    const items = [
      { type: 'b', body: 'x' },
      { type: 'a', title: 'z' },
      { type: 'a', title: 'y' },
      { type: 'unknown' },
    ];

    expect(sort(config, items)).toEqual([items[2], items[1], items[0], items[3]]);
  });

  test('sorts by the variable type, and by a nested variable type', () => {
    const config = {
      sort_by: { field: 'kind' },
      typeKey: 'kind',
      types: [{ name: 'b' }, { name: 'a' }],
    };

    expect(sort(config, [{ kind: 'b' }, { kind: 'a' }])).toEqual([{ kind: 'a' }, { kind: 'b' }]);

    const nested = {
      sort_by: { field: 'block.n' },
      fields: [
        {
          name: 'block',
          widget: 'object',
          types: [{ name: 't', fields: [{ name: 'n', widget: 'number' }] }],
        },
      ],
    };

    const items = [{ block: { type: 't', n: '10' } }, { block: { type: 't', n: '9' } }];

    expect(sort(nested, items)).toEqual([items[1], items[0]]);
  });

  test('sorts a list with a single `field` by its items', () => {
    const config = { sort_by: {}, field: { name: 'name' } };

    expect(sort(config, ['b', 'a'])).toEqual(['a', 'b']);
  });

  test('keeps the order of items in holes of a sparse list', () => {
    // eslint-disable-next-line no-sparse-arrays
    expect(sort(ascending, [, 'b', 'a'])).toEqual(['a', 'b', undefined]);
  });

  test('compares text in the content locale, with a fixed fallback', () => {
    // Swedish sorts `ö` after `z`, while English and German sort it next to `o`
    expect(sort(ascending, ['ö', 'z'], 'sv')).toEqual(['z', 'ö']);
    expect(sort(ascending, ['z', 'ö'], 'de')).toEqual(['ö', 'z']);
    expect(sort(ascending, ['z', 'ö'], '_default')).toEqual(['ö', 'z']);
    expect(sort(ascending, ['z', 'ö'], 'xx')).toEqual(['ö', 'z']);
  });

  test('changes nothing when run again, in either direction', () => {
    const items = ['b', '', 'B', 'a', 'item2', 'item02', 'a', undefined];

    [ascending, descending].forEach((config) => {
      const sorted = sort(config, items);

      expect(
        getSortedOrder({
          fieldConfig: /** @type {any} */ ({ name: 'list', widget: 'list', ...config }),
          items: sorted,
          locale: 'en',
        }),
      ).toBeUndefined();
    });
  });
});
