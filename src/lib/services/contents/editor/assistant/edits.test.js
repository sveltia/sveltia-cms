// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createProxy } from '$lib/services/contents/draft/create/proxy.svelte';
import { fieldConfigCacheMap } from '$lib/services/contents/entry/fields';
import { getSnapshot } from '$lib/services/utils/state.svelte';
import { isDraftLocked } from '$lib/services/workflow';

import { applyEdit, createEdits, getEditState, undoEdit } from './edits';

const { collection } = vi.hoisted(() => ({
  collection: {
    name: 'posts',
    _type: 'entry',
    fields: [
      { name: 'title', i18n: true },
      { name: 'body', widget: 'markdown', i18n: true },
      { name: 'draft', widget: 'boolean' },
      { name: 'rating', widget: 'number' },
      { name: 'price', widget: 'number', value_type: 'float/string' },
      { name: 'order', widget: 'number', auto_increment: true },
      { name: 'date', widget: 'datetime', time_format: false },
      { name: 'time', widget: 'datetime', date_format: false },
      { name: 'published', widget: 'datetime' },
      { name: 'updated', widget: 'datetime', auto_now: true },
      { name: 'color', widget: 'color' },
      { name: 'category', widget: 'select', options: ['news', { label: 'Tips', value: 'tips' }] },
      { name: 'size', widget: 'select', options: [1, 2, null] },
      { name: 'sizes', widget: 'select', multiple: true, options: [1, 2, 3] },
      { name: 'tags', widget: 'list', i18n: 'duplicate' },
      { name: 'cover', widget: 'image' },
      { name: 'locked', readonly: true },
      { name: 'legal', widget: 'object', readonly: true, fields: [{ name: 'note' }] },
      // In a hidden field group
      { name: 'internal', widget: 'object', fields: [{ name: 'note' }], _fieldGroupHidden: true },
      { name: 'author', widget: 'object', required: false, fields: [{ name: 'name' }] },
      {
        name: 'blocks',
        widget: 'list',
        required: false,
        types: [{ name: 'image', label: 'Image', fields: [{ name: 'alt' }] }],
      },
      { name: 'names', widget: 'list', field: { name: 'name' } },
      // Shown only for a title that no test uses
      { name: 'conditional', condition: { field: 'title', eq: 'Conditional' } },
      // The option isn’t valid, but its value has children all the same
      { name: 'odd' },
      { name: 'faq', widget: 'list', i18n: true, fields: [{ name: 'question', i18n: true }] },
    ],
    _i18n: {
      i18nEnabled: true,
      allLocales: ['en', 'fr', 'de'],
      initialLocales: ['en', 'fr'],
      defaultLocale: 'en',
      canonicalSlug: { key: 'translationKey' },
    },
  },
}));

vi.mock('$lib/services/contents/collection', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  getCollection: vi.fn(() => collection),
}));
vi.mock('$lib/services/workflow', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  isDraftLocked: vi.fn(() => false),
}));

const fileURL = `blob:${window.location.origin}/00000000-0000-4000-8000-000000000001`;
const fileReference = 'unsaved-file:00000000-0000-4000-8000-000000000001/my%20photo%281%29.jpg';

/**
 * Create a draft.
 * @returns {any} Draft.
 */
