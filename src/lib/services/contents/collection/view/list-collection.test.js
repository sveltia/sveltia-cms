import { flushSync } from 'svelte';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { selectedCollection } from '$lib/services/contents/collection';
import { nestedFilterPath } from '$lib/services/contents/collection/nested';

import { listCollection, listViewKey } from './list-collection';

vi.mock('$lib/services/contents/collection', async () => {
  const { createRawState } = await import('$lib/services/utils/state.svelte');

  return { selectedCollection: createRawState(undefined) };
});

const collection = /** @type {any} */ ({
  name: 'pages',
  folder: 'content/pages',
  fields: [],
  nested: { folders: [{ path: 'news', summary: 'news' }] },
});

describe('collection/view/list-collection', () => {
  beforeEach(() => {
    selectedCollection.current = undefined;
    nestedFilterPath.current = '';
    flushSync();
  });

  test('is undefined without a collection', () => {
    expect(listCollection.current).toBeUndefined();
    expect(listViewKey.current).toBeUndefined();
  });

  test('follows the folder being browsed', () => {
    selectedCollection.current = collection;

    expect(listCollection.current).toBe(collection);
    expect(listViewKey.current).toBe('pages');

    nestedFilterPath.current = 'news';

    const news = listCollection.current;

    expect(news?._type).toBeUndefined();
    expect(/** @type {any} */ (news).summary).toBe('news');
    expect(listViewKey.current).toBe('pages\u0000news');

    nestedFilterPath.current = 'news/old';

    expect(listCollection.current).toBe(news);
    expect(listViewKey.current).toBe('pages\u0000news');

    nestedFilterPath.current = 'about';

    expect(listCollection.current).toBe(collection);
    expect(listViewKey.current).toBe('pages');
  });
});
