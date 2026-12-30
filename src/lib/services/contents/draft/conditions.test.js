// @vitest-environment happy-dom

import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { customComponentRegistry } from '$lib/services/api/registries';
import { cmsConfig } from '$lib/services/config';
import { createValueMap } from '$lib/services/contents/draft/create/versioned-map.svelte';
import * as conditionModule from '$lib/services/contents/fields/condition';
import { getDraftSharedValues } from '$lib/services/contents/i18n/shared-values';
import { createRootEffect } from '$lib/services/utils/state.svelte';

import {
  getDraftConditionContext,
  getVisibleFieldValue,
  getVisibleValues,
  getVisibleValueSnapshot,
  getVisibleValueSnapshots,
  isDraftFieldHidden,
  isDraftFieldInHiddenGroup,
  isDraftFieldShown,
  pruneHiddenValidities,
} from './conditions';

vi.mock('$lib/services/contents/i18n/shared-values', () => ({ getDraftSharedValues: vi.fn() }));

const fields = [
  { name: 'on', widget: 'boolean' },
  { name: 'body', widget: 'richtext' },
  { name: 'x', condition: { field: 'on', eq: true } },
  { name: 'extra', widget: 'richtext', condition: { field: 'on', eq: true } },
];

/**
 * Make a draft.
 * @param {Record<string, any>} values Values of each locale.
 * @returns {any} Draft.
 */
const makeDraft = (values) => ({
  fields,
  collection: { _i18n: { defaultLocale: 'en' } },
  currentValues: values,
});

