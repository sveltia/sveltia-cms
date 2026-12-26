import { describe, expect, test } from 'vitest';

import {
  getEntryFolderCollection,
  getFolderView,
  getListingDirPath,
  isFolderOption,
} from './folder-options';

/**
 * Create a nested entry collection.
 * @param {any} folders The `nested.folders` option.
 * @param {object} [nested] Other `nested` options.
 * @returns {any} Collection.
 */
const createCollection = (folders, nested = {}) => ({
  name: 'pages',
  folder: 'content/pages',
  fields: [],
  summary: '{{title}}',
  sortable_fields: ['title'],
  nested: { ...nested, folders },
});

/**
 * Create an entry.
 * @param {string} subPath Sub path.
 * @returns {any} Entry.
 */
const entry = (subPath) => ({ subPath });
/**
 * Get the collection as it applies to a folder.
 * @param {any} collection Collection.
 * @param {string} dirPath Folder path.
 * @returns {any} Collection.
 */
const getFolderCollection = (collection, dirPath) => getFolderView(collection, dirPath).collection;

describe('Test getFolderView()', () => {
  const collection = createCollection([
    { path: '/news/', summary: 'news', view_groups: [] },
    { path: 'news/2026', sortable_fields: ['date'], summary: null },
    { path: 'news/2026', view_filters: [{ field: 'title' }] },
    { path: 'news/2026', view_filters: [{ field: 'date' }] },
    { path: 'docs', table_columns: ['title'] },
  ]);

  test('returns the collection itself where nothing applies', () => {
    expect(getFolderCollection(collection, '')).toBe(collection);
    expect(getFolderCollection(collection, 'about')).toBe(collection);
    // Matching is by segment
    expect(getFolderCollection(collection, 'newsletter')).toBe(collection);
    expect(getFolderView(collection, 'newsletter').key).toBeUndefined();
  });

  test('applies the folder options to the folder and its descendants', () => {
    const news = getFolderCollection(collection, 'news');

    expect(news).not.toBe(collection);
    expect(news.summary).toBe('news');
    expect(news.view_groups).toEqual([]);
    expect(news.sortable_fields).toEqual(['title']);
    expect(getFolderCollection(collection, 'news')).toBe(news);
    expect(getFolderCollection(collection, '/news/old/')).toBe(news);
    expect(getFolderView(collection, 'news/old').key).toBe('news');
    // The collection is left as is
    expect(collection.summary).toBe('{{title}}');
  });

  test('merges option by option, the deepest folder winning', () => {
    const deep = getFolderCollection(collection, 'news/2026/01');

    expect(deep.sortable_fields).toEqual(['date']);
    expect(deep.summary).toBe('news');
    expect(deep.view_filters).toEqual([{ field: 'date' }]);
    expect(getFolderView(collection, 'news/2026').key).toBe('news/2026');
  });

  test('resolves a merged copy from the original collection', () => {
    const news = getFolderCollection(collection, 'news');

    expect(getFolderCollection(news, '')).toBe(collection);
    expect(getFolderCollection(news, 'news')).toBe(news);
    expect(getFolderCollection(news, 'news/2026').sortable_fields).toEqual(['date']);
  });

  test('lets the folder columns win over the `summary_fields` alias', () => {
    const base = { ...createCollection([{ path: 'a', table_columns: [] }]), summary_fields: ['x'] };
    const merged = getFolderCollection(base, 'a');

    expect(merged.table_columns).toEqual([]);
    expect(merged.summary_fields).toBeUndefined();
    expect(getFolderCollection(collection, 'news').summary_fields).toBeUndefined();
  });

  test('ignores malformed items', () => {
    const base = createCollection([
      null,
      'news',
      {},
      { path: 1, summary: 'x' },
      { path: '/', summary: 'x' },
      { path: 'empty' },
    ]);

    expect(getFolderCollection(base, 'news')).toBe(base);
    expect(getFolderCollection(base, 'empty')).toBe(base);
    expect(getFolderCollection(base, '')).toBe(base);
  });

  test('ignores `folders` that isn’t an array, or in a collection that isn’t nested', () => {
    const base = createCollection({ path: 'news', summary: 'x' });
    const files = { name: 'files', files: [], nested: { folders: [{ path: 'a', summary: 'x' }] } };
    const flat = /** @type {any} */ ({ name: 'flat', folder: 'content' });

    expect(getFolderCollection(base, 'news')).toBe(base);
    expect(getFolderCollection(/** @type {any} */ (files), 'a')).toBe(files);
    expect(getFolderCollection(flat, 'a')).toBe(flat);
  });

  test('tells which options come from a folder', () => {
    const news = getFolderCollection(collection, 'news');

    expect(isFolderOption(news, 'summary')).toBe(true);
    expect(isFolderOption(news, 'sortable_fields')).toBe(false);
    expect(isFolderOption(collection, 'summary')).toBe(false);
  });
});

describe('Test getListingDirPath()', () => {
  test('follows the listing in the `subfolders` mode', () => {
    const collection = createCollection([]);

    expect(getListingDirPath(collection, entry('_index'))).toBe('');
    expect(getListingDirPath(collection, entry('about'))).toBe('');
    expect(getListingDirPath(collection, entry('news/_index'))).toBe('');
    expect(getListingDirPath(collection, entry('news/foo/_index'))).toBe('news');
    expect(getListingDirPath(collection, entry('news/2026/foo/_index'))).toBe('news/2026');
  });

  test('uses the entry’s own folder without the `subfolders` mode', () => {
    const collection = createCollection([], { subfolders: false });

    expect(getListingDirPath(collection, entry('_index'))).toBe('');
    expect(getListingDirPath(collection, entry('news/foo'))).toBe('news');
    expect(getListingDirPath(collection, entry('news/index'))).toBe('news');
  });

  test('returns the collection folder for a flat collection or an entry without a path', () => {
    expect(getListingDirPath(/** @type {any} */ ({ folder: 'a' }), entry('a/b/c'))).toBe('');
    expect(getListingDirPath(createCollection([]), /** @type {any} */ ({}))).toBe('');
  });
});

describe('Test getEntryFolderCollection()', () => {
  test('applies the options of the folder listing the entry', () => {
    const collection = createCollection([{ path: 'news', summary: 'news' }]);

    expect(getEntryFolderCollection(collection, entry('news/foo/_index')).summary).toBe('news');
    expect(getEntryFolderCollection(collection, entry('news/_index'))).toBe(collection);
  });

  test('returns a collection without folder options as is', () => {
    const collection = /** @type {any} */ ({ name: 'posts', folder: 'a' });

    expect(getEntryFolderCollection(collection, entry('a'))).toBe(collection);
  });
});
