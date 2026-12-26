import { describe, expect, test } from 'vitest';

import { getFallbackKeyPaths, getSeoFallback, getSeoPlaceholder } from './fallback';

/**
 * Create an entry draft.
 * @param {Record<string, any>} en Values in the default locale.
 * @param {Record<string, any>} [de] Values in another locale.
 * @param {Record<string, any>} [collection] Collection options.
 * @returns {any} Draft.
 */
const createDraft = (en, de = {}, collection = {}) => ({
  defaultLocale: 'en',
  collection: { name: 'posts', ...collection },
  currentValues: { en, de },
});

/** @type {any} */
const titleField = { name: 'title', required: false, _seoProperty: 'title' };

describe('getFallbackKeyPaths()', () => {
  const draft = createDraft({});

  test('returns the fields with a default for the title and description', () => {
    expect(getFallbackKeyPaths({ _seoProperty: 'title' }, draft)).toEqual(['title']);
    expect(
      getFallbackKeyPaths(
        { _seoProperty: 'title' },
        createDraft({}, {}, { identifier_field: 'name' }),
      ),
    ).toEqual(['name']);
    expect(getFallbackKeyPaths({ _seoProperty: 'description' }, draft)).toEqual(['description']);
    expect(getFallbackKeyPaths({ _seoProperty: 'canonical' }, draft)).toEqual([]);
  });

  test('returns the fields given with the option', () => {
    expect(getFallbackKeyPaths({ _seoProperty: 'title', fallback: 'name' }, draft)).toEqual([
      'name',
    ]);
    expect(getFallbackKeyPaths({ _seoProperty: 'title', fallback: ['a', 'b'] }, draft)).toEqual([
      'a',
      'b',
    ]);
    expect(getFallbackKeyPaths({ _seoProperty: 'title', fallback: false }, draft)).toEqual([]);
  });
});

describe('getSeoFallback()', () => {
  test('returns the first text available in a single line', () => {
    const fieldConfig = { ...titleField, fallback: ['list', 'empty', 'intro', 'title'] };
    const draft = createDraft({ list: [], empty: ' ', intro: 'One\n two ', title: 'Title' });

    expect(getSeoFallback({ draft, fieldConfig, locale: 'en' })).toBe('One two');
  });

  test('returns a number as a string, and nothing without any text', () => {
    expect(
      getSeoFallback({
        draft: createDraft({ title: 1984 }),
        fieldConfig: titleField,
        locale: 'en',
      }),
    ).toBe('1984');
    expect(
      getSeoFallback({ draft: createDraft({}), fieldConfig: titleField, locale: 'en' }),
    ).toBeUndefined();
    expect(getSeoFallback({ draft: null, fieldConfig: titleField, locale: 'en' })).toBeUndefined();
  });

  test('takes a value from the default locale only if the field isn’t translated', () => {
    /**
     * Get the fallback in German.
     * @param {Record<string, any>} de Values in German.
     * @returns {string | undefined} Text.
     */
    const getGerman = (de) =>
      getSeoFallback({
        draft: createDraft({ title: 'Hello' }, de),
        fieldConfig: titleField,
        locale: 'de',
      });

    expect(getGerman({ title: 'Hallo' })).toBe('Hallo');
    expect(getGerman({})).toBe('Hello');
    expect(getGerman({ title: '' })).toBeUndefined();
  });
});

describe('getSeoFallback() with a condition', () => {
  test('skips a field hidden in the locale its value is taken from', () => {
    const draft = {
      ...createDraft(
        { kind: 'link', intro: 'Hidden', name: 'Shown' },
        { kind: 'article', intro: 'Sichtbar' },
      ),
      fields: [
        { name: 'kind', i18n: true },
        { name: 'intro', i18n: true, condition: { field: 'kind', eq: 'article' } },
        { name: 'name' },
      ],
    };

    const fieldConfig = { ...titleField, fallback: ['intro', 'name'] };

    expect(getSeoFallback({ draft, fieldConfig, locale: 'en' })).toBe('Shown');
    expect(getSeoFallback({ draft, fieldConfig, locale: 'de' })).toBe('Sichtbar');

    // Taken from the default locale, where it’s hidden
    delete draft.currentValues.de.intro;
    expect(getSeoFallback({ draft, fieldConfig, locale: 'de' })).toBe('Shown');
  });
});

describe('getSeoPlaceholder()', () => {
  const args = {
    draft: createDraft({ title: 'Hello' }),
    fieldConfig: titleField,
    keyPath: 'seo.title',
    locale: 'en',
    valueMap: { 'seo.title': '' },
  };

  test('returns the fallback of an empty property', () => {
    expect(getSeoPlaceholder(args)).toBe('Hello');
    expect(getSeoPlaceholder({ ...args, valueMap: {} })).toBe('Hello');
  });

  test('returns nothing if the property isn’t empty, or can’t be left empty or edited', () => {
    expect(getSeoPlaceholder({ ...args, valueMap: { 'seo.title': 'Hi' } })).toBeUndefined();
    expect(getSeoPlaceholder({ ...args, readonly: true })).toBeUndefined();
    expect(getSeoPlaceholder({ ...args, inEditorComponent: true })).toBeUndefined();
    expect(
      getSeoPlaceholder({ ...args, fieldConfig: { ...titleField, required: true } }),
    ).toBeUndefined();
  });

  test('returns nothing for any other field', () => {
    expect(
      getSeoPlaceholder({ ...args, fieldConfig: { name: 'title', required: false } }),
    ).toBeUndefined();
  });
});
