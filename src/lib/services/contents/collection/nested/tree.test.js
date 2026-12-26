// @ts-nocheck

import { beforeEach, describe, expect, test, vi } from 'vitest';

import {
  addFolderToTree,
  findNestedTreeNode,
  getChildFolderNames,
  getMaxParentFolderDepth,
  getMovableFolderName,
  getNestedTree,
  getParentFolderPickerTree,
  getParentFolderTree,
} from '$lib/services/contents/collection/nested/tree';
import { isEntryCollection } from '$lib/services/contents/collection/predicates';
import { getEntrySummary } from '$lib/services/contents/entry/summary';

vi.mock('$lib/services/contents/collection/predicates', () => ({
  isEntryCollection: vi.fn(),
}));

vi.mock('$lib/services/contents/entry/summary', () => ({
  getEntrySummary: vi.fn(),
}));

/**
 * Create an entry with only the properties the tree builder reads.
 * @param {string} subPath Entry’s sub path.
 * @param {string} [title] Title used as the entry summary.
 * @returns {any} Entry.
 */
const entry = (subPath, title) => ({ subPath, title });

beforeEach(() => {
  vi.mocked(isEntryCollection).mockImplementation(
    (collection) => typeof collection?.folder === 'string' && !Array.isArray(collection?.files),
  );
  vi.mocked(getEntrySummary).mockImplementation((_collection, { title }) => title ?? '');
});

