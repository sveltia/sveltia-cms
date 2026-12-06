import { afterEach, describe, expect, test, vi } from 'vitest';

import {
  getAssetMetadataFields,
  getCustomFieldSearchText,
  getFieldEditValue,
  getFieldValue,
  getFieldValueLabel,
  getSelectOptions,
  parseNumberText,
} from '$lib/services/assets/metadata-fields';
import { getDefaultMediaLibraryOptions } from '$lib/services/integrations/media-libraries/default';

vi.mock('@sveltia/i18n', async () =>
  (await import('$lib/test/i18n')).createI18nMock({ values: true }),
);
vi.mock('$lib/services/integrations/media-libraries/default', () => ({
  getDefaultMediaLibraryOptions: vi.fn(() => ({ config: {} })),
}));

const FIELDS = [
  { name: 'location', label: 'Location', i18n: true },
  { name: 'notes', widget: 'text', label: '' },
  { name: 'year', widget: 'number', i18n: true },
  { name: 'featured', widget: 'boolean' },
  {
    name: 'mood',
    widget: 'select',
    options: [
      'calm',
      { label: 'Lively', value: 'lively' },
      { value: 'dark' },
      { label: '', value: 'bright' },
      { label: 'X' },
      1,
      // Listed already, or the empty value meaning no option is selected
      'calm',
      { label: 'None', value: '' },
    ],
  },
  // Defined already
  { name: 'location', widget: 'text' },
];

describe('getAssetMetadataFields()', () => {
  afterEach(() => {
    vi.mocked(getDefaultMediaLibraryOptions).mockReturnValue(/** @type {any} */ ({ config: {} }));
  });

  test('gets the custom properties with their defaults filled in', () => {
    expect(getAssetMetadataFields()).toEqual([]);

    vi.mocked(getDefaultMediaLibraryOptions).mockReturnValue(
      /** @type {any} */ ({ config: { fields: FIELDS } }),
    );

    const fields = getAssetMetadataFields();

    expect(fields).toEqual([
      { name: 'location', label: 'Location', widget: 'string', i18n: true, options: [] },
      { name: 'notes', label: 'notes', widget: 'text', i18n: false, options: [] },
      // Only text can be localized
      { name: 'year', label: 'year', widget: 'number', i18n: false, options: [] },
      { name: 'featured', label: 'featured', widget: 'boolean', i18n: false, options: [] },
      {
        name: 'mood',
        label: 'mood',
        widget: 'select',
        i18n: false,
        options: [
          { label: 'calm', value: 'calm' },
          { label: 'Lively', value: 'lively' },
          { label: 'dark', value: 'dark' },
          { label: 'bright', value: 'bright' },
        ],
      },
    ]);
    // Made once for the same configuration
    expect(getAssetMetadataFields()).toBe(fields);
  });
});

describe('getFieldValue()', () => {
  test('gets an own value only', () => {
    expect(getFieldValue({ year: 2024 }, 'year')).toBe(2024);
    expect(getFieldValue({}, 'year')).toBe(undefined);
    expect(getFieldValue(undefined, 'year')).toBe(undefined);
    // Not a built-in method
    expect(getFieldValue({}, 'constructor')).toBe(undefined);
    expect(getFieldValue({ constructor: 'Jane' }, 'constructor')).toBe('Jane');
  });
});

describe('getFieldValueLabel()', () => {
  const field = /** @type {any} */ ({
    widget: 'select',
    options: [{ label: 'Lively', value: 'lively' }],
  });

  test('gets the text to show for a value', () => {
    expect(getFieldValueLabel(field, 'lively')).toBe('Lively');
    expect(getFieldValueLabel(field, 'dark')).toBe('dark');
    expect(getFieldValueLabel({ ...field, widget: 'number' }, 2024)).toBe('2024');
    expect(getFieldValueLabel({ ...field, widget: 'boolean' }, true)).toBe('boolean.true');
  });
});

