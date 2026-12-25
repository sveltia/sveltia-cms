// @vitest-environment happy-dom

import { describe, expect, test, vi } from 'vitest';

import { expandDateTimeField } from '$lib/services/config/date-time-fields';
import { createProxy } from '$lib/services/contents/draft/create/proxy.svelte';
import { initTestConfig } from '$lib/test/config';

import { getDefaultTimeZone, matchTimeZone } from './default-zone';
import { getInputTimeZone, getTimeZoneChoices, setDateTimeValue, setTimeZone } from './draft';
import { getDateTimeSubFields } from './properties';

/**
 * Get the expanded field.
 * @param {Record<string, any>} [options] Field options.
 * @returns {any} Field.
 */
const expand = (options = {}) =>
  expandDateTimeField({
    name: 'start',
    widget: 'datetime',
    input_timezone: 'America/New_York',
    fields: ['datetime', { name: 'tz', property: 'timezone' }],
    ...options,
  });

/**
 * Set up a draft holding the field.
 * @param {object} [args] Arguments.
 * @param {Record<string, any>} [args.options] Field options.
 * @param {Record<string, Record<string, any>>} [args.values] Values in each locale.
 * @returns {Promise<{ draft: any, fieldConfig: any, target: any }>} Draft, field and target.
 */
const createTarget = async ({ options = {}, values = { en: {} } } = {}) => {
  vi.stubGlobal('isSecureContext', true);

  const fieldConfig = expand(options);
  const locales = Object.keys(values);

  await initTestConfig({
    ...(locales.length > 1 ? { i18n: { structure: 'multiple_files', locales } } : {}),
    collections: [
      {
        name: 'posts',
        folder: 'content/posts',
        i18n: locales.length > 1,
        fields: [
          {
            name: 'start',
            widget: 'datetime',
            input_timezone: 'America/New_York',
            fields: ['datetime', { name: 'tz', property: 'timezone' }],
            ...options,
          },
        ],
      },
    ],
  });

  const draft = /** @type {any} */ ({
    createdAt: 1,
    isNew: true,
    isIndexFile: false,
    collectionName: 'posts',
    collection: { name: 'posts', _i18n: { defaultLocale: locales[0], allLocales: locales } },
    fields: [fieldConfig],
    defaultLocale: locales[0],
    currentValues: {},
    extraValues: Object.fromEntries(locales.map((locale) => [locale, {}])),
    validities: Object.fromEntries(locales.map((locale) => [locale, {}])),
    validationMessages: Object.fromEntries(locales.map((locale) => [locale, {}])),
    files: {},
  });

  Object.entries(values).forEach(([locale, target]) => {
    draft.currentValues[locale] = createProxy({ draft, locale, target: { ...target } });
  });

  return {
    draft,
    fieldConfig,
    target: { draft, locale: locales[0], keyPath: 'start', fieldConfig },
  };
};

describe('getDateTimeSubFields()', () => {
  test('gets both subfields, or only the date', () => {
    expect(getDateTimeSubFields(expand())).toMatchObject({
      dateTimeField: { name: 'datetime' },
      timeZoneField: { name: 'tz' },
    });
    expect(getDateTimeSubFields(expand({ fields: ['datetime'] })).timeZoneField).toBeUndefined();
  });
});

describe('getDefaultTimeZone()', () => {
  test.each([
    [{}, 'America/New_York'],
    [{ input_timezone: 'utc' }, 'UTC'],
    [{ fields: ['datetime'] }, undefined],
    // The first of the options, if the initial one isn’t listed
    [{ fields: [{ name: 'tz', property: 'timezone', options: ['Asia/Tokyo'] }] }, 'Asia/Tokyo'],
    // Listed under a legacy name
    [
      {
        input_timezone: 'Asia/Calcutta',
        fields: [{ name: 'tz', property: 'timezone', options: ['Asia/Kolkata'] }],
      },
      'Asia/Kolkata',
    ],
    [{ fields: [{ name: 'tz', property: 'timezone', options: ['Nowhere'] }] }, undefined],
  ])('gets the zone for %j', (options, expected) => {
    expect(getDefaultTimeZone(expand(options))).toBe(expected);
  });
});

describe('getDefaultTimeZone() without a browser time zone', () => {
  test('tells none', () => {
    const spy = vi
      .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
      .mockReturnValue(/** @type {any} */ ({}));

    expect(getDefaultTimeZone(expand({ input_timezone: 'local' }))).toBeUndefined();
    spy.mockRestore();
  });
});

