// @vitest-environment happy-dom
import { beforeEach, describe, expect, test } from 'vitest';

import { customComponentRegistry } from '$lib/services/api/registries';
import { cmsConfigErrors } from '$lib/services/config';
import { getCollection } from '$lib/services/contents/collection';
import { getSortKeyLabel } from '$lib/services/contents/collection/view/sort-keys';
import { getEntrySummary } from '$lib/services/contents/entry/summary';
import { getFieldDisplayValue } from '$lib/services/contents/entry/values';
import { formatSummary } from '$lib/services/contents/fields/list/helpers';
import { formatSummary as formatObjectSummary } from '$lib/services/contents/fields/object/helpers';
import { formatComponentSummary } from '$lib/services/contents/fields/rich-text/components/summary';
import { createMockEntry, initTestConfig, setEntries } from '$lib/test/config';

const KIND_FIELD = {
  name: 'kind',
  widget: 'select',
  options: [
    { label: 'Unit', value: 'unit' },
    { label: 'End-to-end', value: 'e2e' },
  ],
};

const TESTS_FIELD = { name: 'tests', widget: 'relation', collection: 'tests', multiple: true };
const TEST_FIELD = { name: 'test', widget: 'relation', collection: 'tests' };

const CITY_FIELD = {
  name: 'city',
  widget: 'relation',
  collection: 'data',
  file: 'places',
  value_field: '{{cities.*.id}}',
  display_fields: ['{{cities.*.name}}'],
};

const FLAG_FIELD = {
  name: 'flag',
  widget: 'select',
  options: [
    { label: 'No', value: false },
    { label: 'Yes', value: true },
  ],
};

const POST_FIELDS = [
  { name: 'batches', widget: 'list', field: { ...TESTS_FIELD, name: 'batch' } },
  { name: 'shared', widget: 'relation', collection: '_singletons', file: 'about' },
  FLAG_FIELD,
  { ...FLAG_FIELD, name: 'flags', multiple: true },
  {
    name: 'labelled',
    widget: 'relation',
    collection: 'data',
    file: 'places',
    display_fields: ['{{cities.*.name}}'],
  },
  { name: 'title', widget: 'string' },
  KIND_FIELD,
  { ...KIND_FIELD, name: 'kinds', multiple: true },
  TEST_FIELD,
  TESTS_FIELD,
  CITY_FIELD,
  { name: 'listed', widget: 'list', field: { ...TEST_FIELD, name: 'item' } },
  {
    name: 'meta',
    widget: 'object',
    fields: [{ name: '@type', widget: 'string' }, TEST_FIELD, { name: 'count', widget: 'number' }],
  },
  { name: 'body', widget: 'richtext' },
  { name: 'page', widget: 'relation', collection: 'pages' },
];

/**
 * Get the `posts` collection.
 * @returns {any} Collection.
 */
const posts = () => /** @type {any} */ (getCollection('posts'));

/**
 * Get the display value of a key path in the given values.
 * @param {string} keyPath Key path.
 * @param {Record<string, any>} valueMap Values.
 * @param {Record<string, any>} [options] Other arguments.
 * @returns {string} Display value.
 */
const display = (keyPath, valueMap, options = {}) =>
  getFieldDisplayValue({
    collectionName: 'posts',
    keyPath,
    valueMap,
    locale: '_default',
    ...options,
  });