const createDraft = () => {
  const draft = /** @type {any} */ ({
    createdAt: 1,
    isNew: false,
    isIndexFile: false,
    collection,
    collectionName: 'posts',
    fields: collection.fields,
    defaultLocale: 'en',
    currentLocales: { en: true, fr: true, de: false },
    currentValues: {},
    validities: { en: {}, fr: {}, de: {} },
    validationMessages: { en: {}, fr: {}, de: {} },
    files: { [fileURL]: { file: new File([], 'my photo(1).jpg') } },
  });

  Object.entries({
    en: {
      title: 'Hello',
      body: `![Photo](${fileURL})`,
      draft: true,
      rating: 3,
      price: '1.5',
      order: 1,
      date: '2026-01-01',
      time: '10:00',
      published: '2026-01-01T10:00:00',
      updated: '2026-01-01T10:00:00',
      color: '#ffffff',
      category: 'news',
      size: 1,
      'sizes.0': 1,
      'tags.0': 'a',
      'tags.1': 'b',
      cover: '/a.jpg',
      locked: 'x',
      'legal.note': 'x',
      'internal.note': 'x',
      'blocks.0.type': 'image',
      'blocks.0.alt': 'Photo',
      'names.0': 'Alice',
      'odd.child': 'x',
      'faq.0.question': 'Why?',
      'faq.1.question': 'How?',
    },
    fr: { title: 'Bonjour', 'tags.0': 'a', 'tags.1': 'b', 'faq.0.question': 'Pourquoi ?' },
  }).forEach(([locale, target]) => {
    draft.currentValues[locale] = createProxy({ draft, locale, target });
  });

  return draft;
};

/**
 * Create the changes proposed in an answer.
 * @param {any} draft Draft.
 * @param {any[]} proposals Changes.
 * @param {string[]} [truncatedKeyPaths] Key paths of the values cut short.
 * @returns {any[]} Changes.
 */
const create = (draft, proposals, truncatedKeyPaths = []) =>
  createEdits({
    draft,
    locale: 'en',
    proposals,
    baseValues: getSnapshot(draft.currentValues),
    truncatedKeyPaths,
  });

/**
 * Get the state of a change of a single field.
 * @param {string} keyPath Key path.
 * @param {any} value Value.
 * @param {string} [locale] Locale.
 * @returns {any} State, or `undefined` if the change has been left out.
 */
const getState = (keyPath, value, locale) => {
  const draft = createDraft();
  const [edit] = create(draft, [{ keyPath, value, locale }]);

  return edit ? getEditState(draft, edit) : undefined;
};

