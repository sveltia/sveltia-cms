import { describe, expect, test } from 'vitest';

import { getEntryDateField, setEntryDate } from '$lib/services/contents/draft/entry-date';

/**
 * Create a draft of an entry collection with the given fields.
 * @param {any[]} fields Fields.
 * @param {Record<string, Record<string, any>>} [currentValues] Values by locale.
 * @returns {any} Draft.
 */
const createDraft = (fields, currentValues = { _default: {} }) => ({
  collection: { fields },
  defaultLocale: Object.keys(currentValues)[0],
  currentValues,
});

describe('getEntryDateField', () => {
  test.each(['date', 'publishDate', 'publish_date'])('finds a DateTime field named %s', (name) => {
    const field = { name, widget: 'datetime' };

    expect(getEntryDateField(createDraft([{ name: 'title' }, field]))).toBe(field);
  });

  test('finds it in a collection file', () => {
    const field = { name: 'date', widget: 'datetime' };

    expect(getEntryDateField({ ...createDraft([]), collectionFile: { fields: [field] } })).toBe(
      field,
    );
  });

  test.each([
    ['a field of another kind', { name: 'date', widget: 'string' }],
    ['a field by another name', { name: 'updated', widget: 'datetime' }],
    ['a date alone', { name: 'date', widget: 'datetime', type: 'date' }],
    ['a time alone', { name: 'date', widget: 'datetime', type: 'time' }],
    ['a field set on every save', { name: 'date', widget: 'datetime', auto_now: true }],
    ['a read-only field', { name: 'date', widget: 'datetime', readonly: true }],
  ])('skips %s', (_label, field) => {
    expect(getEntryDateField(createDraft([field]))).toBeUndefined();
  });

  test('takes a field only set when the entry is created', () => {
    const field = { name: 'date', widget: 'datetime', auto_now: ['create'] };

    expect(getEntryDateField(createDraft([field]))).toBe(field);
  });

  test('copes with a collection without fields', () => {
    expect(
      getEntryDateField(/** @type {any} */ ({ collection: {}, currentValues: {} })),
    ).toBeUndefined();
  });
});

describe('setEntryDate', () => {
  test('sets the date in every locale that has the field, as the field stores it', () => {
    const field = { name: 'date', widget: 'datetime', picker_utc: true };
    const draft = createDraft([field], { en: { date: '' }, fr: { date: '' }, de: {} });

    setEntryDate(draft, /** @type {any} */ (field), new Date('2026-12-20T09:00:00.000Z'));

    expect(draft.currentValues).toEqual({
      en: { date: '2026-12-20T09:00:00Z' },
      fr: { date: '2026-12-20T09:00:00Z' },
      de: {},
    });
  });

  test('sets it in the default locale even without a value there yet', () => {
    const field = { name: 'date', widget: 'datetime', picker_utc: true };
    const draft = createDraft([field], { en: {}, fr: {} });

    setEntryDate(draft, /** @type {any} */ (field), new Date('2026-12-20T09:00:00.000Z'));

    expect(draft.currentValues).toEqual({ en: { date: '2026-12-20T09:00:00Z' }, fr: {} });
  });

  test('follows the field’s format', () => {
    const field = {
      name: 'date',
      widget: 'datetime',
      format: 'YYYY-MM-DD HH:mm',
      picker_utc: true,
    };

    const draft = createDraft([field], { _default: { date: '' } });

    setEntryDate(draft, /** @type {any} */ (field), new Date('2026-12-20T09:00:00.000Z'));

    expect(draft.currentValues._default.date).toBe('2026-12-20 09:00');
  });
});