beforeEach(async () => {
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });

  await initTestConfig({
    i18n: { structure: 'single_file', locales: ['en', 'fr', 'de'], default_locale: 'en' },
    singletons: [
      { name: 'about', file: 'data/about.yml', fields: [{ name: 'title', widget: 'string' }] },
    ],
    collections: /** @type {any} */ ([
      { name: 'posts', folder: 'content/posts', fields: POST_FIELDS },
      {
        name: 'tests',
        folder: 'content/tests',
        fields: [
          { name: 'title', widget: 'string' },
          { name: 'slug', widget: 'string' },
          { name: 'date', widget: 'datetime' },
          { name: 'author', widget: 'relation', collection: 'authors' },
          KIND_FIELD,
          { name: 'done', widget: 'boolean' },
        ],
      },
      {
        name: 'pages',
        folder: 'content/pages',
        i18n: true,
        fields: [{ name: 'title', widget: 'string', i18n: true }],
      },
      { name: 'authors', folder: 'content/authors', fields: [{ name: 'name', widget: 'string' }] },
      {
        name: 'data',
        files: [
          {
            name: 'places',
            file: 'data/places.yml',
            fields: [
              {
                name: 'cities',
                widget: 'list',
                fields: [
                  { name: 'id', widget: 'string' },
                  { name: 'name', widget: 'string' },
                  { name: 'country', widget: 'string' },
                ],
              },
            ],
          },
        ],
      },
    ]),
  });

  expect(cmsConfigErrors.current).toEqual([]);

  setEntries([
    createMockEntry({
      slug: 'one',
      folder: 'content/tests',
      content: {
        _default: {
          title: 'First',
          slug: 'custom',
          date: '2026-09-12',
          author: 'jane',
          kind: 'e2e',
          done: false,
        },
      },
    }),
    createMockEntry({
      slug: 'two',
      folder: 'content/tests',
      content: { _default: { title: 'Second', author: 'nobody', kind: 'unit' } },
    }),
    createMockEntry({
      slug: 'home',
      folder: 'content/pages',
      content: { en: { title: 'Home' }, fr: { title: 'Accueil' }, de: { title: '' } },
    }),
    createMockEntry({
      slug: 'fr-only',
      folder: 'content/pages',
      content: { fr: { title: 'Seul' } },
    }),
    createMockEntry({
      slug: 'jane',
      folder: 'content/authors',
      content: { _default: { name: 'Jane' } },
    }),
    createMockEntry({
      slug: 'places',
      folder: 'data',
      extension: 'yml',
      content: {
        _default: {
          'cities.0.id': 'yyz',
          'cities.0.name': 'Toronto',
          'cities.0.country': 'Canada',
          'cities.1.id': 'tyo',
          'cities.1.name': 'Tokyo',
          'cities.1.country': 'Japan',
          'cities.2.id': 'yyz',
          'cities.2.name': 'Toronto again',
          'cities.2.country': 'Canada',
        },
      },
    }),
  ]);
});

