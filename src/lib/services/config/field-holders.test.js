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

  test('goes through the field groups of a holder right after it', () => {
    const content = { name: 'content', fields: [] };
    const meta = { name: 'meta', fields: [] };
    const posts = { name: 'posts', field_groups: [content, null, meta] };
    const home = { name: 'home', field_groups: 'meta' };
    const callback = vi.fn();

    forEachFieldHolder({ collections: [posts], singletons: [home] }, callback);
    expect(callback.mock.calls).toEqual([
      [posts, { collection: posts }],
      [content, { collection: posts, isFieldGroup: true }],
      [meta, { collection: posts, isFieldGroup: true }],
      [home, { collectionFile: home }],
    ]);
  });

  test('goes through the collections and singletons of collection groups', () => {
    const posts = { name: 'posts', fields: [] };
    const team = { name: 'team', fields: [] };
    const intro = { name: 'intro', fields: [] };
    const callback = vi.fn();

    forEachFieldHolder(
      {
        collections: [posts],
        collection_groups: [null, { collections: [team], singletons: [intro] }],
      },
      callback,
    );
    expect(callback.mock.calls).toEqual([
      [posts, { collection: posts }],
      [team, { collection: team }],
      [intro, { collectionFile: intro }],
    ]);
  });

  test('skips the lists that aren’t lists', () => {
    const callback = vi.fn();

    forEachFieldHolder({}, callback);
    forEachFieldHolder({ collections: {}, singletons: 'home', collection_groups: {} }, callback);
    expect(callback).not.toHaveBeenCalled();
  });
});
