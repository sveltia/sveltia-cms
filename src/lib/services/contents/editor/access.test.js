// @vitest-environment happy-dom
// @ts-nocheck
import { beforeAll, describe, expect, it } from 'vitest';

import { initTestConfig } from '$lib/test/config';

import { getFieldEditAccess } from './access';

const fields = [
  {
    name: 'tags',
    widget: 'list',
    i18n: true,
    field: { name: 'tag', widget: 'string', i18n: true },
  },
  { name: 'title', widget: 'string', i18n: true },
  {
    name: 'local',
    widget: 'object',
    fields: [{ name: 'note', widget: 'string', i18n: true }],
  },
  {
    name: 'blocks',
    widget: 'list',
    i18n: true,
    types: [
      {
        name: 'card',
        fields: [
          {
            name: 'meta',
            widget: 'object',
            i18n: true,
            readonly: true,
            fields: [{ name: 'id', widget: 'string', i18n: true }],
          },
          { name: 'text', widget: 'string', i18n: true },
        ],
      },
    ],
  },
];

const values = {
  title: 'Hello',
  'local.note': 'n',
  'blocks.0.type': 'card',
  'blocks.0.text': 't',
  'blocks.0.meta.id': '1',
};

/**
 * Get the access to a field.
 * @param {string} keyPath Key path.
 * @param {string} [locale] Locale.
 * @param {object} [valueMap] Values.
 * @returns {any} Access.
 */
const getAccess = (keyPath, locale = 'en', valueMap = values) => {
  const i18n = { i18nEnabled: true, allLocales: ['en', 'fr'], defaultLocale: 'en' };

  const draft = {
    isNew: false,
    isIndexFile: false,
    collectionName: 'posts',
    collection: { name: 'posts', _type: 'entry', _i18n: i18n },
    fields,
    defaultLocale: 'en',
    currentLocales: { en: true, fr: true },
    currentValues: { en: valueMap, fr: valueMap },
  };

  return getFieldEditAccess({ draft, locale, keyPath, valueMap });
};

describe('getFieldEditAccess()', () => {
  beforeAll(async () => {
    // The configuration is only loaded in a secure context
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });

    await initTestConfig({
      i18n: { structure: 'single_file', locales: ['en', 'fr'] },
      collections: [{ name: 'posts', folder: 'content/posts', i18n: true, fields }],
    });
  });

  it('returns nothing for an unknown field', () => {
    expect(getAccess('nope')).toBeUndefined();
  });

  it('describes a field that can be edited', () => {
    expect(getAccess('title')).toEqual({
      fieldConfig: expect.objectContaining({ name: 'title' }),
      parentConfig: undefined,
      missingKeyPath: undefined,
      isShown: true,
      isDuplicated: false,
      autoSet: false,
      readonly: false,
    });
  });

  it('doesn’t take a variable type for a field', () => {
    const access = getAccess('blocks.0.text', 'fr');

    expect(access).toMatchObject({ isShown: true, readonly: false });
    expect(access.parentConfig.name).toBe('card');
  });

  it('follows a read-only field holding the field', () => {
    expect(getAccess('blocks.0.meta.id').readonly).toBe(true);
  });

  it('isn’t shown in a locale where the field holding it isn’t', () => {
    expect(getAccess('local.note', 'en').isShown).toBe(true);
    expect(getAccess('local.note', 'fr').isShown).toBe(false);
  });

  it('tells which object or list item is missing', () => {
    expect(getAccess('local.note', 'en', { local: null }).missingKeyPath).toBe('local');
    expect(getAccess('tags.3').missingKeyPath).toBe('tags.3');
    expect(getAccess('blocks.0.text', 'en', values).missingKeyPath).toBeUndefined();
  });
});
