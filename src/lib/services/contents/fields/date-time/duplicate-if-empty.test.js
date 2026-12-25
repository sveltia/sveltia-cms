// @vitest-environment happy-dom

import { describe, expect, test, vi } from 'vitest';

import { expandDateTimeField } from '$lib/services/config/date-time-fields';
import { normalizeContentMap } from '$lib/services/contents/draft/create/normalize';
import { copyMirroredValues } from '$lib/services/contents/draft/create/partial-content';
import { createProxy } from '$lib/services/contents/draft/create/proxy.svelte';
import { resetField } from '$lib/services/contents/draft/update/reset';
import { initTestConfig } from '$lib/test/config';

import { setDateTimeValue, setTimeZone } from './draft';

const NY = 'America/New_York';
const TOKYO = 'Asia/Tokyo';
const EN_DATE = '2027-03-01T14:30:00-05:00';
const PAIR = { 'start.datetime': EN_DATE, 'start.tz': NY };
const LOCALES = ['en', 'fr'];

/**
 * Get the raw field.
 * @param {Record<string, any>} [options] Field options.
 * @returns {any} Field.
 */
const rawField = (options = {}) => ({
  name: 'start',
  widget: 'datetime',
  input_timezone: NY,
  i18n: 'duplicate_if_empty',
  fields: ['datetime', { name: 'tz', property: 'timezone' }],
  ...options,
});

/**
 * Set up a draft holding the field in two locales.
 * @param {object} args Arguments.
 * @param {Record<string, any>} [args.options] Field options.
 * @param {any} [args.output] `output` option.
 * @param {Record<string, any>} [args.en] Values of the default locale.
 * @param {Record<string, any>} [args.fr] Values of the other locale.
 * @returns {Promise<any>} Draft, field, targets and value maps.
 */
const createDraft = async ({ options = {}, output = undefined, en = {}, fr = {} }) => {
  vi.stubGlobal('isSecureContext', true);

  await initTestConfig({
    output,
    i18n: { structure: 'multiple_files', locales: LOCALES },
    collections: [
      { name: 'posts', folder: 'content/posts', i18n: true, fields: [rawField(options)] },
    ],
  });

  const fieldConfig = expandDateTimeField(rawField(options));

  const draft = /** @type {any} */ ({
    createdAt: 1,
    isNew: true,
    isIndexFile: false,
    collectionName: 'posts',
    collection: { name: 'posts', _i18n: { defaultLocale: 'en', allLocales: LOCALES } },
    fields: [fieldConfig],
    defaultLocale: 'en',
    currentValues: {},
    extraValues: { en: {}, fr: {} },
    validities: { en: {}, fr: {} },
    validationMessages: { en: {}, fr: {} },
    files: {},
  });

  draft.currentValues.en = createProxy({ draft, locale: 'en', target: { ...en } });
  draft.currentValues.fr = createProxy({ draft, locale: 'fr', target: { ...fr } });

  return {
    draft,
    fieldConfig,
    target: { draft, locale: 'en', keyPath: 'start', fieldConfig },
    en: draft.currentValues.en,
    fr: draft.currentValues.fr,
  };
};

