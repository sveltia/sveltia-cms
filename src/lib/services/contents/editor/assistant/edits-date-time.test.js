// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { expandDateTimeField } from '$lib/services/config/date-time-fields';
import { createProxy } from '$lib/services/contents/draft/create/proxy.svelte';
import { fieldConfigCacheMap } from '$lib/services/contents/entry/fields';
import { getSnapshot } from '$lib/services/utils/state.svelte';

import { describeFields } from './context';
import { applyEdit, createEdits, getEditState, undoEdit } from './edits';

const { collection } = vi.hoisted(() => ({
  collection: /** @type {any} */ ({ name: 'posts', _type: 'entry', fields: [] }),
}));

vi.mock('$lib/services/contents/collection', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  getCollection: vi.fn(() => collection),
}));

/**
 * Create a draft holding a date with a time zone.
 * @param {Record<string, any>} values Values.
 * @param {any[]} [zones] Time zone options.
 * @param {any[]} [fields] `fields` option.
 * @param {Record<string, any>} [options] Other field options.
 * @returns {any} Draft.
 */
const createDraft = (values, zones = undefined, fields = undefined, options = {}) => {
  collection.fields = [
    expandDateTimeField({
      name: 'start',
      widget: 'datetime',
      required: false,
      input_timezone: 'America/New_York',
      fields: fields ?? ['datetime', { name: 'tz', property: 'timezone', options: zones }],
      ...options,
    }),
  ];
  collection._i18n = {
    i18nEnabled: false,
    allLocales: ['_default'],
    initialLocales: ['_default'],
    defaultLocale: '_default',
    canonicalSlug: { key: 'translationKey' },
  };

  const draft = /** @type {any} */ ({
    createdAt: 1,
    isNew: false,
    isIndexFile: false,
    collection,
    collectionName: 'posts',
    fields: collection.fields,
    defaultLocale: '_default',
    currentLocales: { _default: true },
    currentValues: {},
    extraValues: { _default: {} },
    validities: { _default: {} },
    validationMessages: { _default: {} },
    files: {},
  });

  draft.currentValues._default = createProxy({ draft, locale: '_default', target: values });

  return draft;
};

/**
 * Create the changes proposed in an answer.
 * @param {any} draft Draft.
 * @param {[string, any][]} proposals Key paths and values.
 * @returns {any[]} Changes.
 */
const create = (draft, proposals) =>
  createEdits({
    draft,
    locale: '_default',
    proposals: proposals.map(([keyPath, value]) => ({ keyPath, value })),
    baseValues: getSnapshot(draft.currentValues),
    truncatedKeyPaths: [],
  });

/**
 * Put the field inside a List field.
 * @param {Record<string, any>} listValues Values.
 * @returns {any} Draft.
 */
const createListDraft = (listValues) => {
  const draft = createDraft(listValues);

  draft.fields = [{ name: 'events', widget: 'list', fields: draft.fields }];
  collection.fields = draft.fields;
  fieldConfigCacheMap.clear();

  return draft;
};

const NY = 'America/New_York';
const TOKYO = 'Asia/Tokyo';
/**
 * Get the values of a date with a time zone.
 * @returns {Record<string, string>} Values.
 */
const filled = () => ({ 'start.datetime': '2027-03-01T14:30:00-05:00', 'start.tz': NY });
/**
 * Get the values of a field without a date.
 * @returns {Record<string, string>} Values.
 */
const empty = () => ({ 'start.datetime': '', 'start.tz': '' });
/**
 * Get the values of the draft.
 * @param {any} draft Draft.
 * @returns {Record<string, any>} Values.
 */
const values = (draft) => ({ ...draft.currentValues._default });

