// @vitest-environment happy-dom

import { afterEach, describe, expect, test, vi } from 'vitest';

import { customComponentRegistry } from '$lib/services/api/registries';
import { updateFieldValue } from '$lib/services/contents/draft/update';
import { getFieldLocaleAccess } from '$lib/services/contents/editor/locale';
import { getField } from '$lib/services/contents/entry/fields';
import {
  convertCreditToMarkdown,
  formatCredit,
  getCreditAdjacentField,
  getCreditTargetField,
  insertCredit,
  insertCreditAdjacent,
} from '$lib/services/contents/fields/file/credit';

/**
 * @import { DraftValueStoreKey, EntryDraft } from '$lib/types/private';
 * @import { Field, MarkdownField, RichTextField, StringField } from '$lib/types/public';
 */

vi.mock('@sveltia/i18n', async () => (await import('$lib/test/i18n')).createI18nMock());
vi.mock('$lib/services/contents/draft/update', () => ({ updateFieldValue: vi.fn() }));

/** Fields {@link getField} finds, keyed by key path. */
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

const UNSPLASH_CREDIT =
  'Photo by <a href="https://unsplash.com/@jane?utm_source=sveltia-cms&amp;utm_medium=referral">' +
  'Jane_Doe</a> on <a href="https://unsplash.com/?utm_source=sveltia-cms&amp;utm_medium=referral">' +
  'Unsplash</a>';

const UNSPLASH_CREDIT_MD =
  'Photo by [Jane\\_Doe](https://unsplash.com/@jane?utm_source=sveltia-cms&utm_medium=referral)' +
  ' on [Unsplash](https://unsplash.com/?utm_source=sveltia-cms&utm_medium=referral)';

/**
 * Create a draft with the given fields.
 * @param {Field[]} fields Fields.
 * @param {Record<string, Record<string, any>>} [currentValues] Values.
 * @returns {EntryDraft} Draft.
 */
const createDraft = (fields, currentValues = { en: {} }) =>
  /** @type {EntryDraft} */ (/** @type {unknown} */ ({ fields, currentValues }));

describe('getCreditTargetField()', () => {
  test('returns nothing without a draft', () => {
    expect(getCreditTargetField({ draft: undefined, locale: 'en' })).toBeUndefined();
    expect(getCreditTargetField({ draft: null, locale: 'en' })).toBeUndefined();
  });

  test('returns nothing without a Markdown field', () => {
    const draft = createDraft([
      { name: 'title', widget: 'string' },
      { name: 'text' },
      { name: 'image', widget: 'image' },
    ]);

    expect(getCreditTargetField({ draft, locale: 'en' })).toBeUndefined();
  });

  test('returns the first Markdown or RichText field', () => {
    const body = /** @type {RichTextField} */ ({ name: 'body', widget: 'richtext' });

    const draft = createDraft([
      { name: 'title', widget: 'string' },
      body,
      { name: 'notes', widget: 'markdown' },
    ]);

    expect(getCreditTargetField({ draft, locale: 'en' })).toEqual({
      keyPath: 'body',
      fieldConfig: body,
      format: 'markdown',
    });
    expect(getFieldLocaleAccess).toHaveBeenCalledWith({
      draft,
      fieldConfig: body,
      keyPath: 'body',
      locale: 'en',
      valueMap: {},
    });
  });

  test('returns the value format of the field', () => {
    const body = /** @type {RichTextField} */ ({
      name: 'body',
      widget: 'richtext',
      format: 'html',
    });

    expect(getCreditTargetField({ draft: createDraft([body]), locale: 'en' })).toEqual({
      keyPath: 'body',
      fieldConfig: body,
      format: 'html',
    });
  });

  test('skips a field that can’t take the credit', () => {
    const draft = createDraft(
      [
        /** @type {RichTextField} */ ({ name: 'summary', widget: 'richtext', multiline: false }),
        /** @type {MarkdownField} */ ({ name: 'locked', widget: 'markdown', readonly: true }),
        /** @type {MarkdownField} */ ({ name: 'shared', widget: 'markdown', i18n: 'duplicate' }),
        /** @type {MarkdownField} */ ({ name: 'untranslated', widget: 'markdown' }),
        /** @type {MarkdownField} */ ({ name: 'body', widget: 'markdown', i18n: true }),
      ],
      { en: {}, ja: {} },
    );

    expect(getCreditTargetField({ draft, locale: 'ja' })?.keyPath).toBe('body');
    // Only `multiline: false` and `readonly` matter in the default locale
    expect(getCreditTargetField({ draft, locale: 'en' })?.keyPath).toBe('shared');
  });

  test('skips a field hidden by its condition', () => {
    /** @type {Field[]} */
    const fields = [
      { name: 'layout' },
      { name: 'intro', widget: 'markdown', condition: { field: 'layout', eq: 'full' } },
      { name: 'body', widget: 'markdown' },
    ];

    const small = createDraft(fields, { en: { layout: 'small', intro: '', body: '' } });
    const full = createDraft(fields, { en: { layout: 'full', intro: '', body: '' } });

    expect(getCreditTargetField({ draft: small, locale: 'en' })?.keyPath).toBe('body');
    expect(getCreditTargetField({ draft: full, locale: 'en' })?.keyPath).toBe('intro');
  });

  test('takes a locale without values', () => {
    const draft = createDraft([{ name: 'body', widget: 'markdown', i18n: true }], {});

    expect(getCreditTargetField({ draft, locale: 'ja' })?.keyPath).toBe('body');
    expect(getFieldLocaleAccess).toHaveBeenCalledWith(expect.objectContaining({ valueMap: {} }));
  });
});