describe('getEditState()', () => {
  beforeEach(() => {
    fieldConfigCacheMap.clear();
  });

  test.each([
    ['title', 'New', 'New'],
    ['title', 1, '1'],
    ['body', `A ![](${fileReference})`, `A ![](${fileURL})`],
    ['draft', false, false],
    ['rating', '4', 4],
    ['rating', null, null],
    ['price', 2, '2'],
    ['price', '', ''],
    ['date', '2026-02-03', '2026-02-03'],
    ['date', '', ''],
    ['time', '11:30', '11:30:00'],
    ['published', '2026-02-03T11:30', '2026-02-03T11:30:00'],
    ['color', '#FF0000', '#FF0000'],
    ['color', '', ''],
    ['category', 'tips', 'tips'],
    ['category', '', ''],
    ['size', '2', 2],
    ['size', null, null],
    ['sizes', ['1', 3], [1, 3]],
    ['tags', [' c ', '', 1], ['c', '1']],
    ['faq.1.question', 'What?', 'What?'],
    ['blocks.0.alt', 'Cat', 'Cat'],
    ['names.0', 'Bob', 'Bob'],
  ])('converts the value of %s from %j', (keyPath, value, expected) => {
    expect(getState(keyPath, value)).toMatchObject({
      value: expected,
      problem: undefined,
      changed: false,
      canApply: true,
      canUndo: false,
    });
  });

  test.each([
    ['title', ['a']],
    ['title', { a: 1 }],
    ['body', '![](unsaved-file:unknown/a.jpg)'],
    ['draft', 'yes'],
    ['rating', 'many'],
    ['rating', true],
    ['rating', 1e21],
    ['date', 'tomorrow'],
    ['date', '2026-13-01'],
    ['date', 20260101],
    ['time', '25:00'],
    ['color', 'red'],
    ['category', 'other'],
    ['sizes', [4]],
    ['sizes', 1],
    ['tags', 'a'],
    ['tags', [{ a: 1 }]],
  ])('refuses a value for %s: %j', (keyPath, value) => {
    expect(getState(keyPath, value)).toMatchObject({ problem: 'invalid_value', canApply: false });
  });

  test.each([
    ['an unknown field', 'unknown', undefined],
    ['a property of the object prototype', '__proto__', undefined],
    ['a field type that isn’t supported', 'cover', undefined],
    ['a read-only field', 'locked', undefined],
    ['a field in a read-only object', 'legal.note', undefined],
    ['a field in a hidden field group', 'internal.note', undefined],
    ['a field hidden by its condition', 'conditional', undefined],
    ['a field set on save', 'updated', undefined],
    ['a field numbered on save', 'order', undefined],
    ['a field in an object that hasn’t been added', 'author.name', undefined],
    ['a missing list item', 'faq.5.question', undefined],
    ['a list with subfields', 'faq', undefined],
    ['a list item of a variable type as a whole', 'blocks.0', undefined],
    ['the type of a list item', 'blocks.0.type', undefined],
    ['a missing item of a list with a single subfield', 'names.1', undefined],
    ['a text field whose value has children', 'odd', undefined],
    ['an item of a simple list', 'tags.0', undefined],
    ['an item of a field with several values', 'sizes.0', undefined],
    ['a described key path', 'faq.*.question', undefined],
    ['a field that follows the default locale', 'tags', 'fr'],
    ['a field that isn’t localized', 'draft', 'fr'],
    ['a disabled locale', 'title', 'de'],
    ['an unknown locale', 'title', 'constructor'],
  ])('refuses %s', (_label, keyPath, locale) => {
    expect(getState(keyPath, 'New', locale)).toMatchObject({
      problem: 'not_editable',
      canApply: false,
    });
  });

  test('refuses any change while the entry is read-only', () => {
    vi.mocked(isDraftLocked).mockReturnValueOnce(true).mockReturnValueOnce(true);
    expect(getState('title', 'New')?.problem).toBe('not_editable');
  });

  test('refuses a value the model has only seen a part of', () => {
    const draft = createDraft();

    const edits = create(
      draft,
      [
        { keyPath: 'title', value: 'New' },
        { keyPath: 'tags', value: ['c'] },
        { keyPath: 'title', value: 'Nouveau', locale: 'fr' },
      ],
      ['title', 'tags.1'],
    );

    expect(edits.map((edit) => getEditState(draft, edit).problem)).toEqual([
      'partial',
      'partial',
      undefined,
    ]);
  });

  test('tells if the list item has been replaced', () => {
    const draft = createDraft();
    const [edit] = create(draft, [{ keyPath: 'faq.1.question', value: 'What?' }]);

    draft.currentValues.en['faq.1.__sc_item_id'] = 'new';
    expect(getEditState(draft, edit).problem).toBe('list_changed');
  });
});

describe('createEdits()', () => {
  test('leaves out what changes nothing, and keeps the last change for a field', () => {
    const draft = createDraft();

    expect(
      create(draft, [
        { keyPath: 'title', value: 'First' },
        { keyPath: 'rating', value: '3' },
        { keyPath: 'tags', value: ['a', 'b'] },
        { keyPath: 'draft', value: false },
        { keyPath: 'title', value: 'Last' },
      ]),
    ).toEqual([
      expect.objectContaining({ keyPath: 'draft', base: true, status: 'proposed' }),
      expect.objectContaining({ locale: 'en', keyPath: 'title', value: 'Last', base: 'Hello' }),
    ]);
  });
});