describe('AI Assistant changes to a date with a time zone', () => {
  beforeEach(() => {
    fieldConfigCacheMap.clear();
  });

  test('converts a date in the stored zone', () => {
    const draft = createDraft({ 'start.datetime': '', 'start.tz': TOKYO });
    const [edit] = create(draft, [['start.datetime', '2027-03-01T10:00']]);

    expect(getEditState(draft, edit).value).toBe('2027-03-01T10:00:00+09:00');
  });

  test('writes the initial zone with the first date, and takes it back', () => {
    const draft = createDraft(empty());
    const [edit] = create(draft, [['start.datetime', '2027-03-01T10:00']]);

    applyEdit(draft, edit);
    expect(values(draft)).toEqual({
      'start.datetime': '2027-03-01T10:00:00-05:00',
      'start.tz': NY,
    });

    undoEdit(draft, edit);
    expect(values(draft)).toEqual(empty());
    expect(edit.status).toBe('proposed');
  });

  test('removes the date and the zone of an optional field, and takes them back', () => {
    const draft = createDraft(filled());
    const [edit] = create(draft, [['start.datetime', '']]);

    applyEdit(draft, edit);
    expect(values(draft)).toEqual({ start: null });
    expect(getEditState(draft, edit)).toMatchObject({ status: 'applied', canUndo: true });

    undoEdit(draft, edit);
    expect(values(draft)).toEqual(filled());
    expect(edit.status).toBe('proposed');
  });

  test('clears the zone with the date of a required field, and takes them back', () => {
    const draft = createDraft(filled(), undefined, undefined, { required: true });
    const [edit] = create(draft, [['start.datetime', '']]);

    applyEdit(draft, edit);
    expect(values(draft)).toEqual(empty());

    undoEdit(draft, edit);
    expect(values(draft)).toEqual(filled());
  });

  test('takes back a removed date that had no zone', () => {
    const initial = { 'start.datetime': '2027-03-01T14:30:00-05:00' };
    const draft = createDraft({ ...initial });
    const [edit] = create(draft, [['start.datetime', '']]);

    applyEdit(draft, edit);
    undoEdit(draft, edit);
    expect(values(draft)).toEqual({ ...initial, 'start.tz': '' });
  });

  test('keeps a zone picked by the user since the date was removed', () => {
    const draft = createDraft(filled());
    const [edit] = create(draft, [['start.datetime', '']]);

    applyEdit(draft, edit);
    delete draft.currentValues._default.start;
    Object.assign(draft.currentValues._default, {
      'start.datetime': '2027-05-01T09:00:00+09:00',
      'start.tz': TOKYO,
    });
    undoEdit(draft, edit);

    expect(values(draft)).toEqual({
      'start.datetime': '2027-03-01T14:30:00+09:00',
      'start.tz': TOKYO,
    });
  });

  test('can’t change the zone of a read-only date, which would rewrite the date', () => {
    const draft = createDraft(filled(), undefined, [
      { name: 'datetime', readonly: true },
      { name: 'tz', property: 'timezone' },
    ]);

    const [edit] = create(draft, [['start.tz', TOKYO]]);

    expect(getEditState(draft, edit).problem).toBe('not_editable');

    applyEdit(draft, edit);
    expect(values(draft)).toEqual(filled());
  });

  test('can’t set a zone without a date', () => {
    const draft = createDraft(empty());

    const [zone, date] = create(draft, [
      ['start.tz', TOKYO],
      ['start.datetime', '2027-03-01T10:00'],
    ]);

    expect(getEditState(draft, zone).problem).toBe('not_editable');

    applyEdit(draft, date);
    expect(getEditState(draft, zone).problem).toBeUndefined();

    applyEdit(draft, zone);
    expect(values(draft)).toEqual({
      'start.datetime': '2027-03-01T10:00:00+09:00',
      'start.tz': TOKYO,
    });
  });

  test('keeps the wall-clock time when the zone is changed', () => {
    const draft = createDraft(filled());
    const [edit] = create(draft, [['start.tz', TOKYO]]);

    applyEdit(draft, edit);
    expect(values(draft)).toEqual({
      'start.datetime': '2027-03-01T14:30:00+09:00',
      'start.tz': TOKYO,
    });

    undoEdit(draft, edit);
    expect(values(draft)).toEqual(filled());
  });

  test('keeps a date changed by the user when the change of zone is undone', () => {
    const draft = createDraft(filled());
    const [edit] = create(draft, [['start.tz', TOKYO]]);

    applyEdit(draft, edit);
    draft.currentValues._default['start.datetime'] = '2027-04-01T09:00:00+09:00';
    undoEdit(draft, edit);

    expect(values(draft)).toEqual({
      'start.datetime': '2027-04-01T09:00:00-04:00',
      'start.tz': NY,
    });
    expect(edit.status).toBe('proposed');
  });

  test('keeps a zone changed by the user when the change of date is undone', () => {
    const draft = createDraft(filled());
    const [edit] = create(draft, [['start.datetime', '2027-03-02T10:00']]);

    applyEdit(draft, edit);
    draft.currentValues._default['start.tz'] = TOKYO;
    undoEdit(draft, edit);

    expect(values(draft)).toEqual({
      'start.datetime': '2027-03-01T14:30:00+09:00',
      'start.tz': TOKYO,
    });
  });

  test('keeps a zone picked by the user when a first date is undone', () => {
    const draft = createDraft(empty());
    const [edit] = create(draft, [['start.datetime', '2027-03-02T10:00']]);

    applyEdit(draft, edit);
    draft.currentValues._default['start.tz'] = TOKYO;
    undoEdit(draft, edit);

    expect(values(draft)).toEqual({ 'start.datetime': '', 'start.tz': TOKYO });
  });

  test('changes a date of a field without a time zone like any other', () => {
    const draft = createDraft({ 'start.datetime': '' }, undefined, ['datetime']);
    const [edit] = create(draft, [['start.datetime', '2027-03-01T10:00']]);

    applyEdit(draft, edit);
    expect(values(draft)).toEqual({ 'start.datetime': '2027-03-01T10:00:00-05:00' });

    undoEdit(draft, edit);
    expect(values(draft)).toEqual({ 'start.datetime': '' });
  });

  test('clears a zone that wasn’t there before when undone, keeping the user’s date', () => {
    const draft = createDraft({ 'start.datetime': '2027-03-01T14:30:00' });
    const [edit] = create(draft, [['start.tz', TOKYO]]);

    applyEdit(draft, edit);
    draft.currentValues._default['start.datetime'] = '2027-04-01T09:00:00+09:00';
    undoEdit(draft, edit);

    expect(draft.currentValues._default['start.tz']).toBe('');
  });

  test('clears a date that wasn’t there before when undone, keeping the user’s zone', () => {
    const draft = createDraft({ 'start.tz': TOKYO });
    const [edit] = create(draft, [['start.datetime', '2027-03-01T10:00']]);

    applyEdit(draft, edit);
    draft.currentValues._default['start.tz'] = NY;
    undoEdit(draft, edit);

    expect(values(draft)).toEqual({ 'start.datetime': '', 'start.tz': NY });
  });

  test.each([
    ['Nowhere', undefined],
    [TOKYO, [NY]],
  ])('rejects the zone %s with the options %j', (zone, zones) => {
    const draft = createDraft(filled(), zones);
    const [edit] = create(draft, [['start.tz', zone]]);

    expect(getEditState(draft, edit).problem).toBe('invalid_value');
  });

  test.each([
    ['removed', { start: null }],
    ['left unset', {}],
  ])('fills in a %s optional field, and takes it back', (_label, initial) => {
    const draft = createDraft({ ...initial });
    const [edit] = create(draft, [['start.datetime', '2027-03-01T10:00']]);

    expect(getEditState(draft, edit).problem).toBeUndefined();

    applyEdit(draft, edit);
    expect(values(draft)).toEqual({
      'start.datetime': '2027-03-01T10:00:00-05:00',
      'start.tz': NY,
    });

    undoEdit(draft, edit);
    expect(values(draft)).toEqual(initial);
  });

  test('takes back a whole added field even if its zone was changed since', () => {
    const draft = createDraft({ start: null });
    const [edit] = create(draft, [['start.datetime', '2027-03-01T10:00']]);

    applyEdit(draft, edit);
    draft.currentValues._default['start.tz'] = TOKYO;
    undoEdit(draft, edit);

    expect(values(draft)).toEqual({ start: null });
  });

  test('fills in a removed field without a time zone, and takes it back', () => {
    const draft = createDraft({ start: null }, undefined, ['datetime']);
    const [edit] = create(draft, [['start.datetime', '2027-03-01T10:00']]);

    applyEdit(draft, edit);
    expect(values(draft)).toEqual({ 'start.datetime': '2027-03-01T10:00:00-05:00' });

    undoEdit(draft, edit);
    expect(values(draft)).toEqual({ start: null });
  });

  test('can’t set the zone of a removed field', () => {
    const draft = createDraft({ start: null });
    const [edit] = create(draft, [['start.tz', TOKYO]]);

    expect(getEditState(draft, edit).problem).toBe('not_editable');
  });

  test('fills in a removed field in a list item, but not in a missing item', () => {
    const draft = createListDraft({ 'events.0.start': null });

    const edits = create(draft, [
      ['events.0.start.datetime', '2027-03-01T10:00'],
      ['events.1.start.datetime', '2027-03-01T10:00'],
    ]);

    expect(edits.map((edit) => getEditState(draft, edit).problem)).toEqual([
      undefined,
      'not_editable',
    ]);

    applyEdit(draft, edits[0]);
    expect(values(draft)['events.0.start.datetime']).toBe('2027-03-01T10:00:00-05:00');

    undoEdit(draft, edits[0]);
    expect(values(draft)).toEqual({ 'events.0.start': null });
  });

  test('clears a date without a time zone, and takes it back', () => {
    const initial = { 'start.datetime': '2027-03-01T14:30:00-05:00' };
    const draft = createDraft({ ...initial }, undefined, ['datetime']);
    const [edit] = create(draft, [['start.datetime', '']]);

    applyEdit(draft, edit);
    expect(values(draft)).toEqual({ start: null });

    undoEdit(draft, edit);
    expect(values(draft)).toEqual(initial);
  });

  test('doesn’t bring back a field removed since a change to clear it was proposed', () => {
    const draft = createDraft(filled());
    const [edit] = create(draft, [['start.datetime', '']]);

    draft.currentValues._default.start = null;
    delete draft.currentValues._default['start.datetime'];
    delete draft.currentValues._default['start.tz'];
    applyEdit(draft, edit);

    expect(values(draft)).toEqual({ start: null });
  });

  test('tells the model about the zone and its options', () => {
    createDraft(filled(), [NY]);

    const text = describeFields({
      fields: collection.fields,
      locale: '_default',
      i18nEnabled: false,
    });

    expect(text).toContain('IANA time zone name of the date next to it');
    expect(text).toContain(`options: ["${NY}"]`);

    createDraft(filled());

    expect(
      describeFields({ fields: collection.fields, locale: '_default', i18nEnabled: false }),
    ).not.toContain('options:');
  });
});