describe('convertCreditToMarkdown()', () => {
  test('converts the links of a credit', () => {
    expect(convertCreditToMarkdown(UNSPLASH_CREDIT)).toBe(UNSPLASH_CREDIT_MD);
  });

  test('keeps plain text, escaping Markdown syntax', () => {
    expect(convertCreditToMarkdown('Photo by *Melvin* [1]')).toBe('Photo by \\*Melvin\\* \\[1\\]');
    // A link right after `!` stays a link rather than becoming an image
    expect(convertCreditToMarkdown('Wow!<a href="https://x/">Jane!</a>')).toBe(
      'Wow\\![Jane\\!](https://x/)',
    );
  });

  test('puts each credit in its own paragraph, dropping empty lines', () => {
    expect(
      convertCreditToMarkdown(
        'Photo by <a href="https://example.com/a">A</a>\n\nPhoto by <a href="https://example.com/b">B</a>',
      ),
    ).toBe('Photo by [A](https://example.com/a)\n\nPhoto by [B](https://example.com/b)');
  });

  test('encodes spaces, parentheses and angle brackets in a link URL', () => {
    expect(convertCreditToMarkdown('<a href="https://example.com/a (b)<c>">A</a>')).toBe(
      '[A](https://example.com/a%20%28b%29%3Cc%3E)',
    );
  });

  test('takes a link without a URL', () => {
    expect(convertCreditToMarkdown('Photo by <a>A</a>')).toBe('Photo by [A]()');
  });
});

describe('formatCredit()', () => {
  test('formats credits as Markdown', () => {
    expect(formatCredit(UNSPLASH_CREDIT, 'markdown')).toBe(UNSPLASH_CREDIT_MD);
  });

  test('formats credits as HTML paragraphs', () => {
    expect(formatCredit(`${UNSPLASH_CREDIT}\n \nPhoto by Melvin `, 'html')).toBe(
      `<p>${UNSPLASH_CREDIT}</p>\n<p>Photo by Melvin</p>`,
    );
  });
});

