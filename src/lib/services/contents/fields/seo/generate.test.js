import { beforeEach, describe, expect, test, vi } from 'vitest';

import { updateFieldValue } from '$lib/services/contents/draft/update';

import { applyGeneratedSeoText, getSeoGenerationRequest, getSeoGenerationSource } from './generate';

vi.mock('$lib/services/contents/draft/update', () => ({ updateFieldValue: vi.fn() }));

/**
 * Create an entry draft.
 * @param {Record<string, any>} en Values in the default locale.
 * @param {object} [options] Options.
 * @param {Record<string, any>} [options.de] Values in another locale.
 * @param {any[]} [options.fields] Fields.
 * @param {Record<string, any>} [options.collection] Collection options.
 * @returns {any} Draft.
 */
const createDraft = (
  en,
  {
    de = {},
    fields = [{ name: 'title' }, { name: 'body', widget: 'markdown' }],
    collection = {},
  } = {},
) => ({
  defaultLocale: 'en',
  collection: { name: 'posts', ...collection },
  fields,
  currentValues: { en, de },
});

describe('getSeoGenerationSource()', () => {
  test('returns the title and the body', () => {
    expect(
      getSeoGenerationSource({
        draft: createDraft({ title: ' Hello ', body: 'World' }),
        locale: 'en',
      }),
    ).toEqual({ title: 'Hello', body: 'World' });
  });

  test('never takes a body hidden by its condition', () => {
    const fields = [
      { name: 'title' },
      { name: 'type' },
      { name: 'body', widget: 'markdown', condition: { field: 'type', eq: 'article' } },
    ];

    const values = { title: 'Hello', body: 'World' };

    expect(
      getSeoGenerationSource({
        draft: createDraft({ ...values, type: 'link' }, { fields }),
        locale: 'en',
      }),
    ).toBeUndefined();
    expect(
      getSeoGenerationSource({
        draft: createDraft({ ...values, type: 'article' }, { fields }),
        locale: 'en',
      }),
    ).toEqual({ title: 'Hello', body: 'World' });
  });

  test('takes the title from the identifier field', () => {
    const draft = createDraft(
      { name: 'Hi', title: 'Other', body: 'World' },
      { fields: [{ name: 'name' }, { name: 'title' }, { name: 'body', widget: 'richtext' }] },
    );

    draft.collection.identifier_field = 'name';
    expect(getSeoGenerationSource({ draft, locale: 'en' })?.title).toBe('Hi');
  });

  test('prefers the body field, but takes any other that’s filled in', () => {
    const fields = [
      { name: 'intro', widget: 'markdown' },
      { name: 'title' },
      { name: 'body', widget: 'richtext' },
      { name: 'other' },
    ];

    expect(
      getSeoGenerationSource({
        draft: createDraft({ title: 'T', intro: 'I', body: 'B', other: 'O' }, { fields }),
        locale: 'en',
      })?.body,
    ).toBe('B');
    expect(
      getSeoGenerationSource({
        draft: createDraft({ title: 'T', intro: 'I', body: ' ', other: 'O' }, { fields }),
        locale: 'en',
      })?.body,
    ).toBe('I');
    expect(
      getSeoGenerationSource({
        draft: createDraft({ title: 'T', other: 'O' }, { fields }),
        locale: 'en',
      }),
    ).toBeUndefined();
  });

  test('takes the values of the locale, or of the default one if it’s not translated', () => {
    const draft = createDraft({ title: 'Hello', body: 'World' }, { de: { title: 'Hallo' } });

    expect(getSeoGenerationSource({ draft, locale: 'de' })).toEqual({
      title: 'Hallo',
      body: 'World',
    });
  });

  test('returns nothing without a draft, a title or a body', () => {
    expect(getSeoGenerationSource({ draft: null, locale: 'en' })).toBeUndefined();
    expect(getSeoGenerationSource({ draft: createDraft({ body: 'B' }), locale: 'en' })).toBe(
      undefined,
    );
    expect(
      getSeoGenerationSource({ draft: createDraft({ title: 12, body: 'B' }), locale: 'en' }),
    ).toEqual({ title: '12', body: 'B' });
    expect(
      getSeoGenerationSource({ draft: createDraft({ title: [], body: 'B' }), locale: 'en' }),
    ).toBeUndefined();
    expect(getSeoGenerationSource({ draft: createDraft({ title: 'T' }), locale: 'en' })).toBe(
      undefined,
    );
  });

  test('doesn’t take an SEO field or a hidden field for the title', () => {
    const draft = createDraft(
      { title: 'T', body: 'B' },
      {
        fields: [
          { name: 'title', widget: 'hidden' },
          { name: 'body', widget: 'markdown' },
        ],
      },
    );

    expect(getSeoGenerationSource({ draft, locale: 'en' })).toBeUndefined();
    draft.fields[0].widget = 'seo';
    expect(getSeoGenerationSource({ draft, locale: 'en' })).toBeUndefined();
  });
});

describe('getSeoGenerationRequest()', () => {
  const source = { title: 'T', body: 'B' };

  test('asks for the property in the locale, with the recommended length', () => {
    expect(
      getSeoGenerationRequest(
        /** @type {any} */ ({ _seoProperty: 'title', length: [50, 60] }),
        'de',
        source,
      ),
    ).toEqual({ property: 'title', locale: 'de', title: 'T', body: 'B', length: [50, 60] });
    expect(
      getSeoGenerationRequest(
        /** @type {any} */ ({ _seoProperty: 'description', length: false }),
        'de',
        source,
      ),
    ).toEqual({ property: 'description', locale: 'de', title: 'T', body: 'B' });
  });
});

describe('applyGeneratedSeoText()', () => {
  beforeEach(() => {
    vi.mocked(updateFieldValue).mockClear();
  });

  test('writes the text to the draft', () => {
    const draft = /** @type {any} */ ({});

    applyGeneratedSeoText({
      draft,
      locale: 'de',
      keyPath: 'seo.title',
      fieldConfig: /** @type {any} */ ({ i18n: true }),
      text: 'Hallo',
    });
    expect(updateFieldValue).toHaveBeenCalledExactlyOnceWith({
      draft,
      valueStoreKey: 'currentValues',
      locale: 'de',
      keyPath: 'seo.title',
      i18n: true,
      value: 'Hallo',
    });
  });
});