describe('getNestedTree()', () => {
  test('returns an empty array for a regular collection', () => {
    const collection = { name: 'pages', folder: 'content/pages' };

    expect(getNestedTree({ collection, entries: [entry('about/_index')] })).toEqual([]);
  });

  describe('with subfolders', () => {
    const collection = { name: 'pages', folder: 'content/pages', nested: {} };

    test('leaves out a folder that holds nothing but its own entry', () => {
      const entries = [entry('_index', 'Home'), entry('about/_index', 'About')];

      expect(getNestedTree({ collection, entries })).toEqual([]);
    });

    test('lists the folders that have a subfolder of their own', () => {
      const entries = [
        entry('_index', 'Home'),
        entry('docs/_index', 'Documentation'),
        entry('docs/intro/_index', 'Introduction'),
      ];

      expect(getNestedTree({ collection, entries })).toEqual([
        { path: 'docs', label: 'Documentation', children: [] },
      ]);
    });

    test('keeps an ancestor that has no entry of its own', () => {
      const entries = [entry('a/b/c/_index', 'Deep')];

      expect(getNestedTree({ collection, entries })).toEqual([
        { path: 'a', label: 'a', children: [{ path: 'a/b', label: 'b', children: [] }] },
      ]);
    });

    test('sorts the folders by label', () => {
      const entries = [
        entry('zebra/_index', 'Alpha'),
        entry('zebra/child/_index', 'Zebra child'),
        entry('alpha/_index', 'Zebra'),
        entry('alpha/child/_index', 'Alpha child'),
      ];

      expect(getNestedTree({ collection, entries }).map(({ path }) => path)).toEqual([
        'zebra',
        'alpha',
      ]);
    });

    test('falls back to the folder name when the entry has no summary', () => {
      const entries = [entry('docs/_index', ''), entry('docs/intro/_index', 'Introduction')];

      expect(getNestedTree({ collection, entries })).toEqual([
        { path: 'docs', label: 'docs', children: [] },
      ]);
    });

    test('passes the `nested.summary` template to the summary formatter', () => {
      const collectionWithSummary = {
        name: 'pages',
        folder: 'content/pages',
        nested: { summary: '{{fields.name}}' },
      };

      const entries = [entry('docs/_index', 'Documentation'), entry('docs/intro/_index', 'Intro')];

      getNestedTree({ collection: collectionWithSummary, entries });

      expect(getEntrySummary).toHaveBeenCalledWith(collectionWithSummary, expect.anything(), {
        useTemplate: true,
        template: '{{fields.name}}',
        useFolderTemplate: false,
      });
    });

    test('labels a folder with its configured index file, ignoring the other entries', () => {
      const collectionWithIndexFile = {
        name: 'pages',
        folder: 'content/pages',
        nested: {},
        meta: { path: { index_file: '_index' } },
      };

      const entries = [
        entry('docs/extra', 'Extra'),
        entry('docs/_index', 'Documentation'),
        entry('docs/intro/_index', 'Introduction'),
      ];

      expect(getNestedTree({ collection: collectionWithIndexFile, entries })).toEqual([
        { path: 'docs', label: 'Documentation', children: [] },
      ]);
    });

    test('keeps the index file label when another entry follows it', () => {
      const collectionWithIndexFile = {
        name: 'pages',
        folder: 'content/pages',
        nested: {},
        meta: { path: { index_file: '_index' } },
      };

      const entries = [
        entry('docs/_index', 'Documentation'),
        entry('docs/extra', 'Extra'),
        entry('docs/intro/_index', 'Introduction'),
      ];

      expect(getNestedTree({ collection: collectionWithIndexFile, entries })).toEqual([
        { path: 'docs', label: 'Documentation', children: [] },
      ]);
    });

    test('labels a folder with its index file rather than the first entry it holds', () => {
      // @see https://github.com/decaporg/decap-cms/issues/7651
      const entries = [
        entry('docs/appendix', 'Appendix'),
        entry('docs/index', 'Documentation'),
        entry('docs/intro/index', 'Introduction'),
      ];

      expect(getNestedTree({ collection, entries })).toEqual([
        { path: 'docs', label: 'Documentation', children: [] },
      ]);
    });

    test('falls back to the first entry when no folder holds an index file', () => {
      const entries = [entry('docs/appendix', 'Appendix'), entry('docs/intro/other', 'Other')];

      expect(getNestedTree({ collection, entries })).toEqual([
        { path: 'docs', label: 'Appendix', children: [] },
      ]);
    });

    test('falls back to the folder name when the configured index file is missing', () => {
      const collectionWithIndexFile = {
        name: 'pages',
        folder: 'content/pages',
        nested: {},
        meta: { path: { index_file: '_index' } },
      };

      const entries = [entry('docs/extra', 'Extra'), entry('docs/intro/_index', 'Introduction')];

      expect(getNestedTree({ collection: collectionWithIndexFile, entries })).toEqual([
        { path: 'docs', label: 'docs', children: [] },
      ]);
    });
  });

  describe('without subfolders', () => {
    const collection = {
      name: 'pages',
      folder: 'content/pages',
      nested: { subfolders: false },
    };

    test('lists every folder that holds a file, labelled with the folder name', () => {
      const entries = [entry('about', 'About'), entry('docs/intro', 'Introduction')];

      expect(getNestedTree({ collection, entries })).toEqual([
        { path: 'docs', label: 'docs', children: [] },
      ]);
    });

    test('registers a folder once even when it holds several files', () => {
      const entries = [entry('docs/intro', 'Introduction'), entry('docs/setup', 'Setup')];

      expect(getNestedTree({ collection, entries })).toEqual([
        { path: 'docs', label: 'docs', children: [] },
      ]);
    });

    test('nests the folders', () => {
      const entries = [entry('docs/guides/deep', 'Deep')];

      expect(getNestedTree({ collection, entries })).toEqual([
        {
          path: 'docs',
          label: 'docs',
          children: [{ path: 'docs/guides', label: 'guides', children: [] }],
        },
      ]);
    });
  });
});

