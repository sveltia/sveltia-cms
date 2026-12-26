// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { validatorRegistry } from '$lib/services/api/registries';
import { cmsConfig, cmsConfigErrors } from '$lib/services/config';
import { initCmsConfig } from '$lib/services/config/init';

import { checkContent } from '.';

/** @type {any[]} */
const postFields = [
  { name: 'title', i18n: true },
  { name: 'draft', widget: 'boolean', default: false },
  { name: 'date', widget: 'datetime' },
  { name: 'author', widget: 'object', fields: [{ name: 'name' }] },
  { name: 'items', widget: 'list', fields: [{ name: 'name' }] },
  { name: 'kind' },
  { name: 'url', condition: { field: 'kind', value: 'link' } },
  { name: 'body', widget: 'markdown', i18n: true },
];

/** @type {any} */
const config = {
  backend: { name: 'github', repo: 'owner/repo' },
  media_folder: 'media',
  i18n: { structure: 'multiple_files', locales: ['en', 'fr'], default_locale: 'en' },
  collections: [
    { name: 'posts', folder: 'posts', i18n: true, fields: postFields },
    {
      name: 'pages',
      files: [
        { name: 'about', file: 'about.yml', fields: [{ name: 'heading' }] },
        {
          name: 'menu',
          file: 'menu.yml',
          fields: [{ name: 'items', widget: 'list', root: true, fields: [{ name: 'label' }] }],
        },
      ],
    },
  ],
  singletons: [{ name: 'home', file: 'home.yml', fields: [{ name: 'heading' }] }],
};

const data = {
  title: 'Hello',
  draft: false,
  date: new Date('2026-01-02T03:04:05Z'),
  author: { name: 'Me' },
  items: [{ name: 'x' }],
  kind: 'text',
  body: 'Text',
  unknown: 1,
};

/**
 * Freeze a value and everything in it.
 * @param {any} value Value.
 * @returns {any} The value.
 */
const freeze = (value) => {
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }

  return value;
};

/**
 * Get the key paths and types of the errors.
 * @param {Record<string, any>} args Arguments besides `config`.
 * @returns {Promise<string[]>} Errors.
 */
const getErrors = async (args) => {
  const { valid, errors } = await checkContent(/** @type {any} */ ({ config, ...args }));

  expect(valid).toBe(!errors.length);

  return errors.map(({ keyPath, type }) => `${keyPath}:${type}`);
};