describe('draft conditions', () => {
  beforeEach(() => {
    vi.mocked(getDraftSharedValues).mockReturnValue(undefined);
  });

  test('tells whether a field is hidden', () => {
    const draft = makeDraft({ en: { on: false } });

    expect(isDraftFieldHidden({ draft, locale: 'en', keyPath: 'x' })).toBe(true);
    expect(isDraftFieldHidden({ draft, locale: 'en', keyPath: 'on' })).toBe(false);
    expect(isDraftFieldHidden({ draft, locale: 'en', keyPath: 'x', reactive: true })).toBe(true);
    expect(isDraftFieldHidden({ draft, locale: 'en', keyPath: 'x', valueMap: { on: true } })).toBe(
      false,
    );
    expect(isDraftFieldHidden({ draft, locale: 'fr', keyPath: 'x' })).toBe(true);
    expect(isDraftFieldHidden({ draft: null, locale: 'en', keyPath: 'x' })).toBe(false);
    expect(isDraftFieldHidden({ draft: undefined, locale: 'en', keyPath: 'x' })).toBe(false);
  });

  test('takes an editor component value along with the field holding it', () => {
    const draft = makeDraft({ en: { on: false } });
    const valueMap = { src: '' };

    expect(isDraftFieldHidden({ draft, locale: 'en', keyPath: 'body:c1:src', valueMap })).toBe(
      false,
    );
    expect(isDraftFieldHidden({ draft, locale: 'en', keyPath: 'extra:c1:src', valueMap })).toBe(
      true,
    );
  });

  test('tells whether a field is shown, being in no hidden field group either', () => {
    const draft = /** @type {any} */ ({
      ...makeDraft({ en: { on: false } }),
      fields: [...fields, { name: 'meta', widget: 'object', _fieldGroupHidden: true }],
    });

    expect(isDraftFieldInHiddenGroup(draft, 'meta.title')).toBe(true);
    expect(isDraftFieldInHiddenGroup(draft, 'meta.body:c1:src')).toBe(true);
    expect(isDraftFieldInHiddenGroup(draft, 'x')).toBe(false);
    expect(isDraftFieldInHiddenGroup(/** @type {any} */ ({}), 'x')).toBe(false);

    expect(isDraftFieldShown({ draft, locale: 'en', keyPath: 'on' })).toBe(true);
    expect(isDraftFieldShown({ draft, locale: 'en', keyPath: 'x' })).toBe(false);
    expect(isDraftFieldShown({ draft, locale: 'en', keyPath: 'meta.title' })).toBe(false);
  });

  test('skips everything for a draft without conditions', () => {
    const draft = /** @type {any} */ ({ fields: [{ name: 'a' }], currentValues: {} });

    expect(isDraftFieldHidden({ draft, locale: 'en', keyPath: 'a' })).toBe(false);
    pruneHiddenValidities(draft);
  });

  test('reads shared values from the default locale', () => {
    const draft = makeDraft({ en: { on: true }, fr: {} });

    vi.mocked(getDraftSharedValues).mockReturnValue({
      values: draft.currentValues.en,
      /**
       * Check whether the field is shared.
       * @param {string} keyPath Key path.
       * @returns {boolean} Result.
       */
      isShared: (keyPath) => keyPath === 'on',
    });

    expect(isDraftFieldHidden({ draft, locale: 'fr', keyPath: 'x' })).toBe(false);
    expect(isDraftFieldHidden({ draft, locale: 'fr', keyPath: 'x', reactive: true })).toBe(false);

    const { shared } = getDraftConditionContext({ draft, locale: 'fr', valueStore: { fr: {} } });

    // Without a default locale in the value store given, the draft’s values are used
    expect(shared?.read('on')).toEqual({ on: true });
  });

  test('works with a synthetic draft, which has no values', async () => {
    const { getDraftSharedValues: getActual } =
      /** @type {{ getDraftSharedValues: typeof getDraftSharedValues }} */ (
        await vi.importActual('$lib/services/contents/i18n/shared-values')
      );

    vi.mocked(getDraftSharedValues).mockImplementation(getActual);

    const { currentValues: _currentValues, ...draft } = makeDraft({});

    expect(isDraftFieldHidden({ draft, locale: 'en', keyPath: 'x', valueMap: { on: true } })).toBe(
      false,
    );
    expect(isDraftFieldHidden({ draft, locale: 'fr', keyPath: 'x', valueMap: { on: false } })).toBe(
      true,
    );
    expect(isDraftFieldHidden({ draft, locale: 'fr', keyPath: 'x' })).toBe(true);
  });

  test('gets snapshots of every locale without the hidden values', () => {
    const draft = /** @type {any} */ (
      makeDraft({ en: { on: false, x: 'a' }, fr: { on: true, x: 'b' } })
    );

    expect(getVisibleValueSnapshots(draft)).toEqual({
      en: { on: false },
      fr: { on: true, x: 'b' },
    });
  });

  test('gets the values without the hidden ones', () => {
    const draft = makeDraft({ en: { on: false, x: 'a' }, fr: undefined });

    expect(getVisibleValues(draft, 'en')).toEqual({ on: false });
    expect(getVisibleValues(draft, 'en', { on: true, x: 'a' })).toEqual({ on: true, x: 'a' });
    expect(getVisibleValues(draft, 'fr')).toBeUndefined();
    expect(getVisibleValues({ ...draft, fields: [] }, 'en')).toBe(draft.currentValues.en);
  });

  test('gets a snapshot of the values of a locale without the hidden ones', () => {
    const draft = makeDraft({ en: { on: false, x: 'a' }, fr: { on: true, x: 'b' } });
    const snapshot = getVisibleValueSnapshot(draft, 'fr');

    expect(getVisibleValueSnapshot(draft, 'en')).toEqual({ on: false });
    expect(snapshot).toEqual({ on: true, x: 'b' });
    expect(snapshot).not.toBe(draft.currentValues.fr);
    expect(getVisibleValueSnapshot(draft, 'de')).toEqual({});
  });

  test('gets the value of a field unless it’s hidden', () => {
    const draft = makeDraft({ en: { on: false, x: 'a' }, fr: { on: true, x: 'b' } });

    expect(getVisibleFieldValue(draft, 'en', 'x')).toBeUndefined();
    expect(getVisibleFieldValue(draft, 'en', 'on')).toBe(false);
    expect(getVisibleFieldValue(draft, 'fr', 'x')).toBe('b');
    expect(getVisibleFieldValue(draft, 'fr', 'body')).toBeUndefined();
  });

  test('forgets the errors of hidden fields', () => {
    const draft = /** @type {any} */ ({
      ...makeDraft({ en: { on: false }, fr: { on: true } }),
      validities: {
        en: { x: {}, on: {}, _slug: {} },
        fr: { x: {} },
        de: { x: {} },
      },
      validationMessages: { en: { x: 'a', on: 'b' } },
    });

    pruneHiddenValidities(draft);

    expect(draft.validities).toEqual({ en: { on: {}, _slug: {} }, fr: { x: {} }, de: { x: {} } });
    expect(draft.validationMessages).toEqual({ en: { on: 'b' } });

    delete draft.validationMessages;
    draft.validities.en.x = {};
    pruneHiddenValidities(draft);
    expect(draft.validities.en).not.toHaveProperty('x');

    pruneHiddenValidities(/** @type {any} */ ({ ...draft, validities: undefined }));
  });

  test('only evaluates the conditions for the fields that can be hidden', () => {
    const draft = /** @type {any} */ ({
      ...makeDraft({ en: { on: false } }),
      fields: [
        ...fields,
        { name: 'meta', widget: 'object', fields: [{ name: 'title' }] },
        {
          name: 'seo',
          widget: 'object',
          fields: [{ name: 'title', condition: { field: 'on', eq: true } }],
        },
      ],
      validities: {
        en: {
          on: { valid: false },
          'meta.title': { valid: false },
          'body:c1:src': { valid: false },
          _slug: { valid: false },
          x: { valid: true },
          'seo.title': { valid: true },
          'extra:c1:src': { valid: false },
        },
      },
    });

    const spy = vi.spyOn(conditionModule, 'isKeyPathHidden');

    pruneHiddenValidities(draft);

    expect(spy.mock.calls.map(([, keyPath]) => keyPath)).toEqual(['x', 'seo.title', 'extra']);
    // A valid state of a hidden field is forgotten too, so it isn’t validated again on a change
    expect(Object.keys(draft.validities.en)).toEqual(['on', 'meta.title', 'body:c1:src', '_slug']);

    spy.mockRestore();
  });
});

