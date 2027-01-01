import { describe, expect, test } from 'vitest';

import { hasContentOutsideLocales } from './unshown-content';

const i18n = /** @type {any} */ ({
  i18nEnabled: true,
  allLocales: ['en', 'fr'],
  defaultLocale: 'en',
  structureMap: { i18nSingleFile: true },
});

const defaultRoot = /** @type {any} */ ({
  ...i18n,
  structureMap: { i18nSingleFileDefaultRoot: true },
});

describe('hasContentOutsideLocales', () => {
  test('ignores content that isn’t holding every locale', () => {
    const content = { de: 'x' };

    expect(hasContentOutsideLocales(content, { ...i18n, i18nEnabled: false }, [])).toBe(false);
    expect(hasContentOutsideLocales(content, { ...i18n, structureMap: {} }, [])).toBe(false);
    expect(hasContentOutsideLocales(content, { ...i18n, structureMap: undefined }, [])).toBe(false);
    expect(hasContentOutsideLocales('x', i18n, [])).toBe(false);
  });

  test('refuses a `Set`, `Map` or `Date`, from which nothing is read', () => {
    [new Set(['a']), new Map([['title', 'A']]), new Date(0)].forEach((value) => {
      expect(hasContentOutsideLocales({ en: value }, i18n, [])).toBe(true);
      expect(hasContentOutsideLocales({ fr: value }, defaultRoot, [])).toBe(true);
    });
  });

  test('takes a list as the value of a locale with a top-level List field', () => {
    const fields = /** @type {any} */ ([{ name: 'items', widget: 'list', root: true }]);
    const content = { en: ['a'], fr: [] };

    expect(hasContentOutsideLocales(content, i18n, fields)).toBe(false);
    expect(hasContentOutsideLocales(content, i18n, [])).toBe(true);
    expect(hasContentOutsideLocales({ en: 'a' }, i18n, fields)).toBe(true);
  });

  test('takes what isn’t under another locale as the default one’s with the default root', () => {
    expect(
      hasContentOutsideLocales({ title: 'A', en: 'x', de: 'y', fr: {} }, defaultRoot, []),
    ).toBe(false);
    expect(hasContentOutsideLocales({ fr: 'x' }, defaultRoot, [])).toBe(true);
    expect(hasContentOutsideLocales({ fr: null }, defaultRoot, [])).toBe(false);
  });

  test('takes no list as the value of another locale with the default root', () => {
    const fields = /** @type {any} */ ([{ name: 'items', widget: 'list', root: true }]);

    expect(hasContentOutsideLocales({ a: {}, fr: [{ text: 'x' }] }, defaultRoot, fields)).toBe(
      true,
    );
    expect(hasContentOutsideLocales({ a: {}, fr: [] }, defaultRoot, fields)).toBe(false);
  });
});
