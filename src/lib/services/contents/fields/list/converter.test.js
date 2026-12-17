/* eslint-disable jsdoc/require-jsdoc */

import { describe, expect, test, vi } from 'vitest';

import { createContentConverter } from './converter';

const fields = /** @type {any[]} */ ([
  { name: 'title' },
  { name: 'code', widget: 'custom' },
  { name: 'meta', widget: 'object', fields: [{ name: 'code', widget: 'custom' }] },
  { name: 'codes', widget: 'list', field: { name: 'code', widget: 'custom' } },
]);

/**
 * Check whether a field is converted.
 * @param {any} field Field.
 * @returns {boolean} Result.
 */
const matches = ({ widget }) => widget === 'custom';

describe('createContentConverter()', () => {
  test('converts the values at any depth without changing the content', () => {
    const convert = createContentConverter({ matches, before: (value) => value.toUpperCase() });
    const content = { title: 'a', code: 'b', meta: { code: 'c' }, codes: ['d'] };

    expect(convert(content, fields)).toEqual({
      title: 'a',
      code: 'B',
      meta: { code: 'C' },
      codes: ['D'],
    });
    expect(content).toEqual({ title: 'a', code: 'b', meta: { code: 'c' }, codes: ['d'] });
  });

  test('converts a value before and after its subfields', () => {
    /** @type {string[]} */
    const calls = [];

    const convert = createContentConverter({
      matches: ({ widget }) => widget === 'custom' || widget === 'object',
      before: (value, { name }) => {
        calls.push(`before ${name}`);

        return value;
      },
      after: (value, { name }) => {
        calls.push(`after ${name}`);

        return value;
      },
    });

    convert({ meta: { code: 'a' } }, fields);
    expect(calls).toEqual(['before meta', 'before code', 'after code', 'after meta']);
  });

  test('removes a value converted to `undefined`', () => {
    const convert = createContentConverter({ matches, before: (value) => value || undefined });

    expect(convert({ code: '', meta: { code: '' }, codes: ['', 'a'] }, fields)).toEqual({
      meta: {},
      codes: ['a'],
    });
  });

  test('returns the same content if nothing has changed', () => {
    const before = vi.fn((value) => value);
    const convert = createContentConverter({ matches, before });
    const content = { code: 'a', meta: { code: 'b' }, codes: ['c'] };

    expect(convert(content, fields)).toBe(content);
    expect(before).toHaveBeenCalledTimes(3);
    // Not looked into without a matching field
    expect(convert({ title: 'a' }, [fields[0]])).toEqual({ title: 'a' });
    expect(before).toHaveBeenCalledTimes(3);
    expect(convert(/** @type {any} */ ('text'), fields)).toBe('text');
  });
});
