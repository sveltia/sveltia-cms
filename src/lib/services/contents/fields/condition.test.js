import { describe, expect, test } from 'vitest';

import { cmsConfig } from '$lib/services/config';

import { getFieldNodes, isKeyPathHidden, removeHiddenValues } from './condition';

/**
 * Make a condition context for the given fields and values.
 * @param {any[]} fields Fields.
 * @param {Record<string, any>} values Values.
 * @param {Record<string, any>} [props] Other properties.
 * @returns {any} Context.
 */
const context = (fields, values, props = {}) => ({
  fields,
  /**
   * Read the values.
   * @returns {Record<string, any>} Values.
   */
  read: () => values,
  ...props,
});

/**
 * Check whether a key path is hidden.
 * @param {any[]} fields Fields.
 * @param {Record<string, any>} values Values.
 * @param {string} keyPath Key path.
 * @returns {boolean} Result.
 */
const hidden = (fields, values, keyPath) => isKeyPathHidden(context(fields, values), keyPath);
const display = { name: 'display', widget: 'select', options: ['grid', 'flex', 'stack'] };

describe('isKeyPathHidden', () => {
  test('shows a field without a condition, or without a field at all', () => {
    expect(hidden([display], {}, 'display')).toBe(false);
    expect(hidden([display], {}, 'nope')).toBe(false);
  });

  test('evaluates every operator against a sibling', () => {
    /**
     * Check whether a field with the given rule is shown for a value.
     * @param {any} rule Operators of the rule.
     * @param {any} value Value of the target.
     * @returns {boolean} Result.
     */
    const run = (rule, value) =>
      !hidden(
        [display, { name: 'x', condition: { field: 'display', ...rule } }],
        value === undefined ? {} : { display: value },
        'x',
      );

    expect(run({ eq: 'grid' }, 'grid')).toBe(true);
    expect(run({ eq: 'grid' }, 'flex')).toBe(false);
    expect(run({ eq: false }, false)).toBe(true);
    expect(run({ eq: false }, true)).toBe(false);
    expect(run({ eq: false }, undefined)).toBe(false);
    expect(run({ ne: 'grid' }, undefined)).toBe(true);
    expect(run({ in: ['grid', 'flex'] }, 'flex')).toBe(true);
    expect(run({ not_in: ['grid'] }, 'grid')).toBe(false);
    expect(run({ gt: 1, lt: 3 }, 2)).toBe(true);
    expect(run({ gte: 3 }, 2)).toBe(false);
    expect(run({ lte: 2 }, 2)).toBe(true);
    expect(run({ empty: false }, 'a')).toBe(true);
    expect(run({ empty: false }, '')).toBe(false);
    expect(run({ pattern: '^gr' }, 'grid')).toBe(true);
    expect(run({ value: 'grid' }, 'grid')).toBe(true);
    expect(run({ value: ['flex'] }, 'grid')).toBe(false);
    // Both the operator and the alias have to match
    expect(run({ ne: 'flex', value: 'grid' }, 'grid')).toBe(true);
  });

  test('takes a Boolean field without a value as off, as the editor shows it', () => {
    const on = { name: 'on', widget: 'boolean' };
    const x = { name: 'x', condition: { field: 'on', eq: false } };

    expect(hidden([on, x], {}, 'x')).toBe(false);
    expect(hidden([on, x], { on: null }, 'x')).toBe(false);
    expect(hidden([on, x], { on: true }, 'x')).toBe(true);

    const nested = [
      { name: 'seo', widget: 'object', fields: [on, { name: 'title' }] },
      { name: 'x', condition: { field: 'seo.on', eq: false } },
    ];

    expect(hidden(nested, { 'seo.title': '' }, 'x')).toBe(false);
    expect(hidden(nested, { seo: {} }, 'x')).toBe(false);
    // The object isn’t there
    expect(hidden(nested, { seo: null }, 'x')).toBe(true);
    expect(hidden(nested, {}, 'x')).toBe(true);
  });

  test('takes a Boolean field left unset as having no value', () => {
    cmsConfig.current = /** @type {any} */ ({ output: { unset_optional_fields: true } });

    try {
      const x = { name: 'x', condition: { field: 'on', eq: false } };

      expect(hidden([{ name: 'on', widget: 'boolean', required: false }, x], {}, 'x')).toBe(true);
      expect(hidden([{ name: 'on', widget: 'boolean' }, x], {}, 'x')).toBe(false);
    } finally {
      cmsConfig.current = undefined;
    }
  });

  test('combines rules with `all` and `any`', () => {
    const rules = [
      { field: 'a', eq: 1 },
      { field: 'b', eq: 1 },
    ];

    const fields = [
      { name: 'a' },
      { name: 'b' },
      { name: 'x', condition: { all: rules } },
      { name: 'y', condition: { any: rules } },
    ];

    expect(hidden(fields, { a: 1, b: 0 }, 'x')).toBe(true);
    expect(hidden(fields, { a: 1, b: 0 }, 'y')).toBe(false);
    expect(hidden(fields, { a: 0, b: 0 }, 'y')).toBe(true);
  });

  test('shows a field with a badly formed condition or an unresolved reference', () => {
    expect(hidden([{ name: 'x', condition: [] }], {}, 'x')).toBe(false);
    expect(hidden([{ name: 'x', condition: { field: 'nope', eq: 1 } }], {}, 'x')).toBe(false);
    expect(
      hidden([{ name: 'a' }, { name: 'x', condition: { field: 'a.b', eq: 1 } }], {}, 'x'),
    ).toBe(false);
    expect(
      hidden(
        [
          { name: 'a', widget: 'object', fields: [] },
          { name: 'x', condition: { field: 'a.b', eq: 1 } },
        ],
        {},
        'x',
      ),
    ).toBe(false);
  });

  test('hides the fields below a hidden one, and counts it as having no value', () => {
    const fields = [
      display,
      { name: 'a', condition: { field: 'display', eq: 'grid' } },
      { name: 'b', condition: { field: 'a', empty: false } },
      {
        name: 'o',
        widget: 'object',
        condition: { field: 'display', eq: 'grid' },
        fields: [{ name: 'c' }],
      },
      { name: 'd', condition: { field: 'o.c', eq: 'yes' } },
    ];

    const values = { display: 'flex', a: 'x', 'o.c': 'yes' };

    expect(hidden(fields, values, 'b')).toBe(true);
    expect(hidden(fields, values, 'o.c')).toBe(true);
    expect(hidden(fields, values, 'd')).toBe(true);
    expect(hidden(fields, { ...values, display: 'grid' }, 'b')).toBe(false);
    expect(hidden(fields, { ...values, display: 'grid' }, 'd')).toBe(false);
  });

  test('shows the fields in a cycle', () => {
    const fields = [
      { name: 'a', condition: { field: 'b', eq: 1 } },
      { name: 'b', condition: { field: 'a', eq: 1 } },
      { name: 'self', condition: { field: 'self', eq: 1 } },
      { name: 'm', condition: { field: 'n', eq: 1 } },
      { name: 'n', condition: { field: 'm', ne: 1 } },
      { name: 'o', widget: 'object', condition: { field: 'o.p', eq: 1 }, fields: [{ name: 'p' }] },
    ];

    expect(hidden(fields, { a: 1, b: 1 }, 'a')).toBe(false);
    expect(hidden(fields, {}, 'self')).toBe(false);
    expect(hidden(fields, {}, 'o')).toBe(false);
  });

  test('looks a name up among the siblings, then outwards', () => {
    const fields = [
      { name: 'type' },
      {
        name: 'items',
        widget: 'list',
        fields: [
          { name: 'kind' },
          { name: 'own', condition: { field: 'kind', eq: 'a' } },
          { name: 'outer', condition: { field: 'type', eq: 'a' } },
          {
            name: 'sub',
            widget: 'list',
            fields: [{ name: 'deep', condition: { field: 'kind', eq: 'a' } }],
          },
        ],
      },
      {
        name: 'obj',
        widget: 'object',
        fields: [{ name: 'select' }, { name: 'x', condition: { field: 'obj.select', eq: 'a' } }],
      },
    ];

    const values = {
      type: 'b',
      'items.0.kind': 'a',
      'items.1.kind': 'b',
      'obj.select': 'a',
    };

    expect(hidden(fields, values, 'items.0.own')).toBe(false);
    expect(hidden(fields, values, 'items.1.own')).toBe(true);
    expect(hidden(fields, values, 'items.0.outer')).toBe(true);
    expect(hidden(fields, values, 'items.0.sub.0.deep')).toBe(false);
    expect(hidden(fields, values, 'items.1.sub.0.deep')).toBe(true);
    expect(hidden(fields, values, 'obj.x')).toBe(false);
  });

  test('resolves variable types, including a custom type key', () => {
    const fields = [
      {
        name: 'blocks',
        widget: 'list',
        typeKey: 'kind',
        types: [
          {
            name: 'image',
            fields: [{ name: 'src' }, { name: 'alt', condition: { field: 'src', empty: false } }],
          },
          { name: 'text', fields: [{ name: 'body' }] },
        ],
      },
      {
        name: 'hero',
        widget: 'object',
        types: [
          { name: 'big', fields: [{ name: 'x' }] },
          { name: 'small', fields: [{ name: 'y' }] },
        ],
      },
      { name: 'z', condition: { field: 'hero.x', eq: 1 } },
      { name: 'w', condition: { field: 'hero.x', empty: true } },
      { name: 'v', condition: { field: 'hero.nope', eq: 1 } },
    ];

    const values = {
      'blocks.0.kind': 'image',
      'blocks.0.src': '',
      'blocks.1.kind': 'text',
      'hero.type': 'small',
    };

    expect(hidden(fields, values, 'blocks.0.alt')).toBe(true);
    expect(hidden(fields, { ...values, 'blocks.0.src': 'a.png' }, 'blocks.0.alt')).toBe(false);
    // A field the item’s type doesn’t have
    expect(hidden(fields, values, 'blocks.1.alt')).toBe(false);
    expect(hidden(fields, values, 'z')).toBe(true);
    expect(hidden(fields, values, 'w')).toBe(false);
    expect(hidden(fields, {}, 'z')).toBe(true);
    expect(hidden(fields, values, 'v')).toBe(false);
  });

  test('handles a list with a single subfield', () => {
    const fields = [
      { name: 'on', widget: 'boolean' },
      {
        name: 'tags',
        widget: 'list',
        field: { name: 'tag', condition: { field: 'on', eq: true } },
      },
      {
        name: 'self',
        widget: 'list',
        field: { name: 'item', condition: { field: 'item', eq: 'a' } },
      },
    ];

    expect(hidden(fields, { on: false }, 'tags.0')).toBe(true);
    expect(hidden(fields, { on: true }, 'tags.0')).toBe(false);
    expect(hidden(fields, { 'self.0': 'b' }, 'self.0')).toBe(false);
  });

  test('reads a list, an object or a multi-value field as a whole', () => {
    const fields = [
      { name: 'tags', widget: 'select', multiple: true },
      { name: 'items', widget: 'list', fields: [{ name: 'a' }] },
      { name: 'empty', condition: { field: 'tags', empty: true } },
      { name: 'has', condition: { field: 'tags', eq: 'b' } },
      { name: 'list', condition: { field: 'items', empty: false } },
    ];

    expect(hidden(fields, { tags: [] }, 'empty')).toBe(false);
    expect(hidden(fields, {}, 'empty')).toBe(false);
    expect(hidden(fields, { 'tags.0': 'a', 'tags.1': 'b' }, 'has')).toBe(false);
    expect(hidden(fields, { tags: [], 'tags.0': 'a' }, 'has')).toBe(true);
    expect(hidden(fields, { items: [] }, 'list')).toBe(true);
    expect(hidden(fields, { 'items.0': {} }, 'list')).toBe(true);
    expect(hidden(fields, { 'items.0.a': 'x', 'items.0.__sc_id': 'y' }, 'list')).toBe(false);
    expect(hidden(fields, {}, 'list')).toBe(true);
  });

  test('leaves the hidden subfields of an object out of its value', () => {
    const fields = [
      { name: 'flag' },
      {
        name: 'o',
        widget: 'object',
        fields: [{ name: 'a', condition: { field: 'flag', eq: 'on' } }],
      },
      { name: 'x', condition: { field: 'o', empty: false } },
    ];

    expect(hidden(fields, { flag: 'off', 'o.a': 'v' }, 'x')).toBe(true);
    expect(hidden(fields, { flag: 'on', 'o.a': 'v' }, 'x')).toBe(false);
  });

  test('compares a DateTime value, including the current time', () => {
    const fields = [
      { name: 'date', widget: 'datetime', format: 'YYYY-MM-DD' },
      { name: 'past', condition: { field: 'date', lt: '{{today}}' } },
      { name: 'after', condition: { field: 'date', gt: '2020-01-01' } },
    ];

    const ctx = context(fields, { date: '2000-01-01' }, { locale: '_default' });

    expect(isKeyPathHidden(ctx, 'past')).toBe(false);
    expect(isKeyPathHidden(ctx, 'past')).toBe(false);
    expect(isKeyPathHidden(ctx, 'after')).toBe(true);
    expect(isKeyPathHidden(ctx, 'after')).toBe(true);
  });

  test('reads a shared field from the default locale', () => {
    const fields = [display, { name: 'x', condition: { field: 'display', eq: 'grid' } }];

    const ctx = context(
      fields,
      {},
      {
        shared: {
          /**
           * Check whether the field is shared.
           * @param {string} k Key path.
           * @returns {boolean} Result.
           */
          isShared: (k) => k === 'display',
          /**
           * Read the default locale.
           * @returns {Record<string, any>} Values.
           */
          read: () => ({ display: 'grid' }),
        },
      },
    );

    expect(isKeyPathHidden(ctx, 'x')).toBe(false);
  });

  test('uses the cache given', () => {
    const fields = [display, { name: 'x', condition: { field: 'display', eq: 'grid' } }];
    const cache = new Map();
    const ctx = context(fields, { display: 'grid' }, { cache });

    expect(isKeyPathHidden(ctx, 'x')).toBe(false);
    expect(cache.get('x')).toBe(true);
    expect(isKeyPathHidden(ctx, 'x')).toBe(false);
  });
});

