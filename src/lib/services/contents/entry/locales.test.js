// @ts-nocheck
import { describe, expect, test } from 'vitest';

import { getFallbackContent, mapEntryContent } from '$lib/services/contents/entry/locales';

describe('Test mapEntryContent()', () => {
  test('should replace the content of the locales that have content', () => {
    const entry = {
      id: 'foo',
      locales: {
        en: { slug: 'foo', path: 'foo.en.md', content: { title: 'Foo' } },
        fr: { path: 'foo.fr.md' },
      },
    };

    const result = mapEntryContent(entry, ({ locale, localizedEntry: { slug, content } }) => ({
      ...content,
      note: `${locale}:${slug}`,
    }));

    expect(result).toEqual({
      id: 'foo',
      locales: {
        en: { slug: 'foo', path: 'foo.en.md', content: { title: 'Foo', note: 'en:foo' } },
        fr: { path: 'foo.fr.md' },
      },
    });
    expect(entry.locales.en.content).toEqual({ title: 'Foo' });
  });
});

describe('Test getFallbackContent()', () => {
  const en = { content: { title: 'English' } };
  const fr = { content: { title: 'French' } };
  const _default = { content: { title: 'Default' } };

  test.each([
    ['the given locale', { en, fr, _default }, 'en', fr.content],
    ['the default locale', { en, _default }, 'en', en.content],
    ['`_default` without the default locale’s content', { _default }, 'en', _default.content],
    [
      '`_default` when the default locale is unknown',
      { en, _default },
      undefined,
      _default.content,
    ],
    ['nothing when the entry has none of the locales', { de: en }, 'en', undefined],
    ['nothing when the first locale found has no content', { fr: {}, en }, 'en', undefined],
  ])('should use %s', (_label, locales, defaultLocale, expected) => {
    expect(getFallbackContent({ entry: { locales }, locale: 'fr', defaultLocale })).toBe(expected);
  });
});