describe('isDraftFieldInHiddenGroup() at any depth', () => {
  const hidden = { name: 'secret', widget: 'string', _fieldGroupHidden: true };

  const nestedFields = [
    { name: 'o', widget: 'object', fields: [hidden, { name: 'title' }] },
    { name: 'l', widget: 'list', types: [{ name: 't', fields: [hidden] }] },
    { name: 'body', widget: 'richtext' },
  ];

  beforeEach(() => {
    vi.mocked(getDraftSharedValues).mockReturnValue(undefined);
    customComponentRegistry.set(
      'card',
      /** @type {any} */ ({
        id: 'card',
        fields: [
          hidden,
          { name: 'box', widget: 'object', types: [{ name: 't', fields: [hidden] }] },
          { name: 'text', widget: 'richtext' },
        ],
      }),
    );
    customComponentRegistry.set(
      'plain',
      /** @type {any} */ ({ id: 'plain', fields: [{ name: 'alt' }] }),
    );
  });

  afterEach(() => {
    customComponentRegistry.clear();
  });

  /**
   * Make a draft with nested fields and editor components.
   * @param {Record<string, any>} [extra] Properties to override.
   * @returns {any} Draft.
   */
  const makeNestedDraft = (extra = {}) => ({
    fields: nestedFields,
    defaultLocale: 'en',
    collection: { _i18n: { defaultLocale: 'en' } },
    currentValues: { en: { 'l.0.type': 't' } },
    extraValues: {
      en: {
        'body:c1:__sc_component_name': 'x-card',
        'body:c1:box.type': 't',
        'body:c1:text:c2:__sc_component_name': 'x-plain',
      },
    },
    ...extra,
  });

  test('follows the ancestors of a field', () => {
    const draft = /** @type {any} */ (makeNestedDraft());

    expect(isDraftFieldInHiddenGroup(draft, 'o.secret')).toBe(true);
    expect(isDraftFieldInHiddenGroup(draft, 'o.title')).toBe(false);
    expect(isDraftFieldInHiddenGroup(draft, 'l.0.secret')).toBe(true);
    expect(isDraftFieldInHiddenGroup(draft, 'l.0.secret', { locale: 'en', reactive: true })).toBe(
      true,
    );
    expect(isDraftFieldInHiddenGroup(draft, 'l.0.secret', { valueMap: {} })).toBe(false);
  });

  test('checks the fields of an editor component', () => {
    const draft = /** @type {any} */ (makeNestedDraft());

    expect(isDraftFieldInHiddenGroup(draft, 'body:c1:secret')).toBe(true);
    expect(isDraftFieldInHiddenGroup(draft, 'body:c1:box.secret')).toBe(true);
    expect(isDraftFieldInHiddenGroup(draft, 'body:c1:box')).toBe(false);
    expect(isDraftFieldInHiddenGroup(draft, 'body:c1:text:c2:alt')).toBe(false);
    // Nothing is known about the component
    expect(isDraftFieldInHiddenGroup(draft, 'body:c9:secret')).toBe(false);
    expect(isDraftFieldInHiddenGroup(draft, 'body:c1:secret', { locale: 'fr' })).toBe(false);
    expect(isDraftFieldShown({ draft, locale: 'en', keyPath: 'body:c1:secret' })).toBe(false);
  });

  test('checks a component when the entry itself has no hidden group', () => {
    const draft = /** @type {any} */ (
      makeNestedDraft({ fields: [{ name: 'body', widget: 'richtext' }], extraValues: undefined })
    );

    expect(isDraftFieldInHiddenGroup(draft, 'body:c1:secret')).toBe(false);
  });
});