describe('getFieldNodes', () => {
  test('stops where a key path can’t be followed', () => {
    const fields = [
      { name: 'tags', widget: 'list' },
      { name: 'kv', widget: 'keyvalue' },
      { name: 'o', widget: 'object', types: [] },
    ];

    expect(getFieldNodes(context(fields, {}), 'tags.0')).toHaveLength(1);
    expect(getFieldNodes(context(fields, {}), 'kv.a')).toHaveLength(1);
    expect(getFieldNodes(context(fields, {}), 'o.a')).toHaveLength(1);
  });
});

describe('removeHiddenValues', () => {
  const on = { name: 'on', widget: 'boolean' };
  const condition = { field: 'on', eq: true };

  test('returns the given content if nothing is hidden or has a condition', () => {
    const content = { a: 1 };

    expect(removeHiddenValues({ content, fields: [{ name: 'a' }] })).toBe(content);
    expect(removeHiddenValues({ content, fields: [{ name: 'a' }, { name: 'b', condition }] })).toBe(
      content,
    );
  });

  test('leaves out hidden values without changing the content', () => {
    const fields = [
      on,
      { name: 'a', condition },
      { name: 'o', widget: 'object', condition, fields: [{ name: 'b' }] },
    ];

    const content = { on: false, a: 'x', 'o.b': 'y' };

    expect(removeHiddenValues({ content, fields })).toEqual({ on: false });
    expect(content).toEqual({ on: false, a: 'x', 'o.b': 'y' });
  });

  test('keeps an object or list item left with nothing', () => {
    const fields = [
      on,
      { name: 'o', widget: 'object', fields: [{ name: 'a', condition }] },
      {
        name: 'items',
        widget: 'list',
        fields: [{ name: 'a', condition }],
      },
    ];

    expect(
      removeHiddenValues({
        content: { on: false, 'o.a': 'x', 'items.0.a': 'y', 'items.1.a': 'z' },
        fields,
      }),
    ).toEqual({ on: false, o: {}, 'items.0': {}, 'items.1': {} });
  });

  test('keeps the items of a list with a single subfield', () => {
    const fields = [
      on,
      { name: 'tags', widget: 'list', field: { name: 'tag', condition } },
      { name: 'lists', widget: 'list', field: { name: 'l', widget: 'list', condition } },
      {
        name: 'objects',
        widget: 'list',
        field: { name: 'o', widget: 'object', condition, fields: [{ name: 'a' }] },
      },
      {
        name: 'blank',
        widget: 'list',
        field: { name: 'o', widget: 'object', condition, fields: [] },
      },
      { name: 'empty', widget: 'list', field: { name: 'l', widget: 'list', condition } },
    ];

    expect(
      removeHiddenValues({
        content: {
          on: false,
          'tags.0': 'x',
          'lists.0.0': 'y',
          'objects.0.a': 'z',
          'blank.0': {},
          'empty.0': [],
        },
        fields,
      }),
    ).toEqual({
      on: false,
      'tags.0': null,
      'lists.0': [],
      'objects.0': {},
      'blank.0': {},
      'empty.0': [],
    });
  });
});