describe('insertCredit()', () => {
  const fieldConfig = /** @type {RichTextField} */ ({
    name: 'body',
    widget: 'richtext',
    i18n: 'sync',
  });

  test('appends the credit to the field value as a new paragraph', () => {
    const draft = createDraft([fieldConfig], { en: { body: 'Hello world.\n\n' } });

    insertCredit({
      draft,
      locale: 'en',
      target: { keyPath: 'body', fieldConfig, format: 'markdown' },
      credit: UNSPLASH_CREDIT,
    });

    expect(updateFieldValue).toHaveBeenCalledWith({
      draft,
      valueStoreKey: 'currentValues',
      locale: 'en',
      keyPath: 'body',
      i18n: 'sync',
      value: `Hello world.\n\n${UNSPLASH_CREDIT_MD}`,
    });
  });

  test('sets the credit as the value of an empty field', () => {
    const draft = createDraft([fieldConfig], { en: { body: '' } });

    insertCredit({
      draft,
      locale: 'en',
      target: { keyPath: 'body', fieldConfig, format: 'html' },
      credit: 'Photo by Melvin',
    });

    expect(updateFieldValue).toHaveBeenCalledWith(
      expect.objectContaining({ value: '<p>Photo by Melvin</p>' }),
    );
  });

  test('sets the credit as the value of a field without a value', () => {
    const draft = createDraft([fieldConfig], {});

    insertCredit({
      draft,
      locale: 'en',
      target: { keyPath: 'body', fieldConfig, format: 'markdown' },
      credit: 'Photo by Melvin',
    });

    expect(updateFieldValue).toHaveBeenCalledWith(
      expect.objectContaining({ value: 'Photo by Melvin' }),
    );
  });

  test('does nothing with an empty credit', () => {
    const draft = createDraft([fieldConfig], { en: { body: 'Hello' } });

    insertCredit({
      draft,
      locale: 'en',
      target: { keyPath: 'body', fieldConfig, format: 'markdown' },
      credit: ' \n ',
    });

    expect(updateFieldValue).not.toHaveBeenCalled();
  });
});

describe('getCreditAdjacentField() in a component', () => {
  afterEach(() => {
    customComponentRegistry.clear();
  });

  /**
   * Register a custom component with the given fields.
   * @param {string} name Component name.
   * @param {any[]} fields Fields.
   */
  const registerComponent = (name, fields) => {
    customComponentRegistry.set(
      name,
      /** @type {any} */ ({ id: name, label: name, fields, pattern: new RegExp(`^<${name}>$`) }),
    );
  };

  /**
   * Get the key path of the Caption field.
   * @param {string | undefined} componentName Component name.
   * @param {string} keyPath Key path of the file field.
   * @param {DraftValueStoreKey} [valueStoreKey] Value store key.
   * @returns {string | undefined} Key path.
   */
  const getKeyPath = (componentName, keyPath, valueStoreKey = 'extraValues') =>
    getCreditAdjacentField({
      draft: undefined,
      locale: 'en',
      valueStoreKey,
      componentName,
      keyPath,
    })?.keyPath;

  test('returns the Caption field of a built-in image component', () => {
    expect(getKeyPath('image', 'body:c12:src')).toBe('body:c12:caption');
    expect(getKeyPath('linked-image', 'body:c12:src')).toBe('body:c12:caption');
    // In a component nested in another
    expect(getKeyPath('image', 'body:c1:text:c2:src')).toBe('body:c1:text:c2:caption');
  });

  test('returns nothing for an uncaptioned image component', () => {
    expect(getKeyPath('uncaptioned-image', 'body:c12:src')).toBeUndefined();
    expect(getKeyPath('uncaptioned-linked-image', 'body:c12:src')).toBeUndefined();
  });

  test('returns the Caption field of a custom component', () => {
    registerComponent('figure', [
      { name: 'photo', widget: 'image' },
      { name: 'caption', widget: 'text' },
    ]);
    registerComponent('slide', [{ name: 'file', widget: 'file' }, { name: 'caption' }]);

    expect(getKeyPath('x-figure', 'body:c1:photo')).toBe('body:c1:caption');
    expect(getKeyPath('slide', 'body:c1:file')).toBe('body:c1:caption');
  });

  test('returns nothing for any other field', () => {
    registerComponent('locked', [
      { name: 'photo', widget: 'image' },
      { name: 'caption', readonly: true },
    ]);
    registerComponent('linked', [
      { name: 'photo', widget: 'image' },
      { name: 'caption', type: 'url' },
    ]);
    registerComponent('gallery', [
      { name: 'photo', widget: 'image' },
      { name: 'title' },
      { name: 'images', widget: 'list', fields: [{ name: 'src', widget: 'image' }] },
      { name: 'caption', widget: 'richtext' },
    ]);

    // Not in a component
    expect(getKeyPath('image', 'src', 'currentValues')).toBeUndefined();
    expect(getKeyPath(undefined, 'body:c12:src')).toBeUndefined();
    // An unknown component
    expect(getKeyPath('x-unknown', 'body:c12:src')).toBeUndefined();
    // Not the image field of the component
    expect(getKeyPath('image', 'body:c12:alt')).toBeUndefined();
    // A Caption field of another type, or one that can’t be edited
    expect(getKeyPath('gallery', 'body:c1:photo')).toBeUndefined();
    expect(getKeyPath('locked', 'body:c1:photo')).toBeUndefined();
    expect(getKeyPath('linked', 'body:c1:photo')).toBeUndefined();
    // A field nested in another field of the component
    expect(getKeyPath('gallery', 'body:c1:images.0.src')).toBeUndefined();
  });
});