describe('getParentFolderTree()', () => {
  const collection = { name: 'pages', folder: 'content/pages', nested: {} };

  test('returns an empty array for a regular collection', () => {
    expect(
      getParentFolderTree({
        collection: { name: 'pages', folder: 'content/pages' },
        entries: [entry('about/_index')],
      }),
    ).toEqual([]);
  });

  test('keeps a folder that holds nothing but its own entry, unlike the sidebar tree', () => {
    const entries = [entry('_index', 'Home'), entry('about/_index', 'About')];

    expect(getNestedTree({ collection, entries })).toEqual([]);
    expect(getParentFolderTree({ collection, entries })).toEqual([
      { path: 'about', label: 'About', children: [] },
    ]);
  });

  test('leaves out the given folder along with everything below it', () => {
    const entries = [
      entry('docs/_index', 'Documentation'),
      entry('docs/intro/_index', 'Introduction'),
      entry('guides/_index', 'Guides'),
    ];

    expect(
      getParentFolderTree({ collection, entries, excludePath: 'docs' }).map(({ path }) => path),
    ).toEqual(['guides']);
  });

  test('labels the folders in the given locale', () => {
    // @see https://github.com/sveltia/sveltia-cms/issues/962
    vi.mocked(getEntrySummary).mockImplementation((_collection, { title }, { locale }) =>
      locale === 'fr' ? `${title} (fr)` : title,
    );

    const entries = [entry('about/_index', 'About')];

    expect(getParentFolderTree({ collection, entries, locale: 'fr' })).toEqual([
      { path: 'about', label: 'About (fr)', children: [] },
    ]);
    expect(getParentFolderTree({ collection, entries })).toEqual([
      { path: 'about', label: 'About', children: [] },
    ]);
  });

  test('keeps the other folders when nothing is excluded', () => {
    const entries = [entry('docs/_index', 'Documentation'), entry('guides/_index', 'Guides')];

    expect(getParentFolderTree({ collection, entries }).map(({ path }) => path)).toEqual([
      'docs',
      'guides',
    ]);
  });
});

describe('getMaxParentFolderDepth()', () => {
  const pages = {
    name: 'pages',
    folder: 'content/pages',
    nested: { depth: 4 },
    meta: { path: { index_file: 'index' } },
  };

  const entries = [
    entry('about/index'),
    entry('about/team/index'),
    entry('about/team/alumni/index'),
    entry('contact/index'),
  ];

  test('leaves room for the file of an entry that’s a file', () => {
    const docs = { name: 'docs', folder: 'content/docs', nested: { depth: 2, subfolders: false } };

    expect(getMaxParentFolderDepth({ collection: docs, entries })).toBe(1);
  });

  test('leaves room for the folder and the index file of a new entry in the subfolders mode', () => {
    expect(getMaxParentFolderDepth({ collection: pages, entries })).toBe(2);
  });

  test.each([
    ['{{slug}}/index', 2],
    ['{{year}}/{{slug}}/index', 1],
    ['{{year}}/{{month}}/{{slug}}/index', 0],
    ['{{slug}}', 2],
  ])('leaves room for the folders of the %s template of a new entry', (subPath, expected) => {
    const collection = { ...pages, _file: { subPath } };

    expect(getMaxParentFolderDepth({ collection, entries })).toBe(expected);
  });

  test('leaves room for the pages below an entry being moved', () => {
    expect(getMaxParentFolderDepth({ collection: pages, entries, ownFolderPath: 'about' })).toBe(0);
    expect(
      getMaxParentFolderDepth({ collection: pages, entries, ownFolderPath: 'about/team' }),
    ).toBe(1);
    expect(getMaxParentFolderDepth({ collection: pages, entries, ownFolderPath: 'contact' })).toBe(
      2,
    );
  });

  test('sets no limit without a depth', () => {
    expect(
      getMaxParentFolderDepth({
        collection: { ...pages, nested: {} },
        entries,
        ownFolderPath: 'about',
      }),
    ).toBe(Infinity);
    expect(
      getMaxParentFolderDepth({ collection: { name: 'posts', folder: 'content/posts' }, entries }),
    ).toBe(Infinity);
  });
});

