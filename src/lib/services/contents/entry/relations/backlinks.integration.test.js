// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { customComponentRegistry } from '$lib/services/api/registries';
import { collectors } from '$lib/services/config';
import { parseRichTextFieldConfig } from '$lib/services/config/parser/fields/rich-text';
import { getCompanionCollectionName } from '$lib/services/contents/collection/companion-names';
import { getMainEntry } from '$lib/services/contents/collection/companions';
import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import { fieldConfigCacheMap } from '$lib/services/contents/entry/fields';
import { getBacklinks } from '$lib/services/contents/entry/relations/backlinks';
import { AUTHOR_CARD, MENTION, registerComponents } from '$lib/test/component-references';
import { createCollectors } from '$lib/test/config-parser';
import { createMockEntry } from '$lib/test/factories';

const i18n = { defaultLocale: '_default' };
const body = { name: 'body', label: 'Body', widget: 'markdown' };
const tagged = { name: 'author', label: 'Writer', widget: 'relation', collection: 'authors' };

/** @type {Record<string, any>} */
const collections = {
  authors: {
    name: 'authors',
    _type: 'entry',
    fields: [{ name: 'name' }, { name: 'id' }],
    _i18n: i18n,
    _file: {},
  },
  posts: {
    name: 'posts',
    label: 'Posts',
    _type: 'entry',
    fields: [{ name: 'title' }, body, tagged],
    index_file: { fields: [{ name: 'intro', label: 'Intro', widget: 'markdown' }] },
    _file: { extension: 'md', fullPathRegEx: /^content\/posts\/(?<subPath>[^/]+)\.md$/ },
    _i18n: i18n,
  },
  pages: {
    name: 'pages',
    label: 'Pages',
    _type: 'file',
    _fileMap: {
      about: { name: 'about', label: 'About', fields: [body], _i18n: i18n, _file: {} },
    },
    _i18n: i18n,
  },
};

const companionName = getCompanionCollectionName('posts', 'extra');

collections[companionName] = {
  name: companionName,
  _type: 'entry',
  fields: [body],
  _i18n: i18n,
  _file: { extension: 'md' },
};

vi.mock('$lib/services/config', () => ({
  cmsConfig: { current: {} },
  collectors: {},
}));

vi.mock('$lib/services/contents/collection', async (importOriginal) => ({
  .../** @type {Record<string, any>} */ (await importOriginal()),
  getCollection: vi.fn((name) => collections[name]),
  getCollectionLabel: vi.fn(({ label, name }) => label ?? name),
}));

vi.mock('$lib/services/contents/collection/entries', () => ({
  getEntriesByCollection: vi.fn(),
}));

vi.mock('$lib/services/contents/collection/companions', () => ({ getMainEntry: vi.fn() }));

vi.mock('$lib/services/contents/entry/summary', async (importOriginal) => ({
  .../** @type {Record<string, any>} */ (await importOriginal()),
  getEntrySummary: vi.fn((_collection, { slug }) => slug),
}));

const jane = createMockEntry({
  slug: 'jane',
  folder: 'content/authors',
  content: { _default: { name: 'Jane', id: 7 } },
});

/**
 * Create an entry of a collection.
 * @param {string} folder Folder.
 * @param {string} slug Slug.
 * @param {Record<string, any>} content Content.
 * @returns {any} Entry.
 */
const create = (folder, slug, content) =>
  createMockEntry({ slug, folder: `content/${folder}`, content: { _default: content } });

/**
 * Register a field as the config parser does.
 * @param {any} fieldConfig Field configuration.
 * @param {any} context Context.
 */
const parse = (fieldConfig, context) => {
  parseRichTextFieldConfig({ config: fieldConfig, context, collectors });
};

/**
 * Get the backlinks of the author.
 * @returns {any[]} Backlinks.
 */
const getLinks = () => getBacklinks({ collectionName: 'authors', entry: jane });

beforeEach(() => {
  Object.assign(collectors, createCollectors());
  customComponentRegistry.clear();
  fieldConfigCacheMap.clear();
  vi.mocked(getEntriesByCollection).mockReturnValue([]);
});

