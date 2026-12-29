import { describe, expect, test, vi } from 'vitest';

import {
  addCollectionFile,
  addCollectionItem,
  checkNewCollectionFileName,
  checkNewCollectionName,
  createCollectionFile,
  createCollectionItem,
  createDivider,
  getCollectionItemDefinition,
  getCollectionItemKind,
  getItemDisplayName,
  getItemLabel,
  getTakenCollectionNames,
  moveCollectionItem,
  removeCollectionFile,
  removeCollectionItem,
} from './collections';

vi.mock('@sveltia/i18n', () => ({ _: vi.fn((key) => key) }));

describe('getItemDisplayName()', () => {
  test('returns the label or name, skipping values that aren’t non-empty strings', () => {
    expect(getItemDisplayName({ name: 'posts', label: 'Posts' })).toBe('Posts');
    expect(getItemDisplayName({ name: 'posts', label: '' })).toBe('posts');
    expect(getItemDisplayName({ name: 'posts', label: { en: 'Posts' } })).toBe('posts');
    expect(getItemDisplayName({ name: 1 })).toBeUndefined();
    expect(getItemDisplayName(undefined)).toBeUndefined();
  });
});

describe('getItemLabel()', () => {
  test('returns the label or name, or a placeholder', () => {
    expect(getItemLabel({ name: 'posts', label: 'Posts' })).toBe('Posts');
    expect(getItemLabel({ name: 'posts' })).toBe('posts');
    expect(getItemLabel({ name: '' })).toBe('config_editor.unnamed');
    expect(getItemLabel(undefined)).toBe('config_editor.unnamed');
  });

  test('returns the name of the fieldset for an include', () => {
    expect(getItemLabel({ include: 'seo' })).toBe('seo');
    expect(getItemLabel({ include: '' })).toBe('config_editor.unnamed');
  });
});

describe('getCollectionItemKind()', () => {
  test('tells the kind of each item', () => {
    expect(getCollectionItemKind({ name: 'posts', folder: 'a' }, 'collections')).toBe('entry');
    expect(getCollectionItemKind({ name: 'pages', files: [] }, 'collections')).toBe('file');
    expect(getCollectionItemKind({ divider: true }, 'collections')).toBe('divider');
    expect(getCollectionItemKind({ name: 'home', file: 'a' }, 'singletons')).toBe('singleton');
    expect(getCollectionItemKind({ divider: true }, 'singletons')).toBe('divider');
  });
});

describe('getCollectionItemDefinition()', () => {
  test('returns the schema definition of each kind', () => {
    expect(getCollectionItemDefinition('entry')).toBe('EntryCollection');
    expect(getCollectionItemDefinition('file')).toBe('FileCollection');
    expect(getCollectionItemDefinition('singleton')).toBe('CollectionFile');
    expect(getCollectionItemDefinition('divider')).toBeUndefined();
  });
});

describe('getTakenCollectionNames()', () => {
  test('collects the names of the collections and singletons', () => {
    const config = {
      collections: [{ name: 'posts' }, { divider: true }],
      singletons: [{ name: 'home' }],
    };

    expect(getTakenCollectionNames(config)).toEqual(new Set(['posts', 'home']));
    expect(getTakenCollectionNames({})).toEqual(new Set());
  });
});

describe('getTakenCollectionNames() with collection groups', () => {
  test('collects the names in the groups too', () => {
    expect(
      getTakenCollectionNames({
        collection_groups: [{ collections: [{ name: 'a' }], singletons: [{ name: 'b' }] }],
      }),
    ).toEqual(new Set(['a', 'b']));
  });
});

describe('checkNewCollectionName()', () => {
  const config = { collections: [{ name: 'posts' }] };

  test('reports a problem', () => {
    expect(checkNewCollectionName('', config)).toBe('empty');
    expect(checkNewCollectionName('my posts', config)).toBe('invalid');
    expect(checkNewCollectionName('posts', config)).toBe('taken');
  });

  test('accepts a new name', () => {
    expect(checkNewCollectionName('news_2-a', config)).toBeUndefined();
  });
});

