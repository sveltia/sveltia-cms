import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { customComponentRegistry } from '$lib/services/api/registries';

import {
  getFieldGroupLevels,
  getNestedInvalidGroupNames,
  getSelectedNestedGroup,
  revealInvalidNestedFieldGroups,
  revealNestedFieldGroups,
  selectNestedGroup,
} from './nested-field-groups';

/**
 * Make a group.
 * @param {string} name Name.
 * @param {boolean} [hidden] Whether it’s hidden.
 * @returns {any} Group.
 */
const group = (name, hidden = false) => ({ name, label: name, hidden, readonly: false });
const groups = [group('a'), group('b'), group('c', true)];

/**
 * Make the fields of the groups `a` and `b`.
 * @returns {any[]} Fields.
 */
const groupedFields = () => [
  { name: 'one', widget: 'string', _fieldGroup: 'a' },
  { name: 'two', widget: 'string', _fieldGroup: 'b' },
  { name: 'secret', widget: 'string', _fieldGroup: 'c', _fieldGroupHidden: true },
];

const componentFields = [
  { name: 'alt', widget: 'string', _fieldGroup: 'a' },
  {
    name: 'meta',
    widget: 'object',
    fields: groupedFields(),
    _fieldGroups: groups,
    _fieldGroup: 'b',
  },
  { name: 'text', widget: 'markdown', _fieldGroup: 'b' },
  { name: 'plain', widget: 'string' },
];

const fields = [
  { name: 'title', widget: 'string' },
  { name: 'object', widget: 'object', fields: groupedFields(), _fieldGroups: groups },
  {
    name: 'outer',
    widget: 'object',
    _fieldGroups: groups,
    fields: [
      {
        name: 'list',
        widget: 'list',
        _fieldGroup: 'b',
        _fieldGroups: groups,
        fields: [
          {
            name: 'inner',
            widget: 'object',
            _fieldGroup: 'b',
            _fieldGroups: groups,
            fields: groupedFields(),
          },
        ],
      },
    ],
  },
  {
    name: 'blocks',
    widget: 'list',
    types: [
      { name: 'hero', fields: groupedFields(), _fieldGroups: groups },
      { name: 'quote', fields: groupedFields(), _fieldGroups: groups },
    ],
  },
  {
    name: 'single',
    widget: 'list',
    field: { name: 'o', widget: 'object', fields: groupedFields(), _fieldGroups: groups },
  },
  { name: 'body', widget: 'markdown' },
];

/**
 * Make a draft.
 * @param {Record<string, any>} [props] Properties.
 * @returns {any} Draft.
 */
const createDraft = (props = {}) => ({
  fields,
  currentValues: { en: { 'blocks.0.type': 'hero' }, fr: { 'blocks.0.type': 'hero' } },
  extraValues: {
    en: {
      'body:c1:__sc_component_name': 'card',
      'body:c1:text:c2:__sc_component_name': 'card',
      'body:c3:__sc_component_name': 'unknown',
    },
  },
  validities: { en: {}, fr: {} },
  fieldGroupSelections: {},
  ...props,
});

beforeAll(() => {
  customComponentRegistry.set(
    'card',
    /** @type {any} */ ({
      id: 'card',
      fields: componentFields,
      _fieldGroups: groups,
    }),
  );
});

afterAll(() => {
  customComponentRegistry.delete('card');
});

describe('getSelectedNestedGroup() and selectNestedGroup()', () => {
  test('selects the first group until another one is picked', () => {
    const draft = createDraft();

    expect(getSelectedNestedGroup(draft, 'object', groups)?.name).toBe('a');
    selectNestedGroup(draft, 'object', 'b');
    expect(getSelectedNestedGroup(draft, 'object', groups)?.name).toBe('b');
    expect(getSelectedNestedGroup(draft, 'other', groups)?.name).toBe('a');
    expect(getSelectedNestedGroup(undefined, 'object', groups)?.name).toBe('a');
    expect(getSelectedNestedGroup(draft, 'object', [])).toBeUndefined();
  });

  test('falls back to the first group for another variable type or a missing group', () => {
    const draft = createDraft();

    selectNestedGroup(draft, 'blocks.0', 'b', 'hero');
    expect(getSelectedNestedGroup(draft, 'blocks.0', groups, 'hero')?.name).toBe('b');
    expect(getSelectedNestedGroup(draft, 'blocks.0', groups, 'quote')?.name).toBe('a');
    expect(getSelectedNestedGroup(draft, 'blocks.0', [group('z')], 'hero')?.name).toBe('z');
  });

  test('keeps the group of each variable type, as it can differ between the locales', () => {
    const draft = createDraft();

    selectNestedGroup(draft, 'blocks.0', 'b', 'hero');
    selectNestedGroup(draft, 'blocks.0', 'a', 'quote');
    expect(getSelectedNestedGroup(draft, 'blocks.0', groups, 'hero')?.name).toBe('b');
    expect(getSelectedNestedGroup(draft, 'blocks.0', groups, 'quote')?.name).toBe('a');
  });

  test('writes only a change, and nothing without a draft', () => {
    const draft = createDraft();

    selectNestedGroup(draft, 'object', 'b');

    const { object } = draft.fieldGroupSelections;

    selectNestedGroup(draft, 'object', 'b');
    expect(draft.fieldGroupSelections.object).toBe(object);
    selectNestedGroup(draft, 'object', 'b', 'x');
    expect(draft.fieldGroupSelections.object).not.toBe(object);
    expect(() => selectNestedGroup(undefined, 'object', 'b')).not.toThrow();
  });
});