describe('getVisibleValueSnapshot() reuse', () => {
  /**
   * Make a draft with live value maps.
   * @param {any[]} [draftFields] Fields.
   * @returns {any} Draft.
   */
  const makeLiveDraft = (draftFields = fields) => ({
    fields: draftFields,
    collection: { _i18n: { defaultLocale: 'en' } },
    currentValues: {
      en: createValueMap({ on: false, x: 'X' }),
      fr: createValueMap({ on: false, x: 'Y' }),
    },
  });

  beforeEach(() => {
    vi.mocked(getDraftSharedValues).mockReturnValue(undefined);
    cmsConfig.current = /** @type {any} */ ({});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cmsConfig.current = undefined;
  });

  test('works the values out once until they change', () => {
    const draft = makeLiveDraft();
    const remove = vi.spyOn(conditionModule, 'removeHiddenValues');
    const first = getVisibleValueSnapshot(draft, 'fr');

    expect(first).toEqual({ on: false });
    expect(getVisibleValueSnapshot(draft, 'fr')).toBe(first);
    expect(remove).toHaveBeenCalledTimes(1);

    draft.currentValues.fr.on = true;

    expect(getVisibleValueSnapshot(draft, 'fr')).toEqual({ on: true, x: 'Y' });
    expect(remove).toHaveBeenCalledTimes(2);
  });

  test('works them out again when anything else they depend on changes', () => {
    const draft = makeLiveDraft();
    const first = getVisibleValueSnapshot(draft, 'fr');

    // A value of the default locale, which a condition can read
    draft.currentValues.en.on = true;

    const second = getVisibleValueSnapshot(draft, 'fr');

    expect(second).not.toBe(first);

    cmsConfig.current = /** @type {any} */ ({});

    const third = getVisibleValueSnapshot(draft, 'fr');

    expect(third).not.toBe(second);

    draft.fields = [...fields];

    expect(getVisibleValueSnapshot(draft, 'fr')).not.toBe(third);
  });

  test('doesn’t keep a result that depends on the current time', () => {
    const draft = makeLiveDraft([
      { name: 'on', widget: 'boolean' },
      { name: 'date', widget: 'datetime' },
      { name: 'x', condition: { field: 'date', lt: '{{now}}' } },
    ]);

    draft.currentValues.en.date = '2000-01-01T00:00:00';

    const remove = vi.spyOn(conditionModule, 'removeHiddenValues');

    getVisibleValueSnapshot(draft, 'en');
    getVisibleValueSnapshot(draft, 'en');

    expect(remove).toHaveBeenCalledTimes(2);
  });

  test('keeps a derived value up to date, a reused result included', () => {
    const draft = makeLiveDraft();

    // Fill the cache outside of the effect, so the effect only gets reused results
    getVisibleValueSnapshot(draft, 'fr');

    /** @type {any[]} */
    const seen = [];

    const stop = createRootEffect(() => {
      seen.push(getVisibleValueSnapshot(draft, 'fr'));
    });

    flushSync();
    draft.currentValues.fr.on = true;
    flushSync();
    draft.currentValues.en.on = true;
    flushSync();
    stop();

    expect(seen).toHaveLength(3);
    expect(seen[1]).toEqual({ on: true, x: 'Y' });
  });
});
