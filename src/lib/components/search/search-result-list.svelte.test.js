import { createRawSnippet } from 'svelte';
import { beforeAll, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { announcedPageStatus } from '$lib/services/app/navigation';
import { searchTerms } from '$lib/services/search';
import { initTestConfig } from '$lib/test/config';

import SearchResultList from './search-result-list.svelte';

/**
 * @import { SearchResultGroup } from '$lib/services/search/groups';
 */

/**
 * Render the list with the given groups of items.
 * @param {SearchResultGroup<{ id: string, name: string }>[]} groups Matching items.
 * @returns {Promise<any>} Render result.
 */
const renderList = (groups) =>
  render(SearchResultList, {
    groups,
    count: new Set(groups.flatMap(({ items }) => items.map(({ id }) => id))).size,
    itemKey: 'id',
    label: 'Entries',
    emptyMessage: 'No entries found.',
    statusMessageKey: 'viewing_entry_search_results',
    searchAllLabel: 'Search All Contents',
    renderItem: createRawSnippet((/** @type {() => { name: string }} */ item) => ({
      /**
       * Render the item.
       * @returns {string} HTML.
       */
      render: () => `<div role="row">${item().name}</div>`,
    })),
  });

describe('SearchResultList', () => {
  beforeAll(async () => {
    await initTestConfig();
  });

  test('lists the items in a group named after the result type, and announces the count', async () => {
    searchTerms.current = 'hello';

    await renderList([{ key: 'all', items: [{ id: 'a', name: 'Hello, world!' }] }]);

    await expect.element(page.getByRole('group', { name: 'Entries' })).toBeInTheDocument();

    const grid = page.getByRole('grid', { name: 'Entries' });

    await expect.element(grid).toHaveAttribute('aria-rowcount', '1');
    await expect.element(grid.getByRole('row')).toHaveTextContent('Hello, world!');
    // A list that isn’t grouped has no heading or expander
    expect(grid.getByRole('columnheader').elements()).toHaveLength(0);
    expect(grid.getByRole('button').elements()).toHaveLength(0);
    expect(announcedPageStatus.current).toBe(
      'You’re now viewing search results for “\u2068hello\u2069”. We’ve found one entry.',
    );
  });

  test('shows labelled groups under headings, which can be collapsed', async () => {
    searchTerms.current = 'hello';

    await renderList([
      { key: 'origin', label: 'Posts Collection', items: [{ id: 'a', name: 'Hello, world!' }] },
      {
        key: 'others',
        label: 'Other Collections',
        items: [
          { id: 'a', name: 'Hello again' },
          { id: 'b', name: 'Hello there' },
        ],
      },
    ]);

    const grid = page.getByRole('grid', { name: 'Entries' });
    const first = grid.getByRole('rowgroup', { name: 'Posts Collection' });
    const second = grid.getByRole('rowgroup', { name: 'Other Collections' });
    const expander = second.getByRole('button', { name: 'Other Collections' });

    await expect.element(grid).toHaveAttribute('aria-rowcount', '2');
    await expect.element(first).toMatchTextContent('Hello, world!');
    await expect.element(expander).toHaveAttribute('aria-expanded', 'true');
    await expect.element(second.getByText('Hello there')).toBeVisible();

    await expander.click();
    await expect.element(expander).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(() => page.getByText('Hello there').elements()).toHaveLength(0);
    await expect.element(first.getByText('Hello, world!')).toBeVisible();

    // A new search starts expanded
    searchTerms.current = 'hell';
    await expect.element(page.getByText('Hello there')).toBeVisible();
  });

  test('reports when nothing matches', async () => {
    searchTerms.current = 'nothing';

    await renderList([]);
    await expect.element(page.getByText('No entries found.')).toBeVisible();
    expect(page.getByRole('grid').elements()).toHaveLength(0);

    // Nothing is reported without search terms
    searchTerms.current = '';
    await expect.poll(() => page.getByText('No entries found.').elements().length).toBe(0);
  });
});
