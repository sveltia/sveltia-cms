// @ts-nocheck
import { describe, expect, test } from 'vitest';

import { getSlugKey, getUrlSlug, setUrlSlug } from '$lib/services/contents/entry/slug-key';

const collection = {
  _type: 'entry',
  slug: { template: '{{title}}', i18n: true },
  slug_field: true,
  fields: [{ name: 'title' }],
  _i18n: { i18nEnabled: true, structureMap: { i18nMultiFile: true } },
};

describe('getSlugKey()', () => {
  test('gives the property name when the option is in effect', () => {
    expect(getSlugKey({ collection })).toBe('slug');
    expect(getSlugKey({ collection: { ...collection, slug_field: 'url' } })).toBe('url');
  });

  test.each([
    ['unset', { slug_field: undefined }],
    ['off', { slug_field: false }],
    ['a field of the same name', { fields: [{ name: 'slug' }] }],
    ['not localized', { slug: '{{title}}' }],
    ['single file', { _i18n: { i18nEnabled: true, structureMap: { i18nSingleFile: true } } }],
    ['nested', { nested: { depth: 2 } }],
    ['a file collection', { _type: 'file' }],
  ])('gives nothing when %s', (_name, options) => {
    expect(getSlugKey({ collection: { ...collection, ...options } })).toBeUndefined();
  });

  test('gives nothing for the index file or without a collection', () => {
    expect(getSlugKey({ collection, isIndexFile: true })).toBeUndefined();
    expect(getSlugKey({})).toBeUndefined();
  });
});

describe('getUrlSlug()', () => {
  test('reads the property, or falls back to the file slug', () => {
    const args = { slugKey: 'slug', slug: 'file' };

    expect(getUrlSlug({ ...args, content: { slug: 'url' } })).toBe('url');
    expect(getUrlSlug({ ...args, content: { slug: 2020 } })).toBe('2020');
    expect(getUrlSlug({ ...args, content: { slug: '' } })).toBe('file');
    expect(getUrlSlug(args)).toBe('file');
    expect(getUrlSlug({ slug: 'file', content: { slug: 'url' } })).toBe('file');
  });
});

describe('setUrlSlug()', () => {
  /**
   * Apply a slug to content.
   * @param {Record<string, any>} content Content.
   * @param {string | undefined} urlSlug Slug.
   * @returns {Record<string, any>} Content.
   */
  const apply = (content, urlSlug) => {
    setUrlSlug({ content, slugKey: 'slug', urlSlug, fileSlug: 'file' });

    return content;
  };

  test('stores a different slug and removes a redundant one', () => {
    expect(apply({}, 'url')).toEqual({ slug: 'url' });
    expect(apply({ slug: 'old' }, 'file')).toEqual({});
    expect(apply({ slug: 'old' }, undefined)).toEqual({});
    expect(apply({ slug: 2020 }, '2020')).toEqual({ slug: 2020 });
  });
});