describe('applyEdit() and undoEdit()', () => {
  test('changes a field and gives it its value back', () => {
    const draft = createDraft();
    const [edit] = create(draft, [{ keyPath: 'title', value: 'New' }]);

    undoEdit(draft, edit);
    expect(draft.currentValues.en.title).toBe('Hello');

    applyEdit(draft, edit);
    expect(draft.currentValues.en.title).toBe('New');
    expect(draft.currentValues.fr.title).toBe('Bonjour');
    expect(edit).toMatchObject({ status: 'applied', applied: 'New', base: 'Hello' });
    expect(getEditState(draft, edit)).toMatchObject({
      changed: false,
      canApply: false,
      canUndo: true,
    });
    // Not in another draft of the entry, which starts from what’s been saved
    expect(getEditState({ ...draft, createdAt: 2 }, edit).canUndo).toBe(false);

    // Unless it’s been lost, as the draft was closed without saving
    expect(getEditState({ ...createDraft(), createdAt: 2 }, edit)).toMatchObject({
      status: 'proposed',
      changed: false,
      canApply: true,
    });

    // Already applied
    draft.currentValues.en.title = 'Newer';
    applyEdit(draft, edit);
    expect(draft.currentValues.en.title).toBe('Newer');
    expect(getEditState(draft, edit)).toMatchObject({ changed: true, canUndo: true });

    undoEdit(draft, edit);
    expect(draft.currentValues.en.title).toBe('Hello');
    expect(getEditState(draft, edit)).toMatchObject({ changed: false, canApply: true });
  });

  test('changes the locales that follow the default locale, like typing does', () => {
    collection.fields[0].i18n = /** @type {any} */ ('duplicate_if_empty');

    const draft = createDraft();

    draft.currentValues.fr.title = 'Hello';

    const [edit] = create(draft, [{ keyPath: 'title', value: 'New' }]);

    applyEdit(draft, edit);
    expect(draft.currentValues.fr.title).toBe('New');
    undoEdit(draft, edit);
    expect(draft.currentValues.fr.title).toBe('Hello');
    collection.fields[0].i18n = true;
  });

  test('counts as applied if the user has entered the same value', () => {
    const draft = createDraft();
    const [edit] = create(draft, [{ keyPath: 'title', value: 'New' }]);

    draft.currentValues.en.title = 'New';
    expect(getEditState(draft, edit)).toMatchObject({ changed: true, canApply: true });
    applyEdit(draft, edit);
    expect(getEditState(draft, edit)).toMatchObject({ status: 'applied', changed: false });
  });

  test('can be applied again after the field has been reverted', () => {
    const draft = createDraft();
    const [edit] = create(draft, [{ keyPath: 'title', value: 'New' }]);

    applyEdit(draft, edit);
    draft.currentValues.en.title = 'Hello';
    expect(getEditState(draft, edit)).toMatchObject({
      status: 'proposed',
      canApply: true,
      canUndo: false,
    });
    applyEdit(draft, edit);
    expect(draft.currentValues.en.title).toBe('New');
  });

  test('replaces the value the user has entered since, and gives that one back', () => {
    const draft = createDraft();
    const [edit] = create(draft, [{ keyPath: 'title', value: 'New' }]);

    draft.currentValues.en.title = 'Mine';
    expect(getEditState(draft, edit)).toMatchObject({ changed: true, canApply: true });
    applyEdit(draft, edit);
    expect(edit.base).toBe('Mine');
    undoEdit(draft, edit);
    expect(draft.currentValues.en.title).toBe('Mine');
  });

  test('changes a list in every locale that follows it, and restores it exactly', () => {
    const draft = createDraft();
    const original = getSnapshot(draft.currentValues);
    const [edit] = create(draft, [{ keyPath: 'tags', value: ['c', 'd', 'e'] }]);

    applyEdit(draft, edit);
    ['en', 'fr'].forEach((locale) => {
      expect(draft.currentValues[locale]).toMatchObject({
        tags: [],
        'tags.0': 'c',
        'tags.2': 'e',
      });
    });

    undoEdit(draft, edit);
    expect(getSnapshot(draft.currentValues)).toEqual(original);

    // With the placeholder of a list the user has edited
    applyEdit(draft, edit);

    const edited = getSnapshot(draft.currentValues);
    const [other] = create(draft, [{ keyPath: 'tags', value: [] }]);

    applyEdit(draft, other);
    expect('tags.0' in draft.currentValues.en).toBe(false);
    undoEdit(draft, other);
    expect(getSnapshot(draft.currentValues)).toEqual(edited);
  });
});
