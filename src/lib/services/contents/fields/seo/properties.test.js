import { describe, expect, test } from 'vitest';

import { expandSeoField } from '$lib/services/config/seo-fields';

import {
  findSeoPropertyField,
  getSeoProperty,
  isExpandedSeoField,
  isGeneratedSeoProperty,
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

  test('tells a property an AI model can write', () => {
    const [title, , description] = expandSeoField({
      name: 'seo',
      widget: 'seo',
      fields: [
        { name: 'title', use_ai: true },
        { name: 'canonical', use_ai: true },
        { name: 'description', use_ai: true },
        { name: 'keywords' },
      ],
    }).fields;

    expect(isGeneratedSeoProperty(title)).toBe(true);
    expect(isGeneratedSeoProperty(description)).toBe(true);
    expect(isGeneratedSeoProperty(expandSeoField({ name: 's', widget: 'seo' }).fields[0])).toBe(
      false,
    );
    expect(isGeneratedSeoProperty({ name: 'title', use_ai: true })).toBe(false);
    expect(
      isGeneratedSeoProperty(
        expandSeoField({ name: 's', widget: 'seo', fields: [{ name: 'canonical', use_ai: true }] })
          .fields[0],
      ),
    ).toBe(false);
  });
});