describe('getInputTimeZone()', () => {
  const fieldConfig = expand();

  test.each([
    ['2027-03-01T10:00', 'Asia/Tokyo', 'Asia/Tokyo'],
    ['', 'Asia/Tokyo', 'Asia/Tokyo'],
    ['', '', 'America/New_York'],
    [undefined, undefined, 'America/New_York'],
    ['2027-03-01T10:00', '', undefined],
  ])('gets the zone for the date %j and zone %j', (value, storedZone, expected) => {
    expect(getInputTimeZone({ fieldConfig, value, storedZone })).toBe(expected);
  });
});

describe('matchTimeZone()', () => {
  const field = /** @type {any} */ (getDateTimeSubFields(expand()).timeZoneField);
  const restricted = /** @type {any} */ ({ ...field, options: ['Asia/Kolkata'] });

  test('takes a valid name, using the listed one', () => {
    expect(matchTimeZone(field, 'Asia/Tokyo')).toBe('Asia/Tokyo');
    expect(matchTimeZone(field, 'Etc/GMT+5')).toBe('Etc/GMT+5');
    expect(matchTimeZone(restricted, 'Asia/Calcutta')).toBe('Asia/Kolkata');
  });

  test('rejects an invalid or unlisted name', () => {
    expect(matchTimeZone(field, 'Nowhere')).toBeUndefined();
    expect(matchTimeZone(field, 5)).toBeUndefined();
    expect(matchTimeZone(restricted, 'Asia/Tokyo')).toBeUndefined();
  });
});

describe('getTimeZoneChoices()', () => {
  const field = /** @type {any} */ (getDateTimeSubFields(expand()).timeZoneField);
  const restricted = /** @type {any} */ ({ ...field, options: ['Asia/Kolkata'] });

  test('selects the option of the stored zone', () => {
    expect(getTimeZoneChoices(restricted, undefined)).toEqual({
      zones: ['Asia/Kolkata'],
      selected: undefined,
    });
    expect(getTimeZoneChoices(restricted, '').selected).toBeUndefined();
    expect(getTimeZoneChoices(restricted, 'Asia/Calcutta').selected).toBe('Asia/Kolkata');
  });

  test('adds a stored zone that isn’t listed', () => {
    expect(getTimeZoneChoices(restricted, 'Nowhere')).toEqual({
      zones: ['Nowhere', 'Asia/Kolkata'],
      selected: 'Nowhere',
    });
  });
});

describe('setDateTimeValue()', () => {
  test('writes the zone along with the first date, replacing an empty optional object', async () => {
    const { draft, target } = await createTarget({
      options: { required: false },
      values: { en: { start: null } },
    });

    setDateTimeValue({ ...target, value: '2027-03-01T10:00:00-05:00', timeZone: 'Asia/Tokyo' });

    expect({ ...draft.currentValues.en }).toEqual({
      'start.datetime': '2027-03-01T10:00:00-05:00',
      'start.tz': 'Asia/Tokyo',
    });
  });

  test('keeps a stored zone, and writes none for a date without one', async () => {
    const { draft, target } = await createTarget({
      values: { en: { 'start.datetime': '2027-03-01T10:00:00', 'start.tz': '' } },
    });

    setDateTimeValue({ ...target, value: '2027-03-02T10:00:00', timeZone: 'Asia/Tokyo' });
    expect(draft.currentValues.en['start.tz']).toBe('');

    draft.currentValues.en['start.tz'] = 'Europe/Paris';
    draft.currentValues.en['start.datetime'] = '';
    setDateTimeValue({ ...target, value: '2027-03-03T10:00:00', timeZone: 'Asia/Tokyo' });
    expect(draft.currentValues.en['start.tz']).toBe('Europe/Paris');
  });

  test('writes only the date for a field without a zone', async () => {
    const { draft, target } = await createTarget({
      options: { fields: ['datetime'] },
      values: { en: { 'start.datetime': '' } },
    });

    setDateTimeValue({ ...target, value: '2027-03-01T10:00', timeZone: 'Asia/Tokyo' });
    expect({ ...draft.currentValues.en }).toEqual({ 'start.datetime': '2027-03-01T10:00' });

    setDateTimeValue({ ...target, value: '' });
    expect({ ...draft.currentValues.en }).toEqual({ 'start.datetime': '' });
  });

  test('clears the zone with the date of a required field', async () => {
    const { draft, target } = await createTarget({
      values: { en: { 'start.datetime': '2027-03-01T10:00', 'start.tz': 'Asia/Tokyo' } },
    });

    setDateTimeValue({ ...target, value: '' });

    expect({ ...draft.currentValues.en }).toEqual({ 'start.datetime': '', 'start.tz': '' });
  });

  test('removes an optional field left without a date', async () => {
    const { draft, target } = await createTarget({
      options: { required: false },
      values: { en: { 'start.datetime': '2027-03-01T10:00', 'start.tz': 'Asia/Tokyo' } },
    });

    setDateTimeValue({ ...target, value: '' });

    expect({ ...draft.currentValues.en }).toEqual({ start: null });
  });

  test('does nothing when there’s nothing to clear', async () => {
    const { draft, target } = await createTarget({ values: { en: { start: null } } });

    setDateTimeValue({ ...target, value: '' });

    expect({ ...draft.currentValues.en }).toEqual({ start: null });
  });

  test('writes both to the other locales of a duplicated field', async () => {
    const { draft, target } = await createTarget({
      options: { required: false, i18n: 'duplicate' },
      values: { en: { start: null }, fr: { start: null } },
    });

    setDateTimeValue({ ...target, value: '2027-03-01T10:00:00', timeZone: 'Asia/Tokyo' });

    expect({ ...draft.currentValues.fr }).toEqual({
      'start.datetime': '2027-03-01T10:00:00',
      'start.tz': 'Asia/Tokyo',
    });
  });

  test('adds the object to a locale that lacks it', async () => {
    const { draft, target } = await createTarget({
      options: { required: false, i18n: 'duplicate' },
      values: {
        en: { 'start.datetime': '2027-03-01T10:00:00', 'start.tz': 'Asia/Tokyo' },
        fr: { start: null },
      },
    });

    setDateTimeValue({ ...target, value: '2027-03-02T10:00:00', timeZone: 'Asia/Tokyo' });

    expect(draft.currentValues.fr['start.datetime']).toBe('2027-03-02T10:00:00');
    expect(draft.currentValues.fr.start).toBeUndefined();
  });

  test('writes to the values of an editor component', async () => {
    const { draft, fieldConfig } = await createTarget();

    setDateTimeValue({
      draft,
      locale: 'en',
      valueStoreKey: 'extraValues',
      keyPath: 'body:c1:start',
      fieldConfig,
      value: '2027-03-01T10:00',
      timeZone: 'Asia/Tokyo',
    });

    expect(draft.extraValues.en).toMatchObject({
      'body:c1:start.datetime': '2027-03-01T10:00',
      'body:c1:start.tz': 'Asia/Tokyo',
    });
  });
});