describe('createCollectionItem()', () => {
  const fields = [{ name: 'title', label: 'Title', widget: 'string' }];

  test('creates an entry collection', () => {
    expect(
      createCollectionItem({ kind: 'entry', name: 'news', label: 'News', path: 'content/news' }),
    ).toEqual({ name: 'news', label: 'News', folder: 'content/news', create: true, fields });
  });

  test('creates a file collection with one file', () => {
    expect(createCollectionItem({ kind: 'file', name: 'pages', path: 'data/pages.yml' })).toEqual({
      name: 'pages',
      files: [{ name: 'pages', file: 'data/pages.yml', fields }],
    });
  });

  test('creates a singleton', () => {
    expect(
      createCollectionItem({ kind: 'singleton', name: 'home', label: 'Home', path: 'home.md' }),
    ).toEqual({ name: 'home', label: 'Home', file: 'home.md', fields });
  });

  test('creates a divider', () => {
    expect(createDivider()).toEqual({ divider: true });
  });
});

describe('list operations', () => {
  test('addCollectionItem() appends an item, creating the list', () => {
    /** @type {Record<string, any>} */
    const config = {};

    expect(addCollectionItem(config, 'singletons', { name: 'a' })).toBe(0);
    expect(addCollectionItem(config, 'singletons', { name: 'b' })).toBe(1);
    expect(config.singletons).toEqual([{ name: 'a' }, { name: 'b' }]);
  });

  test('moveCollectionItem() moves an item within the list', () => {
    const config = { collections: [{ name: 'a' }, { name: 'b' }, { name: 'c' }] };

    expect(moveCollectionItem(config, 'collections', 0, 1)).toBe(1);
    expect(config.collections.map(({ name }) => name)).toEqual(['b', 'a', 'c']);
    expect(moveCollectionItem(config, 'collections', 1, -1)).toBe(0);
    expect(config.collections.map(({ name }) => name)).toEqual(['a', 'b', 'c']);
    expect(moveCollectionItem(config, 'collections', 0, -1)).toBe(0);
    expect(moveCollectionItem(config, 'collections', 2, 1)).toBe(2);
    expect(moveCollectionItem(config, 'singletons', 0, 1)).toBe(0);
  });

  test('removeCollectionItem() removes an item and an empty singleton list', () => {
    /** @type {Record<string, any>} */
    const config = { collections: [{ name: 'a' }], singletons: [{ name: 'b' }] };

    removeCollectionItem(config, 'collections', 0, config);
    removeCollectionItem(config, 'singletons', 0, config);

    expect(config).toEqual({ collections: [] });

    removeCollectionItem(config, 'singletons', 0, config);

    expect(config).toEqual({ collections: [] });
  });
});

describe('checkNewCollectionFileName() and createCollectionFile()', () => {
  test('checks the name against the files of the collection', () => {
    const collection = { name: 'pages', files: [{ name: 'home' }, { label: 'No name' }] };

    expect(checkNewCollectionFileName('', collection)).toBe('empty');
    expect(checkNewCollectionFileName('a b', collection)).toBe('invalid');
    expect(checkNewCollectionFileName('home', collection)).toBe('taken');
    expect(checkNewCollectionFileName('about', collection)).toBeUndefined();
    expect(checkNewCollectionFileName('about', { name: 'pages' })).toBeUndefined();
  });

  test('creates a file with a Title field', () => {
    expect(createCollectionFile({ name: 'about', path: 'content/about.md' })).toEqual({
      name: 'about',
      file: 'content/about.md',
      fields: [{ name: 'title', label: 'Title', widget: 'string' }],
    });
  });
});

describe('addCollectionFile()', () => {
  test('adds a file to a file collection, creating the list if needed', () => {
    const collection = { name: 'pages', files: [{ name: 'home' }] };
    const file = { name: 'about' };

    expect(addCollectionFile(collection, file)).toBe(file);
    expect(collection.files).toEqual([{ name: 'home' }, { name: 'about' }]);

    /** @type {Record<string, any>} */
    const empty = { name: 'pages', files: 'x' };

    addCollectionFile(empty, { name: 'home' });
    expect(empty.files).toEqual([{ name: 'home' }]);
  });
});

describe('removeCollectionFile()', () => {
  test('removes a file of a file collection', () => {
    const collection = { name: 'pages', files: [{ name: 'home' }, { name: 'about' }] };

    removeCollectionFile(collection, 0);
    expect(collection.files).toEqual([{ name: 'about' }]);

    // A collection without files is left as it is
    const empty = { name: 'pages' };

    removeCollectionFile(empty, 0);
    expect(empty).toEqual({ name: 'pages' });
  });
});

describe('removeCollectionItem() in a collection group', () => {
  test('removes an item and the emptied list of the group', () => {
    const group = { name: 'a', collections: [{ name: 'x' }] };
    const config = { collection_groups: [group] };

    removeCollectionItem(group, 'collections', 0, config);
    expect(group).toEqual({ name: 'a' });
  });
});