describe('references with `.@`', () => {
  test('reads the label or value of a Select field option', () => {
    expect(display('kind.@label', { kind: 'e2e' })).toBe('End-to-end');
    expect(display('kind.@value', { kind: 'e2e' })).toBe('e2e');
    expect(display('kind.@other', { kind: 'e2e' })).toBe('');
    expect(
      display('kind.@other', { kind: 'e2e' }, { transformations: [{ method: 'upper' }] }),
    ).toBe('');
    expect(display('kind.@label', {})).toBe('');
    expect(display('kind.@value', {})).toBe('');
    expect(display('kinds.@label', { 'kinds.0': 'unit', 'kinds.1': 'e2e' })).toBe(
      'Unit, End-to-end',
    );
    expect(
      display('kind.@value', { kind: 'e2e' }, { transformations: [{ method: 'upper' }] }),
    ).toBe('E2E');
  });

  test('reads a field of the related entry', () => {
    expect(display('test.@title', { test: 'one' })).toBe('First');
    expect(display('test.@slug', { test: 'one' })).toBe('one');
    expect(display('test.@fields.slug', { test: 'one' })).toBe('custom');
    expect(display('test.@locale', { test: 'one' })).toBe('');
    expect(display('test.@kind', { test: 'one' })).toBe('End-to-end');
    expect(display('test.@kind.@value', { test: 'one' })).toBe('e2e');
    expect(display('test.@author.@name', { test: 'one' })).toBe('Jane');
  });

  test('returns an empty string for what isn’t there', () => {
    expect(display('test.@title', {})).toBe('');
    expect(display('test.@title', { test: '' })).toBe('');
    expect(display('test.@title', { test: 'none' })).toBe('');
    expect(display('test.@missing', { test: 'one' })).toBe('');
    expect(display('test.@author.@name', { test: 'two' })).toBe('');
    expect(display('test.@title', {}, { transformations: [{ method: 'upper' }] })).toBe('');
  });

  test('applies transformations to the value found', () => {
    const transformations = [{ method: 'date', args: { format: 'YYYY' } }];

    expect(display('test.@date', { test: 'one' }, { transformations })).toBe('2026');
    expect(display('test.@slug', { test: 'one' }, { transformations: [{ method: 'upper' }] })).toBe(
      'ONE',
    );
  });

  test('reads the entry in the current locale, falling back to the default one', () => {
    expect(display('page.@title', { page: 'home' }, { locale: 'fr' })).toBe('Accueil');
    expect(display('page.@title', { page: 'home' }, { locale: 'de' })).toBe('Home');
    expect(display('page.@title', { page: 'fr-only' }, { locale: 'de' })).toBe('');
  });

  test('reads a related entry that hasn’t been saved yet', () => {
    const entry = createMockEntry({
      slug: 'new',
      folder: 'content/tests',
      content: { _default: { title: 'Unsaved' } },
    });

    expect(
      display(
        'test.@title',
        { test: 'new' },
        {
          pendingEntries: [{ collectionName: 'tests', entry }],
        },
      ),
    ).toBe('Unsaved');
  });

  test('shows no locale for a reference on a site without i18n', () => {
    expect(display('test.@locale', { test: 'one' })).toBe('');
    expect(display('test.@locale', { test: 'one' }, { locale: 'fr' })).toBe('fr');
  });

  test('reads an untranslated file from a translated entry', () => {
    setEntries([
      createMockEntry({
        slug: 'about',
        folder: 'data',
        extension: 'yml',
        content: { _default: { title: 'About' } },
      }),
    ]);

    expect(display('shared.@title', { shared: 'about' }, { locale: 'fr' })).toBe('About');
  });

  test('resolves the summaries of fields within an editor component', () => {
    const args = { collectionName: 'posts', componentName: 'box', locale: '_default' };

    customComponentRegistry.set(
      'box',
      /** @type {any} */ ({
        id: 'box',
        fields: [{ name: 'meta', widget: 'object', fields: [TEST_FIELD] }],
      }),
    );

    expect(
      formatObjectSummary({
        ...args,
        keyPath: 'body:c1:meta',
        valueMap: { 'body:c1:meta.test': 'one' },
        summaryTemplate: '{{test.@title}}',
      }),
    ).toBe('First');

    customComponentRegistry.delete('box');
  });

  test('reads what each item of a List field with a multiple subfield refers to', () => {
    // The last item holds none
    const valueMap = { 'batches.0.0': 'one', 'batches.0.1': 'two', 'batches.1': [] };

    expect(display('batches.@title', valueMap)).toBe('First, Second');
    expect(display('batches.0.@title', valueMap)).toBe('First, Second');
  });

  test('gives `ternary` the stored value', () => {
    const transformations = [{ method: 'ternary', args: { truthyValue: 'y', falsyValue: 'n' } }];

    expect(display('flag.@value', { flag: false }, { transformations })).toBe('n');
    expect(display('flags.0.@label', { 'flags.0': false })).toBe('No');
    expect(
      formatComponentSummary({
        template: "{{flag}}: {{flag | ternary('y', 'n')}} {{test.@done | ternary('y', 'n')}}",
        values: { flag: false, test: 'one' },
        fieldArgs: { collectionName: 'posts', componentName: '' },
      }),
    ).toBe('No: n n');
  });

  test('labels a table view column made of a reference', () => {
    expect(getSortKeyLabel({ collection: posts(), key: 'test.@title' })).toBe('test – title');
    expect(getSortKeyLabel({ collection: posts(), key: 'meta.@type' })).toBe('meta – @type');
  });

  test('passes the unsaved entries to an Object field summary', () => {
    const entry = createMockEntry({
      slug: 'new',
      folder: 'content/tests',
      content: { _default: { title: 'Unsaved' } },
    });

    expect(
      formatObjectSummary({
        collectionName: 'posts',
        locale: '_default',
        keyPath: 'meta',
        valueMap: { 'meta.test': 'new' },
        summaryTemplate: '{{test.@title}}',
        pendingEntries: [{ collectionName: 'tests', entry }],
      }),
    ).toBe('Unsaved');
  });

  test('passes the unsaved entries to a summary with no template', () => {
    const entry = createMockEntry({
      slug: 'new',
      folder: 'content/tests',
      content: { _default: { title: 'Unsaved' } },
    });

    const args = {
      collectionName: 'posts',
      locale: '_default',
      pendingEntries: [{ collectionName: 'tests', entry }],
    };

    expect(
      formatSummary({
        ...args,
        keyPath: 'listed',
        index: 0,
        hasSingleSubField: true,
        valueMap: { 'listed.0': 'new' },
      }),
    ).toBe('Unsaved');
    expect(
      formatObjectSummary({ ...args, keyPath: 'meta', valueMap: { 'meta.test': 'new' } }),
    ).toBe('Unsaved');
  });

  test('doesn’t take the first list item when the value doesn’t stand for one', () => {
    expect(display('labelled.@cities.*.country', { labelled: 'places' })).toBe('');
  });

  test('lists the values of multiple references', () => {
    const valueMap = { 'tests.0': 'one', 'tests.1': 'two', 'tests.2': 'none' };

    expect(display('tests.@title', valueMap)).toBe('First, Second');
    expect(display('tests.0.@title', valueMap)).toBe('First');
    expect(display('tests.@title', valueMap, { transformations: [{ method: 'upper' }] })).toBe(
      'FIRST, SECOND',
    );
    expect(display('listed.@title', { 'listed.0': 'two' })).toBe('Second');
    expect(display('listed.0.@title', { 'listed.0': 'two' })).toBe('Second');
  });

  test('reads the list item a value of a referenced file stands for', () => {
    expect(display('city.@cities.*.country', { city: 'tyo' })).toBe('Japan');
    expect(display('city.@cities.*.name', { city: 'yyz' })).toBe('Toronto');
  });

  test('leaves a field name starting with `@` alone', () => {
    expect(display('meta.@type', { 'meta.@type': 'Article' })).toBe('Article');
  });

  test('works in an entry summary', () => {
    const entry = createMockEntry({
      slug: 'post',
      content: { _default: { title: 'Post', test: 'one' } },
    });

    expect(
      getEntrySummary(posts(), entry, {
        useTemplate: true,
        template: "{{test.@title}} ({{test.@date | date('YYYY')}}, {{test.@missing}})",
      }),
    ).toBe('First (2026, )');
  });

  test('works in Object and List field summaries', () => {
    const args = { collectionName: 'posts', locale: '_default' };

    expect(
      formatObjectSummary({
        ...args,
        keyPath: 'meta',
        valueMap: { 'meta.@type': 'Article' },
        summaryTemplate: '{{@type}}',
      }),
    ).toBe('Article');
    expect(
      formatSummary({
        ...args,
        keyPath: 'listed',
        index: 0,
        hasSingleSubField: true,
        valueMap: { 'listed.0': 'one' },
        summaryTemplate: '{{item}}: {{item.@title}}{{other.@title}}',
      }),
    ).toBe('First: First');
  });

  test('works in an editor component summary, showing labels for plain tags', () => {
    expect(
      formatComponentSummary({
        template: '{{kind}} / {{test.@title}}',
        values: { kind: 'e2e', test: 'one' },
        fieldArgs: { collectionName: 'posts', componentName: '' },
      }),
    ).toBe('End-to-end / First');
  });
});