describe('getCreditAdjacentField() replacing credits in a component', () => {
  afterEach(() => {
    customComponentRegistry.clear();
  });

  /**
   * Get whether the credits in the Caption field of the given custom component are replaced.
   * @param {any[]} fields Fields of the component.
   * @param {string} [fileFieldName] Name of the file field.
   * @returns {boolean | undefined} Result.
   */
  const getReplace = (fields, fileFieldName = 'photo') => {
    customComponentRegistry.set(
      'figure',
      /** @type {any} */ ({ id: 'figure', label: 'Figure', fields, pattern: /^<figure>$/ }),
    );

    return getCreditAdjacentField({
      draft: undefined,
      locale: 'en',
      valueStoreKey: 'extraValues',
      componentName: 'figure',
      keyPath: `body:c1:${fileFieldName}`,
    })?.replace;
  };

  test('replaces the credits of a built-in image component', () => {
    expect(
      getCreditAdjacentField({
        draft: undefined,
        locale: 'en',
        valueStoreKey: 'extraValues',
        componentName: 'image',
        keyPath: 'body:c1:src',
      }),
    ).toEqual({ valueStoreKey: 'extraValues', keyPath: 'body:c1:caption', replace: true });
  });

  test('replaces the credits next to the only single-file field', () => {
    expect(getReplace([{ name: 'photo', widget: 'image' }, { name: 'caption' }])).toBe(true);
  });

  test('adds the credits next to a multiple-file field or several file fields', () => {
    expect(
      getReplace([{ name: 'photo', widget: 'image', multiple: true }, { name: 'caption' }]),
    ).toBe(false);
    expect(
      getReplace([
        { name: 'photo', widget: 'image' },
        { name: 'thumb', widget: 'file' },
        { name: 'caption' },
      ]),
    ).toBe(false);
  });
});

