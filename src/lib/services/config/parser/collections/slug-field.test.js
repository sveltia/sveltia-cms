// @ts-nocheck
import { describe, expect, test } from 'vitest';

import { checkSlugField, isSlugFieldActive } from './slug-field';

const cmsConfig = { i18n: { structure: 'multiple_files', locales: ['en', 'fr'] } };

const collection = {
  name: 'posts',
  folder: 'content/posts',
  i18n: true,
  slug: { template: '{{title}}', i18n: true },
  slug_field: true,
  fields: [{ name: 'title' }],
};

/**
 * Check a collection.
 * @param {Record<string, any>} options Collection options to add.
 * @param {any} [config] Site config.
 * @returns {{ errors: string[], warnings: string[] }} Messages.
 */
const check = (options, config = cmsConfig) => {
  const collectors = { errors: new Set(), warnings: new Set() };
  const target = { ...collection, ...options };

  checkSlugField({ collection: target, context: { cmsConfig: config }, collectors });

  return { errors: [...collectors.errors], warnings: [...collectors.warnings] };
};

describe('checkSlugField()', () => {
  test('accepts an option in effect or unset', () => {
    expect(check({})).toEqual({ errors: [], warnings: [] });
    expect(check({ slug_field: false, nested: {} })).toEqual({ errors: [], warnings: [] });
    expect(check({ slug_field: 'url', slug: '{{title | localize}}' }).warnings).toEqual([]);
    // The `{{locale}}` folder gives each locale a file, whatever the structure
    expect(
      check({ folder: 'content/{{locale}}/posts' }, { i18n: { locales: ['en', 'fr'] } }).warnings,
    ).toEqual([]);
  });

  test.each([
    ['nested', { nested: { depth: 2 } }],
    ['a field', { fields: [{ name: 'slug' }] }],
    ['not localized', { slug: '{{title}}' }],
    ['no i18n', { i18n: false }],
    ['array file', { folder: undefined, file: 'data.json' }],
  ])('warns when %s', (_name, options) => {
    expect(check(options).warnings).toHaveLength(1);
  });

  test('warns with the single-file structure', () => {
    expect(check({}, { i18n: { locales: ['en', 'fr'] } }).warnings).toHaveLength(1);
  });

  test.each([
    { slug_field: 'translationKey' },
    { slug_field: 'aliases' },
    { slug_field: 'redirects', aliases_field: 'redirects' },
    { slug_field: 'aliases', aliases_field: true },
    { slug_field: 'permalink', permalink_field: true },
    { slug_field: 'url', permalink_field: 'url' },
  ])('refuses a property another option uses: %o', (options) => {
    expect(check(options).errors).toHaveLength(1);
  });

  test('allows the aliases name when aliases are off', () => {
    expect(check({ slug_field: 'aliases', aliases_field: false }).errors).toEqual([]);
  });
});

describe('isSlugFieldActive()', () => {
  test('tells whether the option is in effect', () => {
    expect(isSlugFieldActive({ cmsConfig, collection })).toBe(true);
    expect(isSlugFieldActive({ cmsConfig, collection: { ...collection, nested: {} } })).toBe(false);
    expect(isSlugFieldActive({ cmsConfig, collection: { ...collection, slug_field: '' } })).toBe(
      false,
    );
  });
});
