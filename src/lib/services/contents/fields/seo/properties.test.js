import { describe, expect, test } from 'vitest';

import { expandSeoField } from '$lib/services/config/seo-fields';

import {
  findSeoPropertyField,
  getSeoProperty,
  isExpandedSeoField,
  isSeoPropertyName,
} from './properties';

const seo = expandSeoField({
  name: 'seo',
  widget: 'seo',
  fields: [
    { name: 'title', widget: 'string' },
    { name: 'metaTitle', property: 'title' },
  ],
});

describe('SEO properties', () => {
  test('tells the property names', () => {
    expect(isSeoPropertyName('title')).toBe(true);
    expect(isSeoPropertyName('metaTitle')).toBe(false);
    expect(isSeoPropertyName(undefined)).toBe(false);
  });

  test('tells an SEO field from any other field', () => {
    expect(isExpandedSeoField(seo)).toBe(true);
    expect(isExpandedSeoField({ name: 'seo', widget: 'object', fields: [] })).toBe(false);
    expect(isExpandedSeoField(undefined)).toBe(false);
  });

  test('finds the subfield holding a property', () => {
    expect(getSeoProperty(undefined)).toBeUndefined();
    expect(getSeoProperty(seo.fields[0])).toBeUndefined();
    expect(findSeoPropertyField(seo, 'title')?.name).toBe('metaTitle');
    expect(findSeoPropertyField(seo, 'image')).toBeUndefined();
  });
});
