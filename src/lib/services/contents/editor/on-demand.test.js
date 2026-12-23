// @vitest-environment happy-dom
// @ts-nocheck
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { isDraftReadonly } from '$lib/services/config/readonly';
import { isPendingDeletion } from '$lib/services/workflow';
import { initTestConfig } from '$lib/test/config';

import { addOnDemandField, getAddableFields } from './on-demand';

vi.mock('$lib/services/config/readonly', async (importOriginal) => ({
  ...(await importOriginal()),
  isDraftReadonly: vi.fn(() => false),
}));
vi.mock('$lib/services/workflow', async (importOriginal) => ({
  ...(await importOriginal()),
  isPendingDeletion: vi.fn(() => false),
}));

const optional = { required: false, on_demand: true };

const fields = [
  { name: 'title', widget: 'string' },
  { name: 'alt', widget: 'string', ...optional },
  { name: 'width', widget: 'number', ...optional },
  { name: 'note', widget: 'string', required: false },
  { name: 'locked', widget: 'string', readonly: true, ...optional },
  { name: 'shared', widget: 'string', i18n: 'duplicate', ...optional },
  { name: 'local', widget: 'string', i18n: true, ...optional },
  { name: 'pairs', widget: 'keyvalue', i18n: 'duplicate_keys', ...optional },
  { name: 'flag', widget: 'boolean', ...optional },
  { name: 'gated', widget: 'string', condition: { field: 'flag', value: true }, ...optional },
  {
    name: 'seo',
    widget: 'object',
    ...optional,
    fields: [{ name: 'description', widget: 'string', required: false }],
  },
  {
    name: 'block',
    widget: 'object',
    i18n: 'duplicate',
    ...optional,
    types: [{ name: 'text', fields: [{ name: 'body', widget: 'string' }] }],
  },
  { name: 'items', widget: 'list', ...optional },
];

const items = fields.map((fieldConfig) => ({
  fieldConfig,
  keyPath: fieldConfig.name,
}));

/**
 * Build a draft.
 * @param {object} [values] Values keyed by locale.
 * @returns {object} Draft.
 */
const createDraft = (values = { en: {}, ja: {} }) => ({
  collectionName: 'posts',
  collection: {
    name: 'posts',
    _i18n: { i18nEnabled: true, defaultLocale: 'en', allLocales: ['en', 'ja'] },
  },
  fields,
  defaultLocale: 'en',
  isNew: false,
  currentValues: values,
  extraValues: { en: {}, ja: {} },
  validities: { en: {}, ja: {} },
});

/**
 * Get the names of the addable fields.
 * @param {object} args Arguments of `getAddableFields()`.
 * @returns {string[]} Names.
 */
const getNames = (args) =>
  getAddableFields({ fields: items, locale: 'en', ...args }).map((item) => item.keyPath);

describe('on-demand fields in the editor', () => {
  beforeEach(async () => {
    // The configuration is only loaded in a secure context
    vi.stubGlobal('isSecureContext', true);
    await initTestConfig({
      i18n: { locales: ['en', 'ja'] },
      output: { unset_optional_fields: true },
      collections: [{ name: 'posts', folder: 'content/posts', i18n: true, fields }],
    });
    vi.mocked(isDraftReadonly).mockReturnValue(false);
    vi.mocked(isPendingDeletion).mockReturnValue(false);
  });

  test('offers the unset fields the user can set', () => {
    expect(getNames({ draft: createDraft() })).toEqual([
      'alt',
      'width',
      'shared',
      'local',
      'pairs',
      'flag',
      'seo',
      'block',
      'items',
    ]);
  });

  test('leaves out the fields following the default locale in another locale', () => {
    expect(getNames({ draft: createDraft(), locale: 'ja' })).toEqual(['local']);
  });

  test('leaves out set, invalid and hidden fields', () => {
    const draft = createDraft({ en: { alt: '', flag: true }, ja: {} });

    draft.validities.en.width = { valid: false };

    expect(getNames({ draft })).toEqual([
      'shared',
      'local',
      'pairs',
      'gated',
      'seo',
      'block',
      'items',
    ]);
  });

  test('offers nothing without a candidate or a draft, or if nothing can be edited', () => {
    expect(getAddableFields({ draft: createDraft(), locale: 'en', fields: [items[0]] })).toEqual(
      [],
    );
    expect(getNames({ draft: undefined })).toEqual([]);
    expect(getNames({ draft: createDraft(), parentReadonly: true })).toEqual([]);

    vi.mocked(isDraftReadonly).mockReturnValue(true);
    expect(getNames({ draft: createDraft() })).toEqual([]);

    vi.mocked(isDraftReadonly).mockReturnValue(false);
    vi.mocked(isPendingDeletion).mockReturnValue(true);
    expect(getNames({ draft: createDraft() })).toEqual([]);
  });

  /**
   * Add a field to a new draft.
   * @param {string} name Field name.
   * @param {object} [values] Values keyed by locale.
   * @returns {object} Values keyed by locale.
   */
  const add = (name, values) => {
    const draft = createDraft(values);
    const fieldConfig = fields.find((field) => field.name === name);

    addOnDemandField({ draft, locale: 'en', fieldConfig, keyPath: name });

    return draft.currentValues;
  };

  test('gives an ordinary field a value', () => {
    expect(add('alt').en).toEqual({ alt: '' });
    expect(add('flag').en).toEqual({ flag: false });
    expect(add('items').en).toEqual({ items: [] });
    expect(add('shared')).toEqual({ en: { shared: '' }, ja: { shared: '' } });
  });

  test('adds an Object field with its subfields left unset', () => {
    expect(add('seo').en).toEqual({ seo: {} });
  });

  test('only marks an Object field with types as not added yet', () => {
    expect(add('block')).toEqual({ en: { block: null }, ja: { block: null } });
  });

  test('keeps the value another locale already has', () => {
    const values = add('block', { en: {}, ja: { 'block.type': 'text' } });

    expect(values).toEqual({ en: { block: null }, ja: { 'block.type': 'text' } });
  });
});