describe('a date and its time zone with the `duplicate_if_empty` strategy', () => {
  test('follow the default locale together', async () => {
    const { target, fr } = await createDraft({ en: { ...PAIR }, fr: { ...PAIR } });

    setTimeZone({ ...target, timeZone: TOKYO });

    expect({ ...fr }).toEqual({
      'start.datetime': '2027-03-01T14:30:00+09:00',
      'start.tz': TOKYO,
    });
  });

  test('are both left alone in a locale with a date of its own', async () => {
    const own = { 'start.datetime': '2027-03-02T09:00:00-05:00', 'start.tz': NY };
    const { target, fr } = await createDraft({ en: { ...PAIR }, fr: { ...own } });

    setTimeZone({ ...target, timeZone: TOKYO });

    expect({ ...fr }).toEqual(own);
  });

  test('are both left alone in a locale with a zone of its own', async () => {
    const own = { 'start.datetime': '2027-03-01', 'start.tz': TOKYO };

    const { target, fr } = await createDraft({
      options: { time_format: false },
      en: { 'start.datetime': '2027-03-01', 'start.tz': NY },
      fr: { ...own },
    });

    setDateTimeValue({ ...target, value: '2027-03-05', timeZone: NY });

    expect({ ...fr }).toEqual(own);
  });

  test('are both left alone in a locale with a date but no zone', async () => {
    const own = { 'start.datetime': EN_DATE, 'start.tz': '' };
    const { target, fr } = await createDraft({ en: { ...PAIR }, fr: { ...own } });

    setTimeZone({ ...target, timeZone: TOKYO });

    expect({ ...fr }).toEqual(own);
  });

  test('are cleared together in a required field', async () => {
    const { target, fr } = await createDraft({ en: { ...PAIR }, fr: { ...PAIR } });

    setDateTimeValue({ ...target, value: '' });

    expect({ ...fr }).toEqual({ 'start.datetime': '', 'start.tz': '' });
  });

  test('are removed together from an optional field, and added back', async () => {
    const { target, fr } = await createDraft({
      options: { required: false },
      en: { ...PAIR },
      fr: { ...PAIR },
    });

    setDateTimeValue({ ...target, value: '' });

    expect({ ...fr }).toEqual({ start: null });

    setDateTimeValue({ ...target, value: '2027-04-01T10:00:00-04:00', timeZone: NY });

    expect({ ...fr }).toEqual({
      'start.datetime': '2027-04-01T10:00:00-04:00',
      'start.tz': NY,
    });
  });

  test('are not written to a removed object while empty', async () => {
    const { target, fr } = await createDraft({
      options: { required: false },
      en: { ...PAIR },
      fr: { start: null },
    });

    setDateTimeValue({ ...target, value: '' });

    expect({ ...fr }).toEqual({ start: null });
  });

  test('leave a date without a time zone to be removed on its own', async () => {
    const { target, fr } = await createDraft({
      options: { required: false, fields: ['datetime'] },
      en: { 'start.datetime': EN_DATE },
      fr: { 'start.datetime': EN_DATE },
    });

    setDateTimeValue({ ...target, value: '' });

    expect({ ...fr }).toEqual({ start: null });
  });

  test('take the first date along with its zone', async () => {
    const { target, fr } = await createDraft({
      options: { required: false },
      en: { start: null },
      fr: { start: null },
    });

    setDateTimeValue({ ...target, value: EN_DATE, timeZone: NY });

    expect({ ...fr }).toEqual(PAIR);
  });

  test('take the first date of a field without a time zone', async () => {
    const { target, fr } = await createDraft({
      options: { required: false, fields: ['datetime'] },
      en: { start: null },
      fr: { start: null },
    });

    setDateTimeValue({ ...target, value: EN_DATE });

    expect({ ...fr }).toEqual({ 'start.datetime': EN_DATE });
  });

  test('are added to a locale where the field is left unset, unless empty', async () => {
    const { draft, target, fr } = await createDraft({
      options: { required: false },
      output: { unset_optional_fields: true },
    });

    draft.currentValues.en['start.datetime'] = '';

    expect({ ...fr }).toEqual({});

    setDateTimeValue({ ...target, value: EN_DATE, timeZone: NY });

    expect({ ...fr }).toEqual(PAIR);
  });

  test('keep a date without a zone as it is when the entry is opened', async () => {
    const { fieldConfig } = await createDraft({});
    const contentMap = { en: { ...PAIR }, fr: { 'start.datetime': EN_DATE } };

    normalizeContentMap({ fields: [fieldConfig], contentMap, defaultLocale: 'en' });

    expect(contentMap.fr).toEqual({ 'start.datetime': EN_DATE, 'start.tz': '' });
  });

  test('keep a zone without a date as it is when the entry is opened', async () => {
    const { fieldConfig } = await createDraft({});
    const contentMap = { en: { ...PAIR }, fr: { 'start.datetime': '', 'start.tz': TOKYO } };

    normalizeContentMap({ fields: [fieldConfig], contentMap, defaultLocale: 'en' });

    expect(contentMap.fr).toEqual({ 'start.datetime': '', 'start.tz': TOKYO });
  });

  test('are copied together to a locale that has neither when the entry is opened', async () => {
    const { fieldConfig } = await createDraft({});
    const contentMap = { en: { ...PAIR }, fr: { 'start.datetime': '', 'start.tz': '' } };

    normalizeContentMap({ fields: [fieldConfig], contentMap, defaultLocale: 'en' });

    expect(contentMap.fr).toEqual(PAIR);
  });

  test('are copied together to the items of a paired list only when it has neither', async () => {
    const start = rawField();
    const list = { name: 'events', widget: 'list', i18n: true, fields: [start] };

    vi.stubGlobal('isSecureContext', true);
    await initTestConfig({
      i18n: { structure: 'multiple_files', locales: LOCALES },
      collections: [
        { name: 'posts', folder: 'content/posts', i18n: true, fields: [structuredClone(list)] },
      ],
    });

    const defaultContent = {
      'events.0.start.datetime': EN_DATE,
      'events.0.start.tz': NY,
      'events.1.start.datetime': EN_DATE,
      'events.1.start.tz': NY,
    };

    const content = { 'events.0.start.datetime': '2027-03-02T09:00:00-05:00' };

    copyMirroredValues({
      content,
      defaultContent,
      names: ['events'],
      locale: 'fr',
      defaultLocale: 'en',
      getFieldArgs: { collectionName: 'posts' },
    });

    expect(content).toEqual({
      'events.0.start.datetime': '2027-03-02T09:00:00-05:00',
      'events.1.start.datetime': EN_DATE,
      'events.1.start.tz': NY,
    });
  });

  test.each([
    ['a date of its own', { 'start.datetime': '2027-05-01T10:00:00-04:00' }, {}],
    ['nothing', {}, { 'start.datetime': '2027-05-01T10:00:00-04:00', 'start.tz': NY }],
  ])('take the provided values together in a locale with %s', async (_label, fr, fallback) => {
    const { draft, fieldConfig } = await createDraft({
      en: { ...PAIR },
      fr: { 'start.datetime': '2027-06-01T10:00:00-04:00', 'start.tz': TOKYO },
    });

    draft.defaultValues = {
      en: { 'start.datetime': '2027-05-01T10:00:00-04:00', 'start.tz': NY },
      fr,
    };

    resetField({ draft, fieldConfig, keyPath: 'start', locale: 'fr', action: 'restore' });

    expect({ ...draft.currentValues.fr }).toMatchObject({ ...fr, ...fallback });
    expect(draft.currentValues.fr['start.tz']).toBe(
      /** @type {Record<string, string>} */ (fallback)['start.tz'] ?? '',
    );
  });
});