describe('getParentFolderPickerTree() with folders added to the picked one', () => {
  const collection = {
    name: 'pages',
    folder: 'content/pages',
    nested: { depth: 4 },
    meta: { path: { index_file: 'index' } },
  };

  const entries = [entry('docs/x/page/index'), entry('news/index')];

  /**
   * Add two folders to a picked folder that has none or one.
   * @param {string} path Picked folder.
   * @returns {string} Destination.
   */
  const getDestination = (path) => {
    const folders = path ? path.split('/') : [];

    return [...folders, ...['2077', '07'].slice(folders.length)].join('/');
  };

  /**
   * Get the destination, where picking `docs` also adds the folders.
   * @param {string} path Picked folder.
   * @returns {string} Destination.
   */
  const getDocsDestination = (path) => (path === 'docs' ? 'docs/2077/07' : getDestination(path));

  /**
   * Build the picker tree.
   * @param {number} depth Collection depth.
   * @returns {any} Root node.
   */
  const build = (depth) =>
    getParentFolderPickerTree({
      collection: { ...collection, nested: { depth } },
      label: 'Pages',
      entries,
      newFolderPaths: [],
      getDestination: getDocsDestination,
    });

  test('disables a folder that’s too deep but holds one that isn’t', () => {
    const [docs, news] = build(4).children;

    expect(docs).toMatchObject({ path: 'docs', disabled: true });
    expect(docs.children).toMatchObject([{ path: 'docs/x' }]);
    expect(docs.children[0].disabled).toBeUndefined();
    expect(news.disabled).toBeUndefined();
  });

  test('leaves out a folder that doesn’t fit along with nothing below it', () => {
    const root = build(3);

    expect(root.disabled).toBe(true);
    expect(root.children).toEqual([]);
  });

  test('sets no limit without a depth', () => {
    const root = getParentFolderPickerTree({
      collection: { ...collection, nested: {} },
      label: 'Pages',
      entries,
      newFolderPaths: [],
      getDestination,
    });

    expect(root.disabled).toBeUndefined();
    expect(root.children).toHaveLength(2);
  });
});

describe('getParentFolderTree() with a depth', () => {
  test('leaves out a folder an entry filed in would be too deep in', () => {
    // @see https://decapcms.org/docs/collection-nested/
    const collection = {
      name: 'pages',
      folder: 'content/pages',
      nested: { depth: 4 },
      meta: { path: { index_file: 'index' } },
    };

    const entries = [
      entry('about/index', 'About'),
      entry('about/team/index', 'Team'),
      entry('about/team/alumni/index', 'Alumni'),
    ];

    expect(getParentFolderTree({ collection, entries })).toEqual([
      {
        path: 'about',
        label: 'About',
        children: [{ path: 'about/team', label: 'Team', children: [] }],
      },
    ]);
    // The team page takes the alumni page along, which leaves room for nothing but the top level
    expect(getParentFolderTree({ collection, entries, excludePath: 'about/team' })).toEqual([
      { path: 'about', label: 'About', children: [] },
    ]);
  });
});

describe('findNestedTreeNode()', () => {
  /** @type {any} */
  const nodes = [
    {
      path: 'docs',
      label: 'Documentation',
      children: [{ path: 'docs/intro', label: 'Introduction', children: [] }],
    },
    { path: 'guides', label: 'Guides', children: [] },
  ];

  test('finds a node at the top level', () => {
    expect(findNestedTreeNode(nodes, 'guides')?.label).toBe('Guides');
  });

  test('finds a node further down', () => {
    expect(findNestedTreeNode(nodes, 'docs/intro')?.label).toBe('Introduction');
  });

  test('returns undefined for a folder that isn’t in the tree', () => {
    expect(findNestedTreeNode(nodes, 'missing')).toBeUndefined();
  });
});

