import { describe, expect, test, vi } from 'vitest';

import { replaceFields } from './field-lists';

describe('replaceFields()', () => {
  /**
   * Replace a `foo` field with an Object field holding a `bar` field, and a `bar` field with a
   * String field.
   * @param {Record<string, any>} field Field.
   * @returns {Record<string, any>} Field.
   */
  const replace = (field) => {
    if (field.widget === 'foo') {
      return { name: field.name, widget: 'object', fields: [{ name: 'sub', widget: 'bar' }] };
    }

    return field.widget === 'bar' ? { ...field, widget: 'string' } : field;
  };

  const replaced = { name: 'a', widget: 'object', fields: [{ name: 'sub', widget: 'string' }] };

  test('replaces the fields at any depth, including the ones in a replaced field', () => {
    const title = { name: 'title' };

    /** @type {any[]} */
    const fields = [
      null,
      title,
      { name: 'a', widget: 'foo' },
      { name: 'b', widget: 'object', fields: [{ name: 'a', widget: 'foo' }] },
      { name: 'c', widget: 'list', field: { name: 'a', widget: 'foo' } },
      { name: 'd', widget: 'list', types: [null, { fields: [{ name: 'a', widget: 'foo' }] }] },
      // Not a list of subfields
      { name: 'e', widget: 'custom', fields: [{ name: 'a', widget: 'foo' }] },
    ];

    replaceFields(fields, replace);
    expect(fields[1]).toBe(title);
    expect(fields[2]).toEqual(replaced);
    expect(fields[3].fields).toEqual([replaced]);
    expect(fields[4].field).toEqual(replaced);
    expect(fields[5].types[1].fields).toEqual([replaced]);
    expect(fields[6].fields).toEqual([{ name: 'a', widget: 'foo' }]);
    expect(() => replaceFields('title', replace)).not.toThrow();
  });

  test('calls a function with each parent field after its subfields', () => {
    const onParent = vi.fn();

    replaceFields(
      [{ name: 'a', widget: 'list', fields: [{ name: 'b', widget: 'foo' }, { name: 'c' }] }],
      replace,
      (field) => onParent(field.name, field.fields[0].widget),
    );
    expect(onParent.mock.calls).toEqual([
      ['b', 'string'],
      ['a', 'object'],
    ]);
  });
});
