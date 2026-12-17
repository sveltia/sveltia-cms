import { describe, expect, test, vi } from 'vitest';

import { forEachFieldHolder } from './field-holders';

describe('forEachFieldHolder()', () => {
  test('goes through everything that holds fields, with its context', () => {
    const indexFile = { fields: [] };
    const posts = { name: 'posts', fields: [], index_file: indexFile };
    const about = { name: 'about', fields: [] };
    const pages = { name: 'pages', files: [about, null], index_file: true };
    const divider = { divider: true };
    const home = { name: 'home', fields: [] };
    const callback = vi.fn();

    forEachFieldHolder(
      { collections: [posts, pages, divider, null, 'news'], singletons: [home, null] },
      callback,
    );
    expect(callback.mock.calls).toEqual([
      [posts, { collection: posts }],
      [indexFile, { collection: posts, isIndexFile: true }],
      [pages, { collection: pages }],
      [about, { collection: pages, collectionFile: about }],
      [divider, { collection: divider }],
      [home, { collectionFile: home }],
    ]);
  });

  test('skips the lists that aren’t lists', () => {
    const callback = vi.fn();

    forEachFieldHolder({}, callback);
    forEachFieldHolder({ collections: {}, singletons: 'home' }, callback);
    expect(callback).not.toHaveBeenCalled();
  });
});
