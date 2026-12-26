import { beforeEach, describe, expect, test, vi } from 'vitest';

import { searchOrigin } from '$lib/services/search';
import { assetSearchResults } from '$lib/services/search/assets';
import { entrySearchResults } from '$lib/services/search/entries';
import { searchScopeOptions, selectedSearchScopeOption } from '$lib/services/search/scope';

import {
  assetSearchResultGroups,
  entrySearchResultGroups,
  groupAssetSearchResults,
  groupEntrySearchResults,
} from './groups';

vi.mock('@sveltia/i18n', () => ({
  _: vi.fn((key, options) => (options ? `${key}:${options.values.collection}` : key)),
}));

vi.mock('$lib/services/assets', () => ({
  isAssetInFolder: vi.fn(({ folder }, target) => folder === target),
}));

vi.mock('$lib/services/search/assets', async () => {
  const { createRawState } = await import('$lib/services/utils/state.svelte');

  return { assetSearchResults: createRawState([]) };
});

vi.mock('$lib/services/search/entries', async () => {
  const { createRawState } = await import('$lib/services/utils/state.svelte');

  return { entrySearchResults: createRawState([]) };
});

vi.mock('$lib/services/search/scope', async () => {
  const { createRawState } = await import('$lib/services/utils/state.svelte');

  return {
    ALL_SCOPE_KEY: '*',
    searchScopeOptions: createRawState([]),
    selectedSearchScopeOption: createRawState(undefined),
    findSearchScopeOption: vi.fn(
      (/** @type {any[]} */ options, /** @type {any} */ { collectionName, folder }) =>
        options.find((/** @type {any} */ { key }) => key === (folder?.name ?? collectionName)) ??
        options[0],
    ),
  };
});

const posts = /** @type {any} */ ({ name: 'posts' });
const pages = /** @type {any} */ ({ name: 'pages' });

/**
 * Create an entry search result matching in the given collections.
 * @param {string} id Entry ID.
 * @param {any[]} collections Collections.
 * @returns {any} Result.
 */
const createResult = (id, collections) => ({
  id,
  matches: collections.map((collection) => ({ collection })),
});

/**
 * Summarize groups for comparison.
 * @param {any[]} groups Groups.
 * @returns {any[]} Summary.
 */
const summarize = (groups) =>
  groups.map(({ key, label, items }) => [
    key,
    label,
    items.map((/** @type {any} */ item) =>
      item.matches
        ? `${item.id} ${item.matches.map((/** @type {any} */ m) => m.collection.name).join()}`
        : item.path,
    ),
  ]);

const results = [
  createResult('a', [pages]),
  createResult('b', [pages, posts]),
  createResult('c', [posts]),
];

const images = /** @type {any} */ ({ name: 'images' });

const assets = /** @type {any[]} */ ([
  { path: 'x.png', folder: {} },
  { path: 'y.png', folder: images },
  { path: 'z.png', folder: {} },
]);

describe('groupEntrySearchResults', () => {
  test('lists everything in one group without a collection', () => {
    expect(groupEntrySearchResults({ results })).toEqual([{ key: 'all', items: results }]);
    expect(groupEntrySearchResults({ results: [] })).toEqual([]);
  });

  test('splits the matches of an entry shared by collections, keeping the order', () => {
    expect(
      summarize(groupEntrySearchResults({ results, collectionName: 'posts', label: 'Posts' })),
    ).toEqual([
      ['origin', 'Posts', ['b posts', 'c posts']],
      ['others', 'other_collections', ['a pages', 'b pages']],
    ]);
  });

  test('leaves out an empty group', () => {
    const args = { results: [results[0]], label: 'Label' };

    expect(summarize(groupEntrySearchResults({ ...args, collectionName: 'pages' }))).toEqual([
      ['origin', 'Label', ['a pages']],
    ]);
    expect(summarize(groupEntrySearchResults({ ...args, collectionName: 'posts' }))).toEqual([
      ['others', 'other_collections', ['a pages']],
    ]);
  });
});

describe('groupAssetSearchResults', () => {
  test('lists everything in one group without a folder', () => {
    expect(groupAssetSearchResults({ results: assets })).toEqual([{ key: 'all', items: assets }]);
    expect(groupAssetSearchResults({ results: [] })).toEqual([]);
  });

  test('lists the folder’s assets first', () => {
    expect(
      summarize(groupAssetSearchResults({ results: assets, folder: images, label: 'Images' })),
    ).toEqual([
      ['origin', 'Images', ['y.png']],
      ['others', 'other_folders', ['x.png', 'z.png']],
    ]);
    expect(
      summarize(groupAssetSearchResults({ results: [assets[1]], folder: images })),
    ).toHaveLength(1);
  });
});

describe('search result groups', () => {
  const all = { key: '*', label: 'All', scope: {} };

  beforeEach(() => {
    const options = [
      all,
      { key: 'posts', label: 'Posts', scope: { collectionName: 'posts' } },
      { key: '_singletons', label: 'files', scope: { collectionName: '_singletons' } },
      { key: 'images', label: 'Images', scope: { folder: images } },
    ];

    Object.assign(searchScopeOptions, { current: options });
    Object.assign(selectedSearchScopeOption, { current: all });
    Object.assign(entrySearchResults, { current: results });
    Object.assign(assetSearchResults, { current: assets });
    searchOrigin.current = { scope: {} };
  });

  test('aren’t grouped without an origin', () => {
    expect(entrySearchResultGroups.current.map(({ key }) => key)).toEqual(['all']);
    expect(assetSearchResultGroups.current.map(({ key }) => key)).toEqual(['all']);
  });

  test('name the origin collection', () => {
    searchOrigin.current = { scope: { collectionName: 'posts' } };
    expect(entrySearchResultGroups.current[0].label).toBe('x_collection:Posts');
  });

  test('call the singletons just Files', () => {
    Object.assign(entrySearchResults, {
      current: [createResult('s', [{ name: '_singletons' }])],
    });
    searchOrigin.current = { scope: { collectionName: '_singletons' } };
    expect(entrySearchResultGroups.current[0].label).toBe('files');
  });

  test('name the origin folder', () => {
    searchOrigin.current = { scope: { folder: images } };
    expect(assetSearchResultGroups.current[0].label).toBe('Images');
  });

  test('aren’t grouped once a scope is picked, or without any options', () => {
    searchOrigin.current = { scope: { collectionName: 'posts' } };
    Object.assign(selectedSearchScopeOption, { current: searchScopeOptions.current[1] });
    expect(entrySearchResultGroups.current.map(({ key }) => key)).toEqual(['all']);

    Object.assign(searchScopeOptions, { current: [] });
    Object.assign(selectedSearchScopeOption, { current: undefined });
    expect(entrySearchResultGroups.current.map(({ key }) => key)).toEqual(['all']);
  });
});