describe('getNestedInvalidGroupNames()', () => {
  test('finds the groups of the invalid fields at or below them', () => {
    const draft = createDraft({
      validities: {
        en: {
          'object.one': { valid: true },
          'object.two': { valid: false },
          'object.two.x': { valid: false },
          'objects.one': { valid: false },
          'object.plain': { valid: false },
          'body:c1:meta.one': { valid: false },
        },
      },
    });

    const object = /** @type {any} */ (fields[1]).fields;

    expect(
      getNestedInvalidGroupNames(draft, { locale: 'en', key: 'object', fields: object }),
    ).toEqual(['b']);
    expect(
      getNestedInvalidGroupNames(draft, {
        locale: 'en',
        key: 'body:c1:',
        fields: componentFields,
      }),
    ).toEqual(['b']);
    expect(
      getNestedInvalidGroupNames(draft, { locale: 'fr', key: 'object', fields: object }),
    ).toEqual([]);
    expect(
      getNestedInvalidGroupNames(undefined, { locale: 'en', key: 'object', fields: object }),
    ).toEqual([]);
  });
});

describe('getFieldGroupLevels()', () => {
  /**
   * Get the keys and group names of the levels.
   * @param {string} keyPath Key path.
   * @param {any} [draft] Draft.
   * @returns {string[]} Levels.
   */
  const levels = (keyPath, draft = createDraft()) =>
    getFieldGroupLevels(draft, 'en', keyPath).map(({ key, name }) => `${key}=${name}`);

  test('follows objects, list items and variable types', () => {
    expect(levels('object.two')).toEqual(['object=b']);
    expect(levels('outer.list.1.inner.two')).toEqual([
      'outer=b',
      'outer.list.1=b',
      'outer.list.1.inner=b',
    ]);
    expect(getFieldGroupLevels(createDraft(), 'en', 'blocks.0.two')).toEqual([
      expect.objectContaining({ key: 'blocks.0', type: 'hero', name: 'b' }),
    ]);
    expect(levels('single.0.two')).toEqual(['single.0=b']);
  });

  test('leaves out the levels without groups', () => {
    expect(levels('title')).toEqual([]);
    expect(levels('object.secret')).toEqual([]);
    expect(levels('nothing.at.all')).toEqual([]);
    expect(levels('_path')).toEqual([]);
  });

  test('follows rich text editor components', () => {
    expect(levels('body:c1:alt')).toEqual(['body:c1:=a']);
    expect(levels('body:c1:meta.two')).toEqual(['body:c1:=b', 'body:c1:meta=b']);
    expect(levels('body:c1:text:c2:alt')).toEqual(['body:c1:=b', 'body:c1:text:c2:=a']);
    expect(levels('body:c1:plain')).toEqual([]);
    expect(levels('body:c3:alt')).toEqual([]);
    expect(levels('body:c4:alt')).toEqual([]);
  });

  test('copes with a draft without values', () => {
    expect(getFieldGroupLevels(/** @type {any} */ ({}), 'en', 'title')).toEqual([]);
    expect(getFieldGroupLevels(/** @type {any} */ ({ fields }), 'en', 'body:c1:alt')).toEqual([]);
  });
});

describe('revealNestedFieldGroups()', () => {
  test('selects the group at every level', () => {
    const draft = createDraft();

    revealNestedFieldGroups({ draft, locale: 'en', keyPath: 'outer.list.0.inner.two' });
    expect(draft.fieldGroupSelections).toEqual({
      outer: { '': 'b' },
      'outer.list.0': { '': 'b' },
      'outer.list.0.inner': { '': 'b' },
    });
  });
});

describe('revealInvalidNestedFieldGroups()', () => {
  const invalid = { valid: false };

  test('selects the first group with an error at every level, in any locale', () => {
    const draft = createDraft({
      validities: {
        en: { 'object.one': { valid: true }, 'outer.list.0.inner.two': invalid },
        fr: { 'object.two': invalid, 'blocks.0.two': invalid },
      },
    });

    revealInvalidNestedFieldGroups(draft);
    expect(draft.fieldGroupSelections).toEqual({
      // `outer` and the list items have only one group with a field, so nothing to select there
      object: { '': 'b' },
      'outer.list.0.inner': { '': 'b' },
      'blocks.0': { hero: 'b' },
    });
  });

  test('selects a group for each type of an item that has another type in another locale', () => {
    const draft = createDraft({
      currentValues: { en: { 'blocks.0.type': 'hero' }, fr: { 'blocks.0.type': 'quote' } },
      validities: { en: { 'blocks.0.two': invalid }, fr: { 'blocks.0.two': invalid } },
    });

    revealInvalidNestedFieldGroups(draft);
    expect(draft.fieldGroupSelections).toEqual({ 'blocks.0': { hero: 'b', quote: 'b' } });
  });

  test('keeps the selected group if it has an error', () => {
    const draft = createDraft({
      validities: { en: { 'object.one': invalid, 'object.two': invalid }, fr: {} },
      fieldGroupSelections: { object: { '': 'b' } },
    });

    revealInvalidNestedFieldGroups(draft);
    expect(draft.fieldGroupSelections.object).toEqual({ '': 'b' });
  });

  test('can be limited to a locale and a prefix', () => {
    const draft = createDraft({
      validities: {
        en: { 'object.two': invalid, 'body:c1:meta.two': invalid },
        fr: { 'single.0.two': invalid },
      },
    });

    revealInvalidNestedFieldGroups(draft, { locale: 'en', prefix: 'body:c1:' });
    expect(Object.keys(draft.fieldGroupSelections)).toEqual(['body:c1:', 'body:c1:meta']);
    expect(() => revealInvalidNestedFieldGroups(/** @type {any} */ ({}))).not.toThrow();
  });
});