describe('insertCreditAdjacent() in a component', () => {
  test('sets the credits as the caption, on a single line', () => {
    const draft = /** @type {EntryDraft} */ (/** @type {unknown} */ ({ extraValues: {} }));

    insertCreditAdjacent({
      draft,
      locale: 'en',
      target: { valueStoreKey: 'extraValues', keyPath: 'body:c1:caption', replace: true },
      credit: ` ${UNSPLASH_CREDIT} \n\nPhoto by Melvin`,
    });

    expect(draft.extraValues.en).toEqual({
      'body:c1:caption': `${UNSPLASH_CREDIT} Photo by Melvin`,
    });
  });

  test('adds the credits after an existing caption', () => {
    const draft = /** @type {EntryDraft} */ (
      /** @type {unknown} */ ({ extraValues: { en: { 'body:c1:caption': 'A cow. ' } } })
    );

    insertCreditAdjacent({
      draft,
      locale: 'en',
      target: { valueStoreKey: 'extraValues', keyPath: 'body:c1:caption', replace: true },
      credit: 'Photo by M',
    });
    expect(draft.extraValues.en['body:c1:caption']).toBe('A cow. Photo by M');
  });

  test('replaces a credit already in the caption', () => {
    const pexels = '<a href="https://www.pexels.com/photo/1/">Photo by Jo on Pexels</a>';
    const pixabay = '<a href="https://pixabay.com/photos/2/">Photo by Al on Pixabay</a>';

    [UNSPLASH_CREDIT, pexels, pixabay].forEach((oldCredit) => {
      const draft = /** @type {EntryDraft} */ (
        /** @type {unknown} */ ({
          extraValues: {
            en: { 'body:c1:caption': `Photo by me. A cow. ${oldCredit}  Taken 2024.` },
          },
        })
      );

      insertCreditAdjacent({
        draft,
        locale: 'en',
        target: { valueStoreKey: 'extraValues', keyPath: 'body:c1:caption', replace: true },
        credit: pexels,
      });
      // The caption’s own text is kept, including a `Photo by` that isn’t a credit
      expect(draft.extraValues.en['body:c1:caption']).toBe(
        `Photo by me. A cow. Taken 2024. ${pexels}`,
      );
    });

    // A caption that is just a credit
    const draft = /** @type {EntryDraft} */ (
      /** @type {unknown} */ ({ extraValues: { en: { 'body:c1:caption': UNSPLASH_CREDIT } } })
    );

    insertCreditAdjacent({
      draft,
      locale: 'en',
      target: { valueStoreKey: 'extraValues', keyPath: 'body:c1:caption', replace: true },
      credit: pixabay,
    });
    expect(draft.extraValues.en['body:c1:caption']).toBe(pixabay);
  });

  test('keeps the credits already in the caption when not replacing them', () => {
    const draft = /** @type {EntryDraft} */ (
      /** @type {unknown} */ ({ extraValues: { en: { 'body:c1:caption': UNSPLASH_CREDIT } } })
    );

    insertCreditAdjacent({
      draft,
      locale: 'en',
      target: { valueStoreKey: 'extraValues', keyPath: 'body:c1:caption', replace: false },
      credit: 'Photo by M',
    });
    expect(draft.extraValues.en['body:c1:caption']).toBe(`${UNSPLASH_CREDIT} Photo by M`);
  });

  test('does nothing with an empty credit', () => {
    const draft = /** @type {EntryDraft} */ (
      /** @type {unknown} */ ({ extraValues: { en: { 'body:c1:caption': 'A cow.' } } })
    );

    insertCreditAdjacent({
      draft,
      locale: 'en',
      target: { valueStoreKey: 'extraValues', keyPath: 'body:c1:caption', replace: true },
      credit: '\n',
    });
    expect(draft.extraValues.en['body:c1:caption']).toBe('A cow.');
  });
});

