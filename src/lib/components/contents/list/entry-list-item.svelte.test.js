import { beforeAll, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { getCollection, selectedCollection } from '$lib/services/contents/collection';
import { selectedEntries } from '$lib/services/contents/collection/entries';
import { env } from '$lib/services/user/env.svelte';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { createMockEntry, initTestConfig, setEntries } from '$lib/test/config';

import EntryListItem from './entry-list-item.svelte';

describe('EntryListItem', () => {
  beforeAll(async () => {
    await initTestConfig();
  });

  test('opens the entry, and toggles its selection', async () => {
    env.isSmallScreen = false;
    env.isMediumScreen = false;
    forkedRepository.current = undefined;
    selectedEntries.current = [];
    window.location.hash = '#/collections/posts';

    const entry = createMockEntry({ slug: 'hello', content: { _default: { title: 'Hello' } } });

    setEntries([entry]);
    selectedCollection.current = /** @type {any} */ (getCollection('posts'));

    await render(EntryListItem, {
      collection: /** @type {any} */ (getCollection('posts')),
      entry,
      viewType: 'list',
    });

    const row = page.getByRole('row');

    await expect.element(row).toHaveAttribute('aria-rowindex', '1');
    await expect.element(row).toHaveAttribute('aria-selected', 'false');
    await page.getByRole('checkbox').click();
    await expect.poll(() => selectedEntries.current).toEqual([entry]);
    await expect.element(row).toHaveAttribute('aria-selected', 'true');

    // The grid reports a selection change made with the keyboard on the row itself
    row.element().dispatchEvent(new CustomEvent('Change', { detail: { selected: false } }));
    await expect.poll(() => selectedEntries.current).toEqual([]);

    await row.click();
    await expect.poll(() => window.location.hash).toBe('#/collections/posts/entries/hello');
  });

  test('hides the checkbox from an Open Authoring contributor', async () => {
    forkedRepository.current = /** @type {any} */ ({ owner: 'me', repo: 'site' });

    try {
      const { container } = await render(EntryListItem, {
        collection: /** @type {any} */ (getCollection('posts')),
        entry: createMockEntry({ slug: 'a', content: { _default: { title: 'A' } } }),
        viewType: 'list',
      });

      expect(container.querySelector('.checkbox')).toBeNull();
    } finally {
      forkedRepository.current = undefined;
    }
  });

  test('passes the columns to the cells, and counts the header row in the table view', async () => {
    env.isSmallScreen = false;
    env.isMediumScreen = false;
    forkedRepository.current = undefined;

    const entry = createMockEntry({ slug: 'hello', content: { _default: { title: 'Hello' } } });

    setEntries([entry]);
    selectedCollection.current = /** @type {any} */ (getCollection('posts'));

    const { container } = await render(EntryListItem, {
      collection: /** @type {any} */ (getCollection('posts')),
      entry,
      viewType: 'table',
      columns: [
        { key: '_summary', label: 'Title' },
        { key: 'slug', label: 'Slug' },
      ],
      rowOffset: 1,
    });

    // The header row comes first
    await expect.element(page.getByRole('row')).toHaveAttribute('aria-rowindex', '2');
    expect(container.querySelector('.title')).toHaveTextContent('Hello');
    expect(container.querySelector('[data-key="slug"]')).toHaveTextContent('hello');
  });

  test('has no row index for an entry that isn’t listed', async () => {
    setEntries([]);

    await render(EntryListItem, {
      collection: /** @type {any} */ (getCollection('posts')),
      entry: createMockEntry({ slug: 'a', content: { _default: { title: 'A' } } }),
      viewType: 'table',
    });

    await expect.element(page.getByRole('row')).not.toHaveAttribute('aria-rowindex');
  });
});
