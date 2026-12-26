import { beforeAll, beforeEach, describe, expect, onTestFinished, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { announcedPageStatus } from '$lib/services/app/navigation';
import { searchMode, searchOrigin, searchScope, searchTerms } from '$lib/services/search';
import { env } from '$lib/services/user/env.svelte';
import {
  createMockAsset,
  createMockEntry,
  initTestConfig,
  setAssets,
  setEntries,
} from '$lib/test/config';

import SearchResults from './search-results.svelte';

describe('SearchResults', () => {
  beforeAll(async () => {
    await initTestConfig();
  });

  beforeEach(() => {
    env.isSmallScreen = false;
    searchScope.current = {};
    searchOrigin.current = { scope: {} };
    window.location.hash = '#/search/hello';
    setEntries([
      createMockEntry({ slug: 'hello-world', content: { _default: { title: 'Hello, world!' } } }),
      createMockEntry({ slug: 'goodbye', content: { _default: { title: 'Goodbye' } } }),
    ]);
  });

  test('lists the entries matching the terms, and announces the count', async () => {
    searchMode.current = 'contents';
    searchTerms.current = 'hello';

    await render(SearchResults, {});

    await expect.element(page.getByRole('toolbar')).toMatchTextContent('Search Results');
    await expect.element(page.getByRole('group', { name: 'Entries' })).toBeInTheDocument();

    const grid = page.getByRole('grid', { name: 'Entries' });

    await expect.element(grid).toHaveAttribute('aria-rowcount', '1');
    await expect.element(grid.getByRole('row')).toHaveTextContent('Posts Hello, world!');
    expect(announcedPageStatus.current).toBe(
      'You’re now viewing search results for “\u2068hello\u2069”. We’ve found one entry.',
    );

    await grid.getByRole('row').click();
    await expect.poll(() => window.location.hash).toBe('#/collections/posts/entries/hello-world');
  });

  test('reports when nothing matches', async () => {
    searchMode.current = 'contents';
    searchTerms.current = 'nothing';

    await render(SearchResults, {});
    await expect.element(page.getByText('No entries found.')).toBeVisible();
  });

  test('lists the assets matching the terms', async () => {
    searchMode.current = 'assets';
    searchTerms.current = 'photo';
    setAssets([createMockAsset({ name: 'photo.png' }), createMockAsset({ name: 'report.pdf' })]);

    await render(SearchResults, {});
    await expect.element(page.getByRole('group', { name: 'Assets' })).toBeInTheDocument();

    const grid = page.getByRole('grid', { name: 'Assets' });

    await expect.element(grid).toHaveAttribute('aria-rowcount', '1');
    await expect.element(grid.getByRole('row')).toHaveTextContent('draft Global Assets photo.png');
    expect(announcedPageStatus.current).toBe(
      'You’re now viewing search results for “\u2068photo\u2069”. We’ve found one asset.',
    );
  });

  test('reports when no asset matches', async () => {
    searchMode.current = 'assets';
    searchTerms.current = 'photo';
    setAssets([]);

    await render(SearchResults, {});
    await expect.element(page.getByText('No files found.')).toBeVisible();
    expect(announcedPageStatus.current).toBe(
      'You’re now viewing search results for “\u2068photo\u2069”. We couldn’t find any assets.',
    );
  });

  test('limits the search with the dropdown, and offers to search everything', async () => {
    searchMode.current = 'contents';
    searchTerms.current = 'nothing';

    await render(SearchResults, {});

    const select = page.getByRole('combobox', { name: 'Search In' });

    await expect.element(select).toMatchTextContent('All Contents');
    expect(page.getByRole('button', { name: 'Search All Contents' }).elements()).toHaveLength(0);

    await select.click();
    await page.getByRole('option', { name: 'Posts' }).click();
    await expect.poll(() => searchScope.current).toEqual({ collectionName: 'posts' });
    expect(window.location.hash).toBe('#/search/nothing?collection=posts');
    await expect
      .poll(() => announcedPageStatus.current)
      .toMatch(/ Searching in \u2068Posts\u2069\.$/);

    await page.getByRole('button', { name: 'Search All Contents' }).click();
    await expect.poll(() => searchScope.current).toEqual({});
    expect(window.location.hash).toBe('#/search/nothing');
    await expect.element(select).toMatchTextContent('All Contents');
  });

  test('lists the results of the collection the search started from first', async () => {
    searchMode.current = 'contents';
    searchTerms.current = 'hello';
    searchOrigin.current = { scope: { collectionName: 'posts' } };

    await render(SearchResults, {});

    const grid = page.getByRole('grid', { name: 'Entries' });
    const group = grid.getByRole('rowgroup', { name: '\u2068Posts\u2069 Collection' });

    await expect.element(group).toMatchTextContent('Hello, world!');
    // There is no other result, so no other group
    expect(grid.getByRole('rowgroup').elements()).toHaveLength(1);
    await expect.element(grid).toHaveAttribute('aria-rowcount', '1');
  });

  test('ignores an origin left by a search of the other type', async () => {
    searchMode.current = 'assets';
    searchTerms.current = 'photo';
    setAssets([createMockAsset({ name: 'photo.png' })]);
    searchOrigin.current = { scope: { collectionName: 'posts' } };

    await render(SearchResults, {});

    const grid = page.getByRole('grid', { name: 'Assets' });

    await expect.element(grid).toHaveAttribute('aria-rowcount', '1');
    expect(grid.getByRole('columnheader').elements()).toHaveLength(0);
  });

  test('lists the assets outside the folder the search started from separately', async () => {
    searchMode.current = 'assets';
    searchTerms.current = 'photo';
    setAssets([createMockAsset({ name: 'photo.png' })]);
    searchOrigin.current = { scope: { folderPath: 'static/uploads' } };

    await render(SearchResults, {});

    const grid = page.getByRole('grid', { name: 'Assets' });

    await expect
      .element(grid.getByRole('rowgroup', { name: 'Global Assets' }))
      .toMatchTextContent('photo.png');
  });

  test('offers to search all assets when a folder has no match', async () => {
    searchMode.current = 'assets';
    searchTerms.current = 'nothing';
    searchScope.current = { folderPath: 'static/uploads' };
    setAssets([]);

    await render(SearchResults, {});

    await page.getByRole('button', { name: 'Search All Assets' }).click();
    await expect.poll(() => searchScope.current).toEqual({});
  });

  test('hides the heading on a small screen', async () => {
    env.isSmallScreen = true;
    searchMode.current = 'contents';
    searchTerms.current = '';

    await render(SearchResults, {});
    expect(page.getByRole('toolbar').elements()).toHaveLength(0);
  });

  test('shows the dropdown on a small screen once there are terms', async () => {
    env.isSmallScreen = true;
    searchMode.current = 'contents';
    searchTerms.current = 'hello';

    await render(SearchResults, {});
    await expect.element(page.getByRole('combobox', { name: 'Search In' })).toBeVisible();
  });

  test('hides the dropdown when there’s nothing to choose from', async () => {
    await initTestConfig({ collections: undefined });
    onTestFinished(async () => {
      await initTestConfig();
    });
    searchMode.current = 'contents';
    searchTerms.current = 'hello';

    await render(SearchResults, {});
    await expect.element(page.getByRole('toolbar')).toMatchTextContent('Search Results');
    expect(page.getByRole('combobox', { name: 'Search In' }).elements()).toHaveLength(0);
  });
});
