import { expect, test, vi } from 'vitest';

import { getEntriesByCollection } from '$lib/services/contents/collection/entries';
import { getCurrentEntries } from '$lib/services/contents/collection/entries/current';

vi.mock('$lib/services/contents/collection/entries', () => ({ getEntriesByCollection: vi.fn() }));

test('getCurrentEntries() looks up the entries in the store, in the given order', () => {
  const entries = /** @type {any[]} */ ([{ id: 'c' }, { id: 'b' }, { id: 'a' }]);
  const a = /** @type {any} */ ({ id: 'a', slug: 'new' });
  const c = /** @type {any} */ ({ id: 'c', slug: 'new' });

  vi.mocked(getEntriesByCollection).mockReturnValue([a, c, /** @type {any} */ ({ id: 'd' })]);

  expect(getCurrentEntries(/** @type {any} */ ({ name: 'posts' }), entries)).toEqual([c, a]);
  expect(getEntriesByCollection).toHaveBeenCalledWith('posts');
});