describe('getFieldEditValue()', () => {
  /**
   * Create a property.
   * @param {string} widget Type.
   * @param {boolean} [i18n] Whether it’s localized.
   * @returns {any} Property.
   */
  const field = (widget, i18n = false) => ({ name: 'x', label: 'X', widget, i18n, options: [] });
  const locales = ['en', 'ja'];

  test('gets text keyed by locale for a localized property', () => {
    expect(
      getFieldEditValue(field('string', true), { en: 'A barn', de: 'x', ja: 3 }, locales),
    ).toEqual({ en: 'A barn', ja: '' });
    expect(getFieldEditValue(field('text', true), undefined, locales)).toEqual({ en: '', ja: '' });
    // Text that isn’t localized yet goes in the first locale
    expect(getFieldEditValue(field('string', true), 'Hokkaido', locales)).toEqual({
      en: 'Hokkaido',
      ja: '',
    });
    expect(getFieldEditValue(field('string', true), 2024, locales)).toEqual({
      en: '2024',
      ja: '',
    });
  });

  test('gets a boolean, or nothing, for a boolean property', () => {
    expect(getFieldEditValue(field('boolean'), true, locales)).toBe(true);
    expect(getFieldEditValue(field('boolean'), false, locales)).toBe(false);
    expect(getFieldEditValue(field('boolean'), 'yes', locales)).toBe(undefined);
  });

  test('gets text for any other property', () => {
    expect(getFieldEditValue(field('number'), 2024, locales)).toBe('2024');
    expect(getFieldEditValue(field('string'), 'Hokkaido', locales)).toBe('Hokkaido');
    expect(getFieldEditValue(field('select'), undefined, locales)).toBe('');
    // The text of the first locale, or the first text there is, of a property no longer localized
    expect(getFieldEditValue(field('string'), { ja: '納屋', en: 'A barn' }, locales)).toBe(
      'A barn',
    );
    expect(getFieldEditValue(field('string'), { de: 'Eine Scheune' }, locales)).toBe(
      'Eine Scheune',
    );
    expect(getFieldEditValue(field('string'), { en: 1 }, locales)).toBe('');
  });
});

describe('parseNumberText()', () => {
  test('reads a decimal number only', () => {
    expect(parseNumberText(' 2024 ')).toBe(2024);
    expect(parseNumberText('-12.5')).toBe(-12.5);
    expect(parseNumberText('+.5')).toBe(0.5);
    expect(parseNumberText('3.')).toBe(3);
    expect(parseNumberText('1e3')).toBe(1000);
    expect(parseNumberText('0')).toBe(0);
    expect(parseNumberText('－２０２４．５')).toBe(-2024.5);
    expect(parseNumberText(' ')).toBe(undefined);
    ['0x1F', '0b11', '0o7', 'two', '1,5', 'Infinity', '1e999', '.', '-'].forEach((text) => {
      expect(parseNumberText(text)).toBeNaN();
    });
  });
});

describe('getSelectOptions()', () => {
  const field = /** @type {any} */ ({ options: [{ label: 'Lively', value: 'lively' }] });

  test('adds a stored value that isn’t one of the options', () => {
    expect(getSelectOptions(field, 'lively')).toBe(field.options);
    expect(getSelectOptions(field, '')).toBe(field.options);
    expect(getSelectOptions(field, undefined)).toBe(field.options);
    expect(getSelectOptions(field, 3)).toBe(field.options);
    expect(getSelectOptions(field, 'stormy')).toEqual([
      { label: 'Lively', value: 'lively' },
      { label: 'stormy', value: 'stormy' },
    ]);
  });
});

describe('getCustomFieldSearchText()', () => {
  afterEach(() => {
    vi.mocked(getDefaultMediaLibraryOptions).mockReturnValue(/** @type {any} */ ({ config: {} }));
  });

  test('gets the text values and the labels of the options', () => {
    vi.mocked(getDefaultMediaLibraryOptions).mockReturnValue(
      /** @type {any} */ ({ config: { fields: FIELDS } }),
    );

    expect(getCustomFieldSearchText(undefined)).toEqual([]);
    expect(
      getCustomFieldSearchText({
        location: { en: 'Hokkaido', ja: '北海道' },
        notes: 'Shot at dawn',
        year: 2024,
        featured: true,
        mood: 'lively',
        unknown: 'not defined',
      }),
    ).toEqual(['Hokkaido', '北海道', 'Shot at dawn', 'lively', 'Lively']);
  });

  test('uses the given properties instead of reading the configuration', () => {
    const fields = getAssetMetadataFields();

    expect(fields).toEqual([]);

    vi.mocked(getDefaultMediaLibraryOptions).mockReturnValue(
      /** @type {any} */ ({ config: { fields: FIELDS } }),
    );

    // The given empty list wins over the configured properties
    expect(getCustomFieldSearchText({ notes: 'Shot at dawn' }, fields)).toEqual([]);
    expect(getCustomFieldSearchText({ notes: 'Shot at dawn' })).toEqual(['Shot at dawn']);
  });
});
