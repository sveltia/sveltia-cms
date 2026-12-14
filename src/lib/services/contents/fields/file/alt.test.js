import { afterEach, describe, expect, test, vi } from 'vitest';

import { customComponentRegistry } from '$lib/services/api/registries';
import { getAssetMetadataDefaultLocale } from '$lib/services/assets/data/metadata';
import { updateFieldValue } from '$lib/services/contents/draft/update';
import {
  fillAltText,
  getAltTextField,
  getAltTextForLocale,
} from '$lib/services/contents/fields/file/alt';

/**
 * @import { EntryDraft } from '$lib/types/private';
 * @import { Field } from '$lib/types/public';
 */

vi.mock('@sveltia/i18n', async () => (await import('$lib/test/i18n')).createI18nMock());
vi.mock('$lib/services/contents/draft/update', () => ({ updateFieldValue: vi.fn() }));
vi.mock('$lib/services/assets/data/metadata', () => ({
  getAssetMetadataDefaultLocale: vi.fn(() => '_default'),
}));

/** Fields `getField()` finds, keyed by key path. */
const { draftFields } = vi.hoisted(() => ({
  draftFields: /** @type {Record<string, Field>} */ ({}),
}));

vi.mock('$lib/services/contents/entry/fields', () => ({
  getDraftFieldArgs: vi.fn((_draft, args) => args),
  getField: vi.fn(({ keyPath }) => draftFields[keyPath]),
}));
vi.mock('$lib/services/contents/editor/locale', () => ({
  getFieldLocaleAccess: vi.fn(({ fieldConfig, locale }) => ({
    isShown: locale === 'en' || fieldConfig.i18n === true || fieldConfig.i18n === 'duplicate',
    isDuplicated: locale !== 'en' && fieldConfig.i18n === 'duplicate',
  })),
}));

/**
 * Create a draft with the given values.
 * @param {Record<string, Record<string, any>>} [currentValues] Values.
 * @param {Record<string, Record<string, any>>} [extraValues] Extra values.
 * @returns {EntryDraft} Draft.
 */
const createDraft = (currentValues = { en: {} }, extraValues = { en: {} }) =>
  /** @type {EntryDraft} */ (/** @type {unknown} */ ({ currentValues, extraValues }));

describe('getAltTextField()', () => {
  afterEach(() => {
    customComponentRegistry.clear();
    Object.keys(draftFields).forEach((key) => {
      delete draftFields[key];
    });
  });

  test('returns the Alt field of an image component', () => {
    const draft = createDraft();
    const args = { draft, locale: 'en', valueStoreKey: /** @type {const} */ ('extraValues') };

    expect(getAltTextField({ ...args, componentName: 'image', keyPath: 'body:c1:src' })).toEqual({
      valueStoreKey: 'extraValues',
      keyPath: 'body:c1:alt',
    });

    customComponentRegistry.set(
      'figure',
      /** @type {any} */ ({
        id: 'figure',
        label: 'Figure',
        fields: [
          { name: 'photo', widget: 'image' },
          { name: 'title' },
          { name: 'alt', readonly: true },
        ],
        pattern: /^<figure>$/,
      }),
    );

    // Read-only, or not a file field
    expect(getAltTextField({ ...args, componentName: 'figure', keyPath: 'body:c1:photo' })).toBe(
      undefined,
    );
    expect(getAltTextField({ ...args, componentName: 'image', keyPath: 'body:c1:alt' })).toBe(
      undefined,
    );
    // A key path that isn’t that of a component field
    expect(getAltTextField({ ...args, componentName: 'image', keyPath: 'src' })).toBe(undefined);
    // Not in a component
    expect(getAltTextField({ ...args, componentName: undefined, keyPath: 'body:c1:src' })).toBe(
      undefined,
    );
  });

  test('returns the Alt field next to an image in an Object field or a List item', () => {
    const draft = createDraft({ en: {}, ja: {} });
    const args = { draft, valueStoreKey: /** @type {const} */ ('currentValues') };

    draftFields['hero.alt'] = { name: 'alt', widget: 'string', i18n: true };
    draftFields['slides.0.alt'] = { name: 'alt', widget: 'text' };

    expect(getAltTextField({ ...args, locale: 'en', keyPath: 'hero.image' })).toEqual({
      valueStoreKey: 'currentValues',
      keyPath: 'hero.alt',
      fieldConfig: draftFields['hero.alt'],
    });
    expect(getAltTextField({ ...args, locale: 'ja', keyPath: 'hero.image' })?.keyPath).toBe(
      'hero.alt',
    );
    // A locale without any values yet
    expect(getAltTextField({ ...args, locale: 'fr', keyPath: 'hero.image' })?.keyPath).toBe(
      'hero.alt',
    );
    expect(getAltTextField({ ...args, locale: 'en', keyPath: 'slides.0.image' })?.keyPath).toBe(
      'slides.0.alt',
    );
    // Not editable in the locale
    expect(getAltTextField({ ...args, locale: 'ja', keyPath: 'slides.0.image' })).toBe(undefined);
    // A top-level field, a List item holding the file itself, or no Alt field
    expect(getAltTextField({ ...args, locale: 'en', keyPath: 'image' })).toBe(undefined);
    expect(getAltTextField({ ...args, locale: 'en', keyPath: 'images.0' })).toBe(undefined);
    expect(getAltTextField({ ...args, locale: 'en', keyPath: 'card.image' })).toBe(undefined);
    // An Alt field that can’t take text
    draftFields['card.alt'] = { name: 'alt', widget: 'number' };
    expect(getAltTextField({ ...args, locale: 'en', keyPath: 'card.image' })).toBe(undefined);
    // No draft
    expect(
      getAltTextField({ ...args, draft: undefined, locale: 'en', keyPath: 'hero.image' }),
    ).toBe(undefined);
  });
});

