import { describe, expect, test } from 'vitest';

import {
  expandConfigSeoFields,
  expandSeoField,
  expandSeoFieldList,
  getSeoItemProperty,
  isOrdinaryField,
} from './seo-fields';

describe('isOrdinaryField()', () => {
  test('tells a field definition from a property', () => {
    expect(isOrdinaryField({ name: 'title', widget: 'string' })).toBe(true);
    expect(isOrdinaryField({ name: 'title' })).toBe(false);
    expect(isOrdinaryField('title')).toBe(false);
    expect(isOrdinaryField(null)).toBe(false);
  });
});

describe('getSeoItemProperty()', () => {
  test('returns the property an item refers to', () => {
    expect(getSeoItemProperty('title')).toBe('title');
    expect(getSeoItemProperty({ name: 'noindex' })).toBe('noindex');
    expect(getSeoItemProperty({ name: 'metaTitle', property: 'title' })).toBe('title');
  });

  test('returns nothing for anything else', () => {
    expect(getSeoItemProperty('foo')).toBeUndefined();
    expect(getSeoItemProperty({ name: 'title', property: 'foo' })).toBeUndefined();
    expect(getSeoItemProperty({ name: 'title', widget: 'text' })).toBeUndefined();
    expect(getSeoItemProperty({})).toBeUndefined();
    expect(getSeoItemProperty(1)).toBeUndefined();
  });
});

describe('expandSeoField()', () => {
  test('makes an Object field with the title and description by default', () => {
    const expanded = {
      name: 'seo',
      widget: 'object',
      label: 'SEO',
      required: false,
      fields: [
        {
          name: 'title',
          widget: 'string',
          length: [50, 60],
          required: false,
          _seoProperty: 'title',
          _omitEmpty: true,
        },
        {
          name: 'description',
          widget: 'text',
          length: [120, 160],
          required: false,
          _seoProperty: 'description',
          _omitEmpty: true,
        },
      ],
      _omitEmpty: true,
      _seoFields: ['title', 'description'],
    };

    const field = { name: 'seo', widget: 'seo', label: 'SEO', required: false };

    expect(expandSeoField(field)).toEqual(expanded);
    expect(expandSeoField({ ...field, fields: [] })).toEqual(expanded);
    expect(expandSeoField({ ...field, fields: 'title' })).toEqual(expanded);
  });

  test('applies the options of each property', () => {
    const { fields } = expandSeoField({
      name: 'seo',
      widget: 'seo',
      fields: [
        { name: 'metaTitle', property: 'title', label: 'Meta Title', length: [30, 70] },
        { name: 'description', required: true, length: false },
        { name: 'canonical', required: true, readonly: true },
        'noindex',
        'keywords',
        'image',
      ],
    });

    expect(fields).toMatchObject([
      { name: 'metaTitle', widget: 'string', label: 'Meta Title', length: [30, 70] },
      { name: 'description', widget: 'text', required: true, length: false },
      // Never required, as the user couldn’t fill it in
      { name: 'canonical', widget: 'string', required: false },
      { name: 'noindex', widget: 'boolean' },
      { name: 'keywords', widget: 'list' },
      { name: 'image', widget: 'image', multiple: false },
    ]);
    expect(fields[0]).not.toHaveProperty('property');
  });

  test('keeps an ordinary field, and leaves out an invalid or repeated property', () => {
    const { fields } = expandSeoField({
      name: 'seo',
      widget: 'seo',
      i18n: true,
      fields: ['title', 'foo', { name: 'alt', property: 'title' }, { name: 'x', widget: 'text' }],
    });

    expect(fields).toHaveLength(2);
    // Its options are left to the user, like those of any other subfield
    expect(fields[1]).toEqual({ name: 'x', widget: 'text', _omitEmpty: true });
  });

  test('gives the i18n strategy of the field to the properties', () => {
    const { fields } = expandSeoField({
      name: 'seo',
      widget: 'seo',
      i18n: true,
      fields: ['title', { name: 'noindex', i18n: 'duplicate' }],
    });

    expect(fields).toMatchObject([{ i18n: true }, { i18n: 'duplicate' }]);
  });
});

describe('expandSeoFieldList()', () => {
  test('expands the fields, including one in an ordinary field of another', () => {
    const seo = { name: 'seo', widget: 'seo' };
    const meta = { name: 'meta', widget: 'object', fields: [seo] };
    /** @type {any[]} */
    const fields = [{ name: 'title' }, { ...seo, fields: ['title', meta] }];

    expandSeoFieldList(fields);
    expect(fields[0]).toEqual({ name: 'title' });
    expect(fields[1].widget).toBe('object');
    expect(fields[1].fields[1].fields[0].widget).toBe('object');
  });
});

describe('expandConfigSeoFields()', () => {
  test('expands the fields of the collections and singletons', () => {
    /** @type {any} */
    const config = {
      collections: [{ name: 'posts', fields: [{ name: 'seo', widget: 'seo' }] }],
      singletons: [{ name: 'home', fields: [{ name: 'seo', widget: 'seo' }] }],
    };

    expandConfigSeoFields(config);
    expect(config.collections[0].fields[0].widget).toBe('object');
    expect(config.singletons[0].fields[0].widget).toBe('object');
  });
});