describe('setTimeZone()', () => {
  test('keeps the wall-clock time of the date', async () => {
    const { draft, target } = await createTarget({
      values: {
        en: { 'start.datetime': '2027-03-01T14:30:00-05:00', 'start.tz': 'America/New_York' },
      },
    });

    setTimeZone({ ...target, timeZone: 'Asia/Tokyo' });

    expect({ ...draft.currentValues.en }).toEqual({
      'start.datetime': '2027-03-01T14:30:00+09:00',
      'start.tz': 'Asia/Tokyo',
    });
  });

  test('stores only the zone while a required date is empty', async () => {
    const { draft, target } = await createTarget({ values: { en: { 'start.datetime': '' } } });

    setTimeZone({ ...target, timeZone: 'Asia/Tokyo' });

    expect({ ...draft.currentValues.en }).toEqual({
      'start.datetime': '',
      'start.tz': 'Asia/Tokyo',
    });
  });

  test.each([
    ['cleared', { start: null }],
    ['left unset', {}],
  ])('doesn’t bring back the default date of a %s optional field', async (_label, values) => {
    const { draft, target } = await createTarget({
      options: { required: false, default: '{{now}}' },
      values: { en: values },
    });

    setTimeZone({ ...target, timeZone: 'Asia/Tokyo' });

    expect({ ...draft.currentValues.en }).toEqual(values);
  });

  test('doesn’t add a date to an object left empty', async () => {
    const { draft, target } = await createTarget({
      options: { required: false, default: '{{now}}' },
      values: { en: { start: {} } },
    });

    setTimeZone({ ...target, timeZone: 'Asia/Tokyo' });

    expect(draft.currentValues.en['start.datetime']).toBeUndefined();
  });

  test('adds the object to a locale that lacks it', async () => {
    const { draft, target } = await createTarget({
      options: { required: false, i18n: 'duplicate' },
      values: {
        en: { 'start.datetime': '2027-03-01T14:30:00-05:00', 'start.tz': 'America/New_York' },
        fr: { start: null },
      },
    });

    setTimeZone({ ...target, timeZone: 'Asia/Tokyo' });

    expect({ ...draft.currentValues.fr }).toEqual({
      'start.datetime': '2027-03-01T14:30:00+09:00',
      'start.tz': 'Asia/Tokyo',
    });
  });

  test('does nothing for a field without a zone', async () => {
    const { draft, target } = await createTarget({
      options: { fields: ['datetime'] },
      values: { en: { start: null } },
    });

    setTimeZone({ ...target, timeZone: 'Asia/Tokyo' });

    expect({ ...draft.currentValues.en }).toEqual({ start: null });
  });
});
