import { describe, expect, test } from 'vitest';

import { canFillField, resolveField } from './defaults';
import { getOrigin, markOrigins } from './origins';
import { getFieldNodes } from './tree';

/**
 * Check whether a field can be filled in.
 * @param {Record<string, any>} field Field.
 * @param {Record<string, any>} [config] Configuration.
 * @returns {boolean} Result.
 */
const check = (field, config = {}) =>
  canFillField(config, getFieldNodes(config, { fields: [field] })[0]);

describe('canFillField()', () => {
  test('requires a static default value', () => {
    expect(check({ name: 'a', default: 'x' })).toBe(true);
    expect(check({ name: 'a', default: false, widget: 'boolean' })).toBe(true);
    expect(check({ name: 'a' })).toBe(false);
    expect(check({ name: 'a', default: null })).toBe(false);
    expect(check({ name: 'a', default: '{{now}}' })).toBe(false);
    // A property of an expanded field gets its default as well
    expect(
      check({
        name: 'a',
        widget: 'image',
        fields: ['src', { name: 'alt', default: '{{title}}' }],
        default: '/a.jpg',
      }),
    ).toBe(false);
    expect(check({ name: 'a', widget: 'list', default: ['{{title}}'] })).toBe(false);
  });

  test('leaves out the fields a new entry doesn’t save or generates', () => {
    expect(check({ name: 'a', default: 'x', condition: { field: 'b' } })).toBe(false);
    expect(check({ name: 'a', default: 'x', on_demand: true })).toBe(false);
    expect(check({ name: 'a', default: 'x', widget: 'compute' })).toBe(false);
    expect(check({ name: 'a', default: 'x', widget: 'uuid' })).toBe(false);
    expect(check({ name: 'a', default: 1, widget: 'number', auto_increment: true })).toBe(false);
    expect(check({ name: 'a', default: 'x', widget: 'datetime', auto_now: true })).toBe(false);
  });

  test('leaves out an empty optional value only if it isn’t saved', () => {
    const omit = { output: { omit_empty_optional_fields: true } };

    ['', [], {}].forEach((value) => {
      expect(check({ name: 'a', default: value, required: false }, omit)).toBe(false);
    });
    expect(check({ name: 'a', default: '', required: [] }, omit)).toBe(false);
    expect(check({ name: 'a', default: '', required: false })).toBe(true);
    expect(check({ name: 'a', default: '', required: true }, omit)).toBe(true);
    expect(check({ name: 'a', default: 'x', required: false }, omit)).toBe(true);
  });

  test('fills a required object whose subfields have defaults', () => {
    /**
     * Build an object field.
     * @param {Record<string, any>} options Other options.
     * @returns {Record<string, any>} Result.
     */
    const object = (options) => ({
      name: 'o',
      widget: 'object',
      fields: [{ name: 'a', default: 1 }],
      ...options,
    });

    expect(check(object({}))).toBe(true);
    expect(check(object({ fields: [object({})] }))).toBe(true);
    expect(check(object({ required: false }))).toBe(false);
    // Every subfield would be filled in, including a value that’s different each time
    [
      { name: 'id', widget: 'hidden', default: '{{uuid}}' },
      { name: 'id', default: 'x', default_localized: { fr: '{{now}}' } },
      object({ fields: [{ name: 'id', widget: 'hidden', default: '{{uuid}}' }] }),
    ].forEach((subfield) => {
      const fields = [{ name: 'a', default: 1 }, subfield];

      expect(check(object({ fields }))).toBe(false);
      expect(check(object({ fields, default: { a: 2 } }))).toBe(false);
      expect(check({ name: 'l', widget: 'list', default: [{ a: 2 }], fields })).toBe(false);
    });
    expect(check(object({ fields: [{ name: 'a' }] }))).toBe(false);
    expect(check(object({ types: [] }))).toBe(false);
    expect(check({ name: 'l', widget: 'list', fields: [{ name: 'a', default: 1 }] })).toBe(false);
  });
});

describe('resolveField()', () => {
  const config = { fieldsets: { link: [{ name: 'url' }] } };
  /**
   * Resolve a field.
   * @param {Record<string, any>} field Field.
   * @returns {any} Field.
   */
  const resolve = (field) => resolveField(config, getFieldNodes(config, { fields: [field] })[0]);

  test('expands the includes and merges the field groups', () => {
    expect(
      resolve({
        name: 'o',
        widget: 'object',
        field_groups: [{ fields: [{ include: 'link' }] }, { fields: [{ name: 'b' }] }],
      }),
    ).toEqual({ name: 'o', widget: 'object', fields: [{ name: 'url' }, { name: 'b' }] });
    expect(resolve({ name: 'l', widget: 'list', fields: [{ include: 'link' }] })).toMatchObject({
      fields: [{ name: 'url' }],
    });
    expect(
      resolve({
        name: 'l',
        widget: 'list',
        field: { name: 'o', widget: 'object', fields: [{ include: 'link' }] },
      }),
    ).toMatchObject({ field: { fields: [{ name: 'url' }] } });
    expect(
      resolve({ name: 't', widget: 'list', types: [{ name: 'a', fields: [{ include: 'link' }] }] }),
    ).toMatchObject({ types: [{ name: 'a', fields: [{ name: 'url' }] }] });
    expect(
      resolve({ name: 't', widget: 'object', types: [{ name: 'a', fields: [] }] }),
    ).toMatchObject({ types: [{ name: 'a', fields: [] }] });
  });

  test('leaves other fields as they are, in a copy that keeps the ID', () => {
    const field = { name: 'a', widget: 'string' };
    const [node] = getFieldNodes(config, { fields: [markOrigins({ fields: [field] }).fields[0]] });
    const result = resolveField(config, node);

    expect(result).toEqual(field);
    expect(result).not.toBe(node.item);
    expect(getOrigin(result)).toBe(node.origin);
  });

  test('expands the fields the CMS turns into Object or List fields', () => {
    // An SEO field is an Object field to the CMS, so filling it takes the same shape
    expect(resolve({ name: 's', widget: 'seo', fields: ['title'] })).toMatchObject({
      widget: 'object',
      fields: [{ name: 'title' }],
    });
    expect(resolve({ name: 'i', widget: 'image', fields: ['src'] })).toMatchObject({
      widget: 'object',
      fields: [{ name: 'src', widget: 'image' }],
    });
    expect(resolve({ name: 'd', widget: 'datetime', fields: ['datetime'] })).toMatchObject({
      widget: 'object',
      fields: [{ name: 'datetime', widget: 'datetime' }],
    });
    // An SEO field without the `fields` option gets the default properties
    expect(resolve({ name: 's', widget: 'seo' }).fields.length).toBeGreaterThan(0);
  });
});