describe('getAltTextForLocale()', () => {
  test('gets the text of the locale, or the fallback', () => {
    expect(getAltTextForLocale({ en: 'Cat', fr: 'Chat' }, 'fr')).toBe('Chat');
    expect(getAltTextForLocale({ _default: 'Cat' }, 'fr')).toBe('Cat');
    expect(getAltTextForLocale({ ja: 'Neko' }, 'fr')).toBeUndefined();
    expect(getAltTextForLocale(undefined, 'en')).toBeUndefined();
  });
});

describe('fillAltText()', () => {
  test('fills an empty Alt field of a component', () => {
    const draft = createDraft(undefined, { en: { 'body:c1:alt': ' ' } });
    const target = { valueStoreKey: /** @type {const} */ ('extraValues'), keyPath: 'body:c1:alt' };

    expect(fillAltText({ draft, locale: 'en', target, alt: { en: 'A barn' } })).toBe(true);
    expect(draft.extraValues.en['body:c1:alt']).toBe('A barn');
    // Not over the text already there
    expect(fillAltText({ draft, locale: 'en', target, alt: { en: 'A cow' } })).toBe(false);
    expect(draft.extraValues.en['body:c1:alt']).toBe('A barn');
    // A locale without any values yet
    expect(fillAltText({ draft, locale: 'ja', target, alt: { ja: '納屋' } })).toBe(true);
    expect(draft.extraValues.ja['body:c1:alt']).toBe('納屋');
  });

  test('falls back to the site’s default locale in an entry without i18n', () => {
    const draft = createDraft(undefined, { _default: {} });
    const target = { valueStoreKey: /** @type {const} */ ('extraValues'), keyPath: 'body:c1:alt' };
    const alt = { en: 'A barn', fr: 'Une grange' };

    // Monolingual site
    expect(fillAltText({ draft, locale: '_default', target, alt })).toBe(false);

    vi.mocked(getAssetMetadataDefaultLocale).mockReturnValueOnce('fr');
    expect(fillAltText({ draft, locale: '_default', target, alt })).toBe(true);
    expect(draft.extraValues._default['body:c1:alt']).toBe('Une grange');
    // Not in another locale, which the text isn’t written in
    expect(fillAltText({ draft, locale: 'de', target, alt })).toBe(false);
  });

  test('fills an empty Alt field next to the image, falling back to the default locale', () => {
    const draft = createDraft({ en: {} });
    const fieldConfig = /** @type {any} */ ({ name: 'alt', i18n: true });

    const target = {
      valueStoreKey: /** @type {const} */ ('currentValues'),
      keyPath: 'hero.alt',
      fieldConfig,
    };

    expect(fillAltText({ draft, locale: 'en', target, alt: { _default: 'A barn' } })).toBe(true);
    expect(updateFieldValue).toHaveBeenCalledExactlyOnceWith({
      draft,
      valueStoreKey: 'currentValues',
      locale: 'en',
      keyPath: 'hero.alt',
      i18n: true,
      value: 'A barn',
    });
    // No text in the locale
    expect(fillAltText({ draft, locale: 'en', target, alt: { ja: '納屋' } })).toBe(false);
  });
});