describe('getCreditAdjacentField() in an Object field or a List item', () => {
  afterEach(() => {
    Object.keys(draftFields).forEach((key) => {
      delete draftFields[key];
    });
  });

  /** @type {StringField} */
  const credit = { name: 'credit', widget: 'string' };
  /** @type {Field} */
  const caption = { name: 'caption', widget: 'text' };

  test('returns nothing without a draft or outside the entry fields', () => {
    draftFields['hero.credit'] = credit;

    expect(
      getCreditAdjacentField({
        draft: undefined,
        locale: 'en',
        valueStoreKey: 'currentValues',
        keyPath: 'hero.image',
      }),
    ).toBeUndefined();
    expect(
      getCreditAdjacentField({
        draft: createDraft([]),
        locale: 'en',
        valueStoreKey: 'extraValues',
        keyPath: 'hero.image',
      }),
    ).toBeUndefined();
  });

  test('returns nothing for a top-level field or a List item holding the file', () => {
    draftFields.credit = credit;
    draftFields['images.credit'] = credit;

    ['image', 'images.0'].forEach((keyPath) => {
      expect(
        getCreditAdjacentField({
          draft: createDraft([]),
          locale: 'en',
          valueStoreKey: 'currentValues',
          keyPath,
        }),
      ).toBeUndefined();
    });
  });

  test('returns the Credit field next to the file field, preferred to the Caption field', () => {
    draftFields['slides.1.credit'] = credit;
    draftFields['slides.1.caption'] = caption;

    expect(
      getCreditAdjacentField({
        draft: createDraft([], { en: { 'slides.1.image': '' } }),
        locale: 'en',
        valueStoreKey: 'currentValues',
        keyPath: 'slides.1.image',
      }),
    ).toEqual({
      valueStoreKey: 'currentValues',
      keyPath: 'slides.1.credit',
      fieldConfig: credit,
      replace: false,
    });
    expect(vi.mocked(getField)).toHaveBeenCalledWith({
      keyPath: 'slides.1.credit',
      valueMap: { 'slides.1.image': '' },
    });
  });

  test('falls back to the Caption field', () => {
    draftFields['hero.caption'] = caption;

    expect(
      getCreditAdjacentField({
        draft: createDraft([], {}),
        locale: 'en',
        valueStoreKey: 'currentValues',
        keyPath: 'hero.image',
      }),
    ).toEqual({
      valueStoreKey: 'currentValues',
      keyPath: 'hero.caption',
      fieldConfig: caption,
      replace: false,
    });
  });

  test('falls back to the Caption field if the Credit field is hidden by its condition', () => {
    /** @type {Field} */
    const hiddenCredit = { ...credit, condition: { field: 'layout', eq: 'full' } };

    draftFields['hero.credit'] = hiddenCredit;
    draftFields['hero.caption'] = caption;

    expect(
      getCreditAdjacentField({
        draft: createDraft(
          [{ name: 'hero', widget: 'object', fields: [{ name: 'layout' }, hiddenCredit, caption] }],
          { en: { 'hero.layout': 'small', 'hero.credit': '', 'hero.caption': '' } },
        ),
        locale: 'en',
        valueStoreKey: 'currentValues',
        keyPath: 'hero.image',
      })?.keyPath,
    ).toBe('hero.caption');
  });

  test('skips a field that can’t take the credit', () => {
    /** @type {Field[]} */
    const fields = [
      { name: 'credit', widget: 'markdown' },
      { name: 'credit', readonly: true },
      { name: 'credit', widget: 'string', type: 'url' },
      { name: 'credit', type: 'email' },
      { name: 'credit', i18n: 'duplicate' },
      // Found for another key, e.g. the subfield of a List field with a single subfield
      { name: 'title', widget: 'string' },
    ];

    fields.forEach((field) => {
      draftFields['hero.credit'] = field;

      expect(
        getCreditAdjacentField({
          draft: createDraft([]),
          locale: 'de',
          valueStoreKey: 'currentValues',
          keyPath: 'hero.image',
        }),
      ).toBeUndefined();
    });

    // A field with the default type that is translated
    draftFields['hero.credit'] = { name: 'credit', i18n: true };

    expect(
      getCreditAdjacentField({
        draft: createDraft([]),
        locale: 'de',
        valueStoreKey: 'currentValues',
        keyPath: 'hero.image',
      }),
    ).toEqual({
      valueStoreKey: 'currentValues',
      keyPath: 'hero.credit',
      fieldConfig: draftFields['hero.credit'],
      replace: false,
    });
    expect(vi.mocked(getFieldLocaleAccess)).toHaveBeenCalledWith(
      expect.objectContaining({ keyPath: 'hero.credit', locale: 'de', valueMap: {} }),
    );
  });
});

