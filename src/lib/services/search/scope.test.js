import { beforeEach, describe, expect, test, vi } from 'vitest';

import { selectedCloudService } from '$lib/services/assets/external';
import { selectedAssetFolder } from '$lib/services/assets/folders';
import { getListedAssetFolders } from '$lib/services/assets/view/folder-list';
import {
  getCollection,
  getValidCollections,
  selectedCollection,
} from '$lib/services/contents/collection';
import { searchMode, searchScope } from '$lib/services/search';
import { user } from '$lib/services/user/account.svelte';

import {
  ALL_SCOPE_KEY,
  findSearchScopeOption,
  getSearchOriginScope,
  getSearchScopeOptions,
  searchScopeOptions,
  selectedSearchScopeOption,
} from './scope';

vi.mock('@sveltia/i18n', () => ({ _: vi.fn((key) => key) }));
vi.mock('$lib/services/assets/external', () => ({ selectedCloudService: { current: undefined } }));

vi.mock('$lib/services/assets/folders', () => ({
  getAssetFolderKey: vi.fn(({ collectionName, internalPath }) =>
    JSON.stringify([collectionName, internalPath]),
  ),
  selectedAssetFolder: { current: undefined },
}));

vi.mock('$lib/services/assets/view', () => ({
  getFolderLabelByCollection: vi.fn(({ collectionName }) => collectionName ?? 'all_assets'),
}));

vi.mock('$lib/services/assets/view/folder-list', () => ({ getListedAssetFolders: vi.fn() }));

vi.mock('$lib/services/contents/collection', () => ({
  getCollectionLabel: vi.fn(({ label, name }) => label || name),
  getCollection: vi.fn(),
  getValidCollections: vi.fn(),
  selectedCollection: { current: undefined },
}));

const allFolder = /** @type {any} */ ({ collectionName: undefined, internalPath: undefined });
const posts = /** @type {any} */ ({ collectionName: 'posts', internalPath: 'static/shared' });
const pages = /** @type {any} */ ({ collectionName: 'pages', internalPath: 'static/shared' });

beforeEach(() => {
  vi.mocked(getValidCollections).mockReturnValue(
    /** @type {any} */ ([{ name: 'posts', label: 'Posts' }, { name: 'pages' }]),
  );
  vi.mocked(getCollection).mockReturnValue(undefined);
  vi.mocked(getListedAssetFolders).mockReturnValue([allFolder, posts, pages]);
  searchMode.current = null;
  searchScope.current = {};
  selectedCollection.current = undefined;
  selectedAssetFolder.current = undefined;
  selectedCloudService.current = undefined;
});

describe('getSearchScopeOptions', () => {
  test('lists all contents and the visible collections', () => {
    expect(getSearchScopeOptions('contents').map(({ label }) => label)).toEqual([
      'all_contents',
      'Posts',
      'pages',
    ]);
    expect(getValidCollections).toHaveBeenCalledWith({ visible: true });
  });

  test('adds the singletons as Files', () => {
    vi.mocked(getCollection).mockReturnValue(
      /** @type {any} */ ({ _fileMap: { about: { name: 'about' } } }),
    );

    expect(getSearchScopeOptions('contents').at(-1)).toEqual({
      key: '_singletons',
      label: 'files',
      scope: { collectionName: '_singletons' },
    });
  });

  test('leaves the singletons out when the user can see none of them', () => {
    vi.mocked(getCollection).mockReturnValue(
      /** @type {any} */ ({ _fileMap: { site: { name: 'site', admin: true } } }),
    );
    user.account = /** @type {any} */ ({ role: 'editor' });
    expect(getSearchScopeOptions('contents').map(({ key }) => key)).not.toContain('_singletons');

    user.account = /** @type {any} */ ({ role: 'admin' });
    expect(getSearchScopeOptions('contents').map(({ key }) => key)).toContain('_singletons');
    user.account = undefined;
  });

  test('lists the asset folders, starting with all assets', () => {
    expect(getSearchScopeOptions('assets').map(({ label, scope }) => [label, scope])).toEqual([
      ['all_assets', {}],
      ['posts', { folderPath: 'static/shared', folder: posts }],
      ['pages', { folderPath: 'static/shared', folder: pages }],
    ]);
  });
});

describe('findSearchScopeOption', () => {
  /**
   * Find the option standing for the given scope.
   * @param {'contents' | 'assets'} mode Search mode.
   * @param {any} scope Scope.
   * @returns {any} Option.
   */
  const find = (mode, scope) => findSearchScopeOption(getSearchScopeOptions(mode), scope);

  test('tells apart folders sharing a path, and takes the first one without the folder', () => {
    expect(find('assets', { folderPath: 'static/shared', folder: pages })?.label).toBe('pages');
    expect(find('assets', { folderPath: 'static/shared' })?.label).toBe('posts');
  });

  test('searches everything for an unknown collection or folder', () => {
    expect(find('contents', { collectionName: 'hidden' })?.key).toBe(ALL_SCOPE_KEY);
    expect(find('assets', { folderPath: 'unknown' })?.key).toBe(ALL_SCOPE_KEY);
  });

  test('gives nothing without any options', () => {
    expect(findSearchScopeOption([], {})).toBeUndefined();
  });
});

describe('selectedSearchScopeOption', () => {
  test('follows the search mode and scope', () => {
    searchMode.current = 'contents';
    searchScope.current = { collectionName: 'pages' };
    expect(searchScopeOptions.current).toHaveLength(3);
    expect(selectedSearchScopeOption.current?.label).toBe('pages');

    searchMode.current = 'assets';
    searchScope.current = { folderPath: 'static/shared', folder: pages };
    expect(selectedSearchScopeOption.current?.scope.folder).toBe(pages);
  });
});

describe('getSearchOriginScope', () => {
  test('takes the selected collection', () => {
    selectedCollection.current = /** @type {any} */ ({ name: 'pages' });
    expect(getSearchOriginScope('contents')).toEqual({ collectionName: 'pages' });
  });

  test('takes all contents without a selected collection', () => {
    expect(getSearchOriginScope('contents')).toEqual({});
  });

  test('takes the selected asset folder', () => {
    selectedAssetFolder.current = pages;
    expect(getSearchOriginScope('assets')).toEqual({ folderPath: 'static/shared', folder: pages });
  });

  test('takes all assets for All Assets or an external location', () => {
    expect(getSearchOriginScope('assets')).toEqual({});

    selectedAssetFolder.current = allFolder;
    expect(getSearchOriginScope('assets')).toEqual({});

    selectedAssetFolder.current = pages;
    selectedCloudService.current = /** @type {any} */ ({});
    expect(getSearchOriginScope('assets')).toEqual({});
  });

  test('takes all assets if there is no folder at all', () => {
    vi.mocked(getListedAssetFolders).mockReturnValue([]);
    expect(getSearchOriginScope('assets')).toEqual({});
  });
});