describe('checkContent()', () => {
  beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    validatorRegistry.clear();
    vi.unstubAllGlobals();
  });

  test('accepts valid content without modifying anything', async () => {
    const before = structuredClone({ config, data });

    freeze(config);
    freeze(data);

    await expect(getErrors({ collection: 'posts', data })).resolves.toEqual([]);
    expect({ config, data }).toEqual(before);
  });

  test('reports errors in field order with localized messages', async () => {
    const result = await checkContent({
      config,
      collection: 'posts',
      data: { date: 'nope', author: 'x', items: [{}], kind: 'link', body: 'x' },
    });

    expect(result.errors.map(({ keyPath, type }) => `${keyPath}:${type}`)).toEqual([
      'title:valueMissing',
      'draft:valueMissing',
      'date:typeMismatch',
      'author:typeMismatch',
      'items.0.name:valueMissing',
      'url:valueMissing',
    ]);
    expect(result.errors[0].message).toBe('This field is required.');
  });

  test('reports nothing below a missing list or object', async () => {
    await expect(
      getErrors({ collection: 'posts', data: { ...data, author: undefined, items: undefined } }),
    ).resolves.toEqual(['author:valueMissing', 'items:valueMissing']);
  });

  test('checks only the localized fields in another locale', async () => {
    await expect(
      getErrors({ collection: 'posts', locale: 'fr', data: { body: 'Texte' } }),
    ).resolves.toEqual(['title:valueMissing']);
  });

  test('checks file collections, singletons and a root list', async () => {
    await expect(getErrors({ collection: 'pages', file: 'about', data: {} })).resolves.toEqual([
      'heading:valueMissing',
    ]);
    await expect(getErrors({ collection: '_singletons', file: 'home', data: {} })).resolves.toEqual(
      ['heading:valueMissing'],
    );
    await expect(
      getErrors({ collection: 'pages', file: 'menu', data: [{ label: 'a' }, { label: '' }] }),
    ).resolves.toEqual(['items.1.label:valueMissing']);
    await expect(
      getErrors({ collection: 'pages', file: 'menu', data: { items: [] } }),
    ).resolves.toEqual(['items:typeMismatch']);
    await expect(getErrors({ collection: 'pages', file: 'about', data: [] })).rejects.toThrow(
      TypeError,
    );
  });

  test('runs the registered validators', async () => {
    /**
     * Report a title that’s taken, for an existing entry of an entry collection only.
     * @param {any} args Arguments.
     * @returns {Record<string, string> | undefined} Messages.
     */
    const validate = ({ data: { title }, isNew, file }) =>
      !isNew && !file && title === 'Hello' ? { title: 'Taken.' } : undefined;

    validatorRegistry.add({ validate });

    await expect(checkContent({ config, collection: 'posts', data })).resolves.toEqual({
      valid: false,
      errors: [{ keyPath: 'title', type: 'customError', message: 'Taken.' }],
    });
  });

  test('handles overlapping calls with different configurations', async () => {
    const other = {
      backend: config.backend,
      media_folder: 'media',
      collections: [{ name: 'notes', folder: 'notes', fields: [{ name: 'note' }] }],
    };

    await expect(
      Promise.allSettled([
        getErrors({ collection: 'posts', data }),
        getErrors({ config: other, collection: 'notes', data: {} }),
        getErrors({ config: other, collection: 'posts', data: {} }),
        getErrors({ collection: 'posts', data }),
      ]),
    ).resolves.toEqual([
      { status: 'fulfilled', value: [] },
      { status: 'fulfilled', value: ['note:valueMissing'] },
      { status: 'rejected', reason: expect.any(Error) },
      { status: 'fulfilled', value: [] },
    ]);
  });

  test('doesn’t get in the way of a later CMS.init()', async () => {
    await getErrors({ collection: 'posts', data });
    // happy-dom leaves it unset
    vi.stubGlobal('isSecureContext', true);
    await initCmsConfig({ ...structuredClone(config), load_config_file: false, site_url: '' });

    expect(cmsConfigErrors.current).toEqual([]);
    expect(cmsConfig.current?.collections).toHaveLength(2);
  });
});

describe('checkContent() with a time zone next to a date', () => {
  /** @type {any} */
  const zonedConfig = {
    backend: { name: 'github', repo: 'owner/repo' },
    media_folder: 'media',
    collections: [
      {
        name: 'events',
        folder: 'events',
        fields: [
          { name: 'title' },
          {
            name: 'start',
            widget: 'datetime',
            min: '2027-01-01T00:00',
            fields: ['datetime', 'timezone'],
          },
          { name: 'end', widget: 'datetime', required: false, fields: ['datetime', 'timezone'] },
        ],
      },
    ],
  };

  const start = { datetime: '2027-03-01T14:30:00-05:00', timezone: 'America/New_York' };

  test.each([
    ['a date with a time zone', { start, end: null }, []],
    ['an optional date', { start, end: start }, []],
    ['a date without a time zone', { start: { datetime: start.datetime }, end: null }, []],
    ['a date saved before the option was added', { start: start.datetime, end: '' }, []],
    ['an empty date', { start: { datetime: '', timezone: '' } }, ['start.datetime:valueMissing']],
    ['an unreadable date', { start: { datetime: 'TBD' } }, ['start.datetime:typeMismatch']],
    [
      // Still 2026 in New York, but not in UTC
      'a date out of range in its time zone',
      { start: { ...start, datetime: '2026-12-31T22:00:00-05:00' } },
      ['start.datetime:rangeUnderflow'],
    ],
  ])('checks %s', async (_label, values, expected) => {
    const { errors } = await checkContent({
      config: zonedConfig,
      collection: 'events',
      data: { title: 'Event', ...values },
    });

    expect(errors.map(({ keyPath, type }) => `${keyPath}:${type}`)).toEqual(expected);
  });
});
