// @vitest-environment happy-dom
import { describe, expect, test, vi } from 'vitest';

import { setUpCheck } from '$lib/test/content-check';

import { reportValues } from './values';

/** @type {any[]} */
const fields = [
  {
    name: 'color',
    widget: 'select',
    options: [
      { label: 'Red', value: 'red' },
      { label: 'Two', value: 2 },
    ],
  },
  { name: 'colors', widget: 'select', multiple: true, options: ['red'] },
  { name: 'date', widget: 'datetime' },
  { name: 'flag', widget: 'boolean' },
  { name: 'count', widget: 'number', required: false },
  { name: 'meta', widget: 'object', required: false, fields: [{ name: 'at', widget: 'datetime' }] },
  { name: 'one', widget: 'list', min: 1, max: 1, fields: [{ name: 'a' }] },
  { name: 'tags', widget: 'list' },
  { name: 'colorList', widget: 'list', field: { name: 'c', widget: 'select', options: ['red'] } },
  {
    name: 'block',
    widget: 'object',
    typeKey: 'kind',
    types: [{ name: 'text', fields: [{ name: 'at', widget: 'datetime' }] }, { name: 'empty' }],
  },
  { name: 'blocks', widget: 'list', types: [{ name: 'text', fields: [{ name: 'body' }] }] },
  { name: 'pairs', widget: 'keyvalue' },
  { name: 'snippet', widget: 'code' },
  { name: 'source', widget: 'code', output_code_only: true },
  { name: 'photos', widget: 'image', multiple: true },
  { name: 'kind' },
  {
    name: 'url',
    widget: 'select',
    options: ['a'],
    condition: { field: 'kind', value: 'link' },
  },
];

/**
 * Run the checks against content.
 * @param {Record<string, any>} data Content.
 * @returns {Promise<[string, string, string][]>} Key paths, types and messages of the errors.
 */
const check = async (data) => {
  const { context, collector } = await setUpCheck(fields, data);

  reportValues({ context, content: data, collector });

  return collector
    .getErrors(context.draft.fields)
    .map((/** @type {any} */ error) => [error.keyPath, error.type, error.message]);
};

describe('reportValues()', () => {
  test('accepts valid values and ones reported elsewhere', async () => {
    await expect(
      check({
        color: 2,
        colors: ['red', '', null],
        date: '2026-01-02T03:04',
        flag: false,
        count: 1,
        meta: { at: '' },
        one: [{ a: 'x' }],
        tags: 'x',
        colorList: ['red'],
        block: { kind: 'empty' },
        blocks: [{ type: 'text', body: 'x' }, 'x'],
        kind: 'text',
        url: 'z',
      }),
    ).resolves.toEqual([]);
    await expect(check({ meta: null, block: null, blocks: [] })).resolves.toEqual([]);
  });

  test('reports unknown options and type names, and dates that can’t be read', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(
      check({
        color: '2',
        colors: ['red', 'blue'],
        date: 'nope',
        meta: { at: 'nope' },
        colorList: ['blue'],
        block: { kind: 'other' },
        blocks: [{ body: 'x' }],
      }),
    ).resolves.toEqual([
      ['color', 'optionMismatch', 'The value is not one of the options.'],
      ['colors', 'optionMismatch', 'The value is not one of the options.'],
      ['date', 'typeMismatch', 'The value is not a valid date/time.'],
      ['meta.at', 'typeMismatch', 'The value is not a valid date/time.'],
      ['colorList.0', 'optionMismatch', 'The value is not one of the options.'],
      ['block.kind', 'optionMismatch', 'The type name "other" is not configured.'],
      ['blocks.0.type', 'optionMismatch', 'The type name is missing.'],
    ]);
    error.mockRestore();
  });

  test('reports required values the editor would replace', async () => {
    await expect(check({ flag: null, count: '', one: [] })).resolves.toEqual([
      ['flag', 'valueMissing', 'This field is required.'],
      ['one', 'valueMissing', 'This field is required.'],
    ]);
  });

  test('reports an object or list in a simple list', async () => {
    const errors = await check({ tags: ['a', { a: 1 }, ['b'], null] });

    expect(errors.filter(([keyPath]) => keyPath.startsWith('tags'))).toEqual([
      ['tags.1', 'typeMismatch', 'The value has the wrong type for this field.'],
      ['tags.2', 'typeMismatch', 'The value has the wrong type for this field.'],
    ]);
  });

  test('reports values of the wrong shape', async () => {
    await expect(
      check({
        colors: [{ a: 1 }, ['red']],
        meta: [{ at: '' }],
        one: [['a']],
        blocks: [['a']],
        pairs: { a: 'x', 'b.c': { d: 1 } },
        snippet: ['x'],
        source: { code: 'x', lang: 'js' },
        photos: ['/a.png', { src: '/a.png' }],
      }),
    ).resolves.toEqual(
      [
        'colors.0',
        'colors.1',
        'meta',
        'one.0',
        'blocks.0',
        expect.stringMatching(/^pairs\.b.*c$/),
        'snippet',
        'source',
        'photos.1',
      ].map((keyPath) => [keyPath, 'typeMismatch', 'The value has the wrong type for this field.']),
    );
  });

  test('accepts values of the right shape', async () => {
    await expect(
      check({
        meta: [],
        pairs: { a: 'x' },
        snippet: { code: 'x', lang: 'js' },
        source: 'x',
        photos: ['/a.png'],
      }),
    ).resolves.toEqual([]);
    await expect(check({ pairs: [], snippet: [], photos: '/a.png' })).resolves.toEqual([]);
  });

  test('ignores an empty single-item list in a locale it can’t be edited in', async () => {
    const data = { one: [] };
    const field = { name: 'one', widget: 'list', min: 1, max: 1, fields: [{ name: 'a' }] };
    const i18n = { structure: 'multiple_files', locales: ['en', 'fr'], default_locale: 'en' };

    const collections = [
      {
        name: 'posts',
        folder: 'posts',
        i18n: true,
        fields: [{ name: 'title', i18n: true }, field],
      },
    ];

    /**
     * Get the key paths of the errors in a locale.
     * @param {string} locale Locale.
     * @returns {Promise<string[]>} Key paths.
     */
    const getKeyPaths = async (locale) => {
      const { context, collector } = await setUpCheck([], data, {
        config: { i18n, collections },
        locale,
      });

      reportValues({ context, content: data, collector });

      return collector
        .getErrors(context.draft.fields)
        .map((/** @type {any} */ { keyPath }) => keyPath);
    };

    await expect(getKeyPaths('en')).resolves.toEqual(['one']);
    await expect(getKeyPaths('fr')).resolves.toEqual([]);
  });
});
