import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

import { cmsConfig } from '$lib/services/config';
import { loadTomlLibraryFor, tomlLibrary } from '$lib/services/contents/file/toml';

import { getFillValue } from './fill';

vi.mock('$lib/services/config', async (importOriginal) => ({
  ...(await importOriginal()),
  cmsConfig: { current: undefined },
}));

const mockConfig = /** @type {{ current: any }} */ (cmsConfig);

/**
 * Get the value a field is filled with.
 * @param {any} field Field.
 * @param {object} [options] Options.
 * @returns {any} Result.
 */
const fill = (field, options = {}) =>
  getFillValue({
    field,
    locale: '_default',
    defaultLocale: '_default',
    isToml: false,
    ...options,
  });

beforeAll(async () => {
  await loadTomlLibraryFor('toml');
});

beforeEach(() => {
  mockConfig.current = undefined;
});

describe('getFillValue()', () => {
  test('gives a static default', () => {
    expect(fill({ name: 'a', widget: 'string', default: 'x' })).toEqual({ value: 'x' });
    expect(fill({ name: 'a', widget: 'boolean', default: true })).toEqual({ value: true });
    expect(fill({ name: 'a', widget: 'list', default: ['b'] })).toEqual({ value: ['b'] });
  });

  test('gives nothing to a locale other than the default unless translated', () => {
    const field = { name: 'a', widget: 'string', default: 'x' };
    const options = { locale: 'fr', defaultLocale: 'en' };

    expect(fill(field, options)).toBeUndefined();
    expect(fill({ ...field, i18n: true }, options)).toEqual({ value: 'x' });
  });

  test('leaves out empty optional values if configured', () => {
    const field = { name: 'a', widget: 'string', default: '', required: false };

    expect(fill(field)).toEqual({ value: '' });
    mockConfig.current = { output: { omit_empty_optional_fields: true } };
    expect(fill(field)).toBeUndefined();
    expect(fill({ ...field, required: true })).toEqual({ value: '' });
    mockConfig.current = undefined;
    expect(fill({ ...field, _omitEmpty: true })).toBeUndefined();
  });

  test('keeps an object in the order of its subfields', () => {
    const fields = [
      { name: 'a', widget: 'string' },
      { name: 'b', widget: 'string' },
      { name: 'c', widget: 'string', required: false, default: '' },
    ];

    mockConfig.current = { output: { omit_empty_optional_fields: true } };

    const result = fill({
      name: 'o',
      widget: 'object',
      fields,
      default: { extra: 1, b: 'B', a: 'A' },
    });

    expect(Object.entries(result?.value)).toEqual([
      ['a', 'A'],
      ['b', 'B'],
      ['extra', 1],
    ]);
  });

  test('handles variable types', () => {
    const types = [{ name: 't', fields: [{ name: 'a', widget: 'string' }] }];
    const field = { name: 'o', widget: 'object', types };

    expect(fill({ ...field, default: { a: 'A', type: 't' } })).toEqual({
      value: { type: 't', a: 'A' },
    });
    expect(Object.keys(fill({ ...field, default: { x: 1 } })?.value)).toEqual(['x']);
  });

  test('shapes the items of a list', () => {
    expect(
      fill({
        name: 'l',
        widget: 'list',
        fields: [{ name: 'a', widget: 'string' }],
        default: [{ a: '1' }],
      }),
    ).toEqual({ value: [{ a: '1' }] });
    expect(
      fill({
        name: 'l',
        widget: 'list',
        field: { name: 'a', widget: 'string', required: false },
        default: ['', 'b'],
      }),
    ).toEqual({ value: ['', 'b'] });
    expect(
      fill(
        {
          name: 'l',
          widget: 'list',
          field: { name: 'd', widget: 'datetime' },
          default: [''],
        },
        { isToml: true },
      ),
    ).toEqual({ value: [''] });
  });

  test('saves a keyed list as a map', () => {
    const result = fill({
      name: 'l',
      widget: 'list',
      map_key_field: 'key',
      fields: [
        { name: 'key', widget: 'string' },
        { name: 'v', widget: 'string' },
      ],
      default: [{ key: 'k', v: '1' }],
    });

    expect(result?.value).toEqual({ k: { v: '1' } });
  });

  test('writes TOML dates and leaves out nulls', () => {
    const field = { name: 'd', widget: 'datetime', default: '2024-01-01T10:00:00Z' };

    expect(fill(field, { isToml: true })?.value).toBeInstanceOf(tomlLibrary.get().TomlDate);
    expect(fill({ ...field, default: 'TBD' }, { isToml: true })).toEqual({ value: 'TBD' });
    expect(fill({ ...field, default: '' }, { isToml: true })).toBeUndefined();
    expect(fill({ ...field, format: 'YYYY', default: '2024' }, { isToml: true })).toEqual({
      value: '2024',
    });

    const fields = [{ name: 'a', widget: 'number' }];

    expect(
      fill(
        { name: 'o', widget: 'object', fields, default: { a: null, b: [null, 1] } },
        {
          isToml: true,
        },
      ),
    ).toEqual({ value: { b: [1] } });
    expect(
      fill({ name: 'n', widget: 'object', fields, required: false }, { isToml: true }),
    ).toBeUndefined();
    expect(fill({ name: 'n', widget: 'object', fields, required: false })).toEqual({
      value: null,
    });
  });

  test('returns an object without subfields as is', () => {
    expect(fill({ name: 'o', widget: 'object', default: { a: 1 } })).toEqual({ value: { a: 1 } });
  });
});