describe('getBacklinks() with editor components', () => {
  test('lists entries referencing the target only from a component', () => {
    registerComponents(AUTHOR_CARD);
    parse(body, { collection: collections.posts, typedKeyPath: 'body' });
    vi.mocked(getEntriesByCollection).mockReturnValue([
      create('posts', 'b', { body: '::author[jane]' }),
      create('posts', 'a', { body: 'Text\n\n::author[jane]' }),
      create('posts', 'c', { body: '::author[john]' }),
    ]);

    expect(getLinks()).toEqual([
      expect.objectContaining({
        collectionName: 'posts',
        collectionLabel: 'Posts',
        summary: 'a',
        fieldLabel: 'Body › Author Card › Author',
      }),
      expect.objectContaining({ summary: 'b' }),
    ]);
  });

  test('lists an entry once, preferring its Relation field, and never itself', () => {
    registerComponents(AUTHOR_CARD, MENTION);
    parse(body, { collection: collections.posts, typedKeyPath: 'body' });
    collectors.relationFields.add({
      fieldConfig: /** @type {any} */ (tagged),
      context: { collection: collections.posts, typedKeyPath: 'author' },
    });
    vi.mocked(getEntriesByCollection).mockReturnValue([
      create('posts', 'a', { author: 'jane', body: '@(jane) @(jane)' }),
      { ...create('posts', 'self', { body: '@(jane)' }), id: jane.id },
    ]);

    expect(getLinks()).toEqual([expect.objectContaining({ fieldLabel: 'Writer' })]);
  });

  test('compares numeric values as strings', () => {
    registerComponents({
      ...AUTHOR_CARD,
      fields: [{ ...AUTHOR_CARD.fields[0], value_field: 'id' }],
    });
    parse(body, { collection: collections.posts, typedKeyPath: 'body' });
    vi.mocked(getEntriesByCollection).mockReturnValue([
      create('posts', 'a', { body: '::author[7]' }),
    ]);

    expect(getLinks()).toHaveLength(1);
  });

  test('ignores a component nobody allows', () => {
    registerComponents(AUTHOR_CARD);
    parse(
      { ...body, editor_components: ['image'] },
      { collection: collections.posts, typedKeyPath: 'body' },
    );
    vi.mocked(getEntriesByCollection).mockReturnValue([
      create('posts', 'a', { body: '::author[jane]' }),
    ]);

    expect(getLinks()).toEqual([]);
  });

  test('lists collection files and companion files', () => {
    registerComponents(AUTHOR_CARD);
    parse(body, {
      collection: collections.pages,
      collectionFile: collections.pages._fileMap.about,
      typedKeyPath: 'body',
    });
    parse(body, { collection: collections[companionName], typedKeyPath: 'body' });

    const main = create('posts', 'main', {});

    vi.mocked(getMainEntry).mockImplementation((_name, entry) =>
      entry.slug === 'with-main' ? main : undefined,
    );
    vi.mocked(getEntriesByCollection).mockImplementation((name) =>
      name === 'pages'
        ? [
            create('pages', 'about', { body: '::author[jane]' }),
            create('pages', 'other', { body: '::author[jane]' }),
          ]
        : [
            create('posts', 'with-main', { body: '::author[jane]' }),
            create('posts', 'orphan', { body: '::author[jane]' }),
          ],
    );

    expect(getLinks()).toEqual([
      expect.objectContaining({ collectionName: 'pages', fileName: 'about', summary: 'about' }),
      expect.objectContaining({ collectionName: 'posts', summary: 'main', entry: main }),
    ]);
  });

  test('reads the fields of the index file only in the index file', () => {
    registerComponents(AUTHOR_CARD);
    parse(body, { collection: collections.posts, typedKeyPath: 'body' });
    parse(
      { name: 'intro', label: 'Intro', widget: 'markdown' },
      { collection: collections.posts, typedKeyPath: 'intro', isIndexFile: true },
    );
    vi.mocked(getEntriesByCollection).mockReturnValue([
      create('posts', '_index', { intro: '::author[jane]', body: '::author[jane]' }),
      create('posts', 'a', { intro: '::author[jane]' }),
    ]);

    expect(getLinks()).toEqual([
      expect.objectContaining({ summary: '_index', fieldLabel: 'Intro › Author Card › Author' }),
    ]);
  });
});