describe('getCreditAdjacentField() replacing credits in an Object field or a List item', () => {
  afterEach(() => {
    Object.keys(draftFields).forEach((key) => {
      delete draftFields[key];
    });
  });

  /** @type {StringField} */
  const credit = { name: 'credit', widget: 'string' };

  /**
   * Find the field next to the given file field.
   * @param {string} keyPath Key path of the file field.
   * @param {Record<string, any>} [values] Values.
   * @returns {boolean | undefined} Whether the credits are replaced.
   */
  const getReplace = (keyPath, values = {}) =>
    getCreditAdjacentField({
      draft: createDraft([], { en: values }),
      locale: 'en',
      valueStoreKey: 'currentValues',
      keyPath,
    })?.replace;

  test('replaces the credits next to the only single-file field', () => {
    draftFields['slides.0'] = {
      name: 'slides',
      widget: 'list',
      fields: [{ name: 'image', widget: 'image' }, credit],
    };
    draftFields['slides.0.credit'] = credit;

    expect(getReplace('slides.0.image')).toBe(true);
  });

  test('replaces the credits in an Object field of the selected type', () => {
    draftFields.hero = {
      name: 'hero',
      widget: 'object',
      typeKey: 'kind',
      types: [
        { name: 'photo', fields: [{ name: 'image', widget: 'image' }, credit] },
        {
          name: 'pair',
          fields: [
            { name: 'image', widget: 'image' },
            { name: 'thumb', widget: 'file' },
          ],
        },
      ],
    };
    draftFields['hero.credit'] = credit;

    expect(getReplace('hero.image', { 'hero.kind': 'photo' })).toBe(true);
    expect(getReplace('hero.image', { 'hero.kind': 'pair' })).toBe(false);
    expect(getReplace('hero.image')).toBe(false);
  });

  test('adds the credits next to a multiple-file field or several file fields', () => {
    draftFields.hero = {
      name: 'hero',
      widget: 'object',
      fields: [{ name: 'images', widget: 'image', multiple: true }, credit],
    };
    draftFields['hero.credit'] = credit;
    expect(getReplace('hero.images')).toBe(false);

    draftFields.hero = {
      name: 'hero',
      widget: 'object',
      fields: [{ name: 'image', widget: 'image' }, { name: 'thumb', widget: 'image' }, credit],
    };
    expect(getReplace('hero.image')).toBe(false);
  });
});

describe('insertCreditAdjacent() in an Object field or a List item', () => {
  /** @type {StringField} */
  const fieldConfig = { name: 'credit', widget: 'string', i18n: true };

  test('adds the credits after the existing value, replacing an old credit', () => {
    const draft = createDraft([], {
      en: { 'hero.credit': `A cow. ${UNSPLASH_CREDIT}` },
    });

    insertCreditAdjacent({
      draft,
      locale: 'en',
      target: {
        valueStoreKey: 'currentValues',
        keyPath: 'hero.credit',
        fieldConfig,
        replace: true,
      },
      credit: 'Photo by M\nPhoto by N',
    });

    expect(vi.mocked(updateFieldValue)).toHaveBeenCalledWith({
      draft,
      valueStoreKey: 'currentValues',
      locale: 'en',
      keyPath: 'hero.credit',
      i18n: true,
      value: 'A cow. Photo by M Photo by N',
    });
  });

  test('keeps the credits already in the field when not replacing them', () => {
    const draft = createDraft([], { en: { 'hero.credit': `${UNSPLASH_CREDIT} ` } });

    insertCreditAdjacent({
      draft,
      locale: 'en',
      target: {
        valueStoreKey: 'currentValues',
        keyPath: 'hero.credit',
        fieldConfig,
        replace: false,
      },
      credit: 'Photo by M',
    });

    expect(vi.mocked(updateFieldValue)).toHaveBeenCalledWith(
      expect.objectContaining({ value: `${UNSPLASH_CREDIT} Photo by M` }),
    );
  });

  test('sets the credits as the value of a field without a value', () => {
    const draft = createDraft([], {});

    insertCreditAdjacent({
      draft,
      locale: 'en',
      target: {
        valueStoreKey: 'currentValues',
        keyPath: 'hero.credit',
        fieldConfig,
        replace: true,
      },
      credit: UNSPLASH_CREDIT,
    });

    expect(vi.mocked(updateFieldValue)).toHaveBeenCalledWith(
      expect.objectContaining({ value: UNSPLASH_CREDIT }),
    );
  });

  test('does nothing with an empty credit', () => {
    insertCreditAdjacent({
      draft: createDraft([]),
      locale: 'en',
      target: {
        valueStoreKey: 'currentValues',
        keyPath: 'hero.credit',
        fieldConfig,
        replace: true,
      },
      credit: ' \n',
    });

    expect(vi.mocked(updateFieldValue)).not.toHaveBeenCalled();
  });
});