describe('addFolderToTree()', () => {
  /**
   * Create a tree node.
   * @param {string} path Folder path.
   * @param {NestedTreeNode[]} [children] Child folders.
   * @returns {NestedTreeNode} Node.
   */
  const node = (path, children = []) => ({
    path,
    label: path.slice(path.lastIndexOf('/') + 1),
    children,
  });

  test('adds a folder at the top level, sorted by label', () => {
    expect(addFolderToTree({ nodes: [node('products')], path: 'guides' })).toEqual([
      node('guides'),
      node('products'),
    ]);
  });

  test('adds a folder below an existing one', () => {
    expect(addFolderToTree({ nodes: [node('products')], path: 'products/hardware' })).toEqual([
      node('products', [node('products/hardware')]),
    ]);
  });

  test('creates the missing folders above the new one', () => {
    expect(addFolderToTree({ nodes: [], path: 'a/b/c' })).toEqual([
      node('a', [node('a/b', [node('a/b/c')])]),
    ]);
  });

  test('keeps the existing folders below an ancestor of the new folder', () => {
    const nodes = [node('products', [node('products/hardware')])];

    expect(addFolderToTree({ nodes, path: 'products/software' })).toEqual([
      node('products', [node('products/hardware'), node('products/software')]),
    ]);
  });

  test('leaves the folders beside an ancestor of the new folder alone', () => {
    const nodes = [node('guides'), node('products', [node('products/hardware')])];

    expect(addFolderToTree({ nodes, path: 'products/software' })).toEqual([
      node('guides'),
      node('products', [node('products/hardware'), node('products/software')]),
    ]);
  });

  test('leaves a folder that’s already there alone', () => {
    const nodes = [node('products', [node('products/hardware')])];

    expect(addFolderToTree({ nodes, path: 'products' })).toEqual(nodes);
  });

  test('leaves the tree alone for the collection folder itself', () => {
    const nodes = [node('products')];

    expect(addFolderToTree({ nodes, path: '' })).toBe(nodes);
    expect(addFolderToTree({ nodes, path: '/' })).toBe(nodes);
  });
});

describe('getMovableFolderName()', () => {
  const collection = {
    name: 'pages',
    folder: 'content/pages',
    nested: {},
    meta: { path: { index_file: '_index' } },
  };

  test('returns the name of the folder a saved entry occupies', () => {
    expect(getMovableFolderName({ collection, subPath: 'docs/guides/_index' })).toBe('guides');
    expect(getMovableFolderName({ collection, subPath: 'about/_index' })).toBe('about');
  });

  test('returns nothing for the collection’s own index file', () => {
    expect(getMovableFolderName({ collection, subPath: '_index' })).toBeUndefined();
  });

  test('returns nothing for a new entry or one without a folder of its own', () => {
    expect(
      getMovableFolderName({ collection, subPath: 'about/_index', isNew: true }),
    ).toBeUndefined();
    expect(getMovableFolderName({ collection, subPath: undefined })).toBeUndefined();
    expect(
      getMovableFolderName({ collection: undefined, subPath: 'about/_index' }),
    ).toBeUndefined();
    expect(
      getMovableFolderName({
        collection: { ...collection, nested: { subfolders: false } },
        subPath: 'about/_index',
      }),
    ).toBeUndefined();
  });
});

describe('getParentFolderPickerTree()', () => {
  const collection = { name: 'pages', folder: 'content/pages', nested: {} };

  test('adds the new folders to the parent folder tree below the collection folder', () => {
    expect(
      getParentFolderPickerTree({
        collection,
        label: 'Pages',
        entries: [entry('about/_index', 'About'), entry('docs/_index', 'Docs')],
        newFolderPaths: ['about/team'],
        excludePath: 'docs',
        locale: 'en',
      }),
    ).toEqual({
      path: '',
      label: 'Pages',
      children: [
        {
          path: 'about',
          label: 'About',
          children: [{ path: 'about/team', label: 'team', children: [] }],
        },
      ],
    });
  });
});

describe('getChildFolderNames()', () => {
  test('returns the names of the folders within the given one', () => {
    expect(
      getChildFolderNames({
        path: 'about',
        label: 'About',
        children: [
          { path: 'about/team', label: 'Team', children: [] },
          { path: 'about/history', label: 'History', children: [] },
        ],
      }),
    ).toEqual(['team', 'history']);
    expect(getChildFolderNames(undefined)).toEqual([]);
  });
});
