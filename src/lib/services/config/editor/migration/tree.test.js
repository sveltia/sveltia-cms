import { describe, expect, test } from 'vitest';

import {
  getChildNodes,
  getFieldNodes,
  getListNodes,
  getShape,
  getSingleNodes,
  getTypeNodes,
} from './tree';

/**
 * Get the names of some nodes.
 * @param {{ name: string }[]} nodes Nodes.
 * @returns {string[]} Names.
 */
const names = (nodes) => nodes.map(({ name }) => name);

describe('getListNodes()', () => {
  test('skips what isn’t a named field', () => {
    expect(getListNodes({}, undefined)).toEqual([]);
    expect(
      names(
        getListNodes({}, ['a', { widget: 'x' }, { name: '' }, { include: 'no' }, { name: 'a' }]),
      ),
    ).toEqual(['a']);
  });

  test('gives an SEO field’s included items a type', () => {
    const config = { fieldsets: { a: [{ name: 'x' }] } };
    const [node] = getListNodes(config, [{ include: 'a' }], { holder: { widget: 'seo' } });

    expect(node.item).toEqual({ name: 'x', widget: 'string' });
    expect(node.raw).toBe(config.fieldsets.a[0]);
  });

  test('stops a fieldset including itself without a max_depth', () => {
    const config = {
      fieldsets: { a: [{ name: 'x', widget: 'object', fields: [{ include: 'a' }] }] },
    };

    const [x] = getListNodes(config, [{ include: 'a' }]);

    expect(getChildNodes(config, x)).toEqual([]);
  });

  test('counts the includes of a loop with a max_depth', () => {
    const config = {
      fieldsets: {
        a: [{ name: 'x' }, { include: 'b' }],
        b: [{ name: 'y' }, { include: 'a', max_depth: 3 }],
      },
    };

    expect(names(getListNodes(config, [{ include: 'a' }]))).toEqual(['x', 'y', 'x', 'y', 'x', 'y']);
  });

  test('has a limit for an include without a max_depth', () => {
    const config = {
      fieldsets: {
        a: [{ name: 'x' }, { include: 'b' }],
        b: [{ include: 'a', max_depth: 10 }],
      },
    };

    expect(getListNodes(config, [{ include: 'b' }])).toHaveLength(10);
  });
});

describe('getFieldNodes()', () => {
  test('reads fields, field groups and the fields of an SEO field', () => {
    expect(getFieldNodes({}, {})).toEqual([]);
    expect(names(getFieldNodes({}, { field_groups: [null, { fields: [{ name: 'a' }] }] }))).toEqual(
      ['a'],
    );
    expect(
      names(
        getFieldNodes(
          {},
          { widget: 'seo', fields: [{ name: 'title' }, { name: 'b', widget: 'string' }] },
        ),
      ),
    ).toEqual(['b']);
  });
});

describe('getShape()', () => {
  test('tells how a value is stored', () => {
    /**
     * Get the shape of a field.
     * @param {any} item Field.
     * @param {boolean} [isType] Whether it’s a variable type.
     * @returns {string} Shape.
     */
    const shape = (item, isType = false) => getShape(/** @type {any} */ ({ item, isType }));

    expect(shape({}, true)).toBe('object');
    expect(shape({})).toBe('leaf');
    expect(shape({ widget: 'list' })).toBe('list:simple');
    expect(shape({ widget: 'list', field: {} })).toBe('list:field');
    expect(shape({ widget: 'list', fields: [] })).toBe('list:fields');
    expect(shape({ widget: 'list', field_groups: [] })).toBe('list:fields');
    expect(shape({ widget: 'list', types: [] })).toBe('list:types');
    expect(shape({ widget: 'object' })).toBe('object');
    expect(shape({ widget: 'object', types: [] })).toBe('types');
    expect(shape({ widget: 'seo', types: [] })).toBe('object');
  });
});

describe('getChildNodes()', () => {
  test('returns the subfields, single subfield or types', () => {
    const [list, types, leaf] = getListNodes({}, [
      { name: 'a', widget: 'list', field: { name: 'b' } },
      { name: 'c', widget: 'object', types: [{ name: 'd' }] },
      { name: 'e' },
    ]);

    expect(names(getChildNodes({}, list))).toEqual(['b']);
    expect(names(getSingleNodes({}, list))).toEqual(['b']);
    expect(names(getChildNodes({}, types))).toEqual(['d']);
    expect(getTypeNodes({}, types)[0].isType).toBe(true);
    expect(getChildNodes({}, leaf)).toEqual([]);
  });
});
