import { beforeEach, describe, expect, test, vi } from 'vitest';

import { customFileFormatRegistry } from '$lib/services/api/registries';
import { getLoadedSha } from '$lib/services/backends/git/shared/loaded-files';
import { isReadonly } from '$lib/services/config/readonly';
import { getCollection } from '$lib/services/contents/collection';
import { fileStates } from '$lib/services/contents/file/state';
import { readFileText } from '$lib/services/contents/file/text';
import { getResaveTargets } from '$lib/services/contents/resave';
import { entryTemplateFiles, getAllEntryTemplates } from '$lib/services/contents/templates';

import { isSamePlan, planMigration } from './plan';
import { rememberSentFiles } from './sent-files';

vi.mock('$lib/services/config/readonly', async (importOriginal) => ({
  ...(await importOriginal()),
  isReadonly: vi.fn(() => false),
}));
vi.mock('$lib/services/contents/collection', () => ({
  getCollection: vi.fn(),
  getCollectionLabel: vi.fn((collection) => collection.name.toUpperCase()),
}));
vi.mock('$lib/services/contents/collection/files', () => ({
  getCollectionFile: vi.fn((collection, fileName) => collection?._fileMap?.[fileName]),
}));
vi.mock('$lib/services/contents/draft/save/file-changes', () => ({
  resolveCacheDB: vi.fn(),
}));
vi.mock('$lib/services/backends/git/shared/loaded-files', () => ({
  getLoadedSha: vi.fn((path) => `sha:${path}`),
}));
vi.mock('$lib/services/contents/file/text', () => ({ readFileText: vi.fn() }));
vi.mock('$lib/services/contents/resave', () => ({
  getResaveTargets: vi.fn(),
  /**
   * Compare two texts, ignoring the line endings.
   * @param {string} a Text.
   * @param {string} b Other text.
   * @returns {boolean} Result.
   */
  isSameText: (a, b) => a.replaceAll('\r\n', '\n') === b.replaceAll('\r\n', '\n'),
}));
vi.mock('$lib/services/contents/templates', () => ({
  ENTRY_TEMPLATES_DIR: '.sveltia/templates',
  entryTemplateFiles: { current: [] },
  getAllEntryTemplates: vi.fn(() => []),
}));

/** Current text of the files. */
let files = /** @type {Record<string, string | undefined>} */ ({});
/** Entries to list. */
let targets = /** @type {any[]} */ ([]);
/** Entries left out for being read-only. */
let readonlyTargets = /** @type {any[]} */ ([]);
/** Collections by name. */
let collections = /** @type {Record<string, any>} */ ({});

/**
 * Create a collection.
 * @param {Record<string, any>} [options] Options.
 * @returns {any} Collection.
 */
const createCollection = ({ name = 'posts', format = 'yaml', file, i18n, ...props } = {}) => {
  const collection = {
    name,
    _type: 'entry',
    fields: [{ name: 'title', widget: 'string' }],
    _file: { format, extension: 'yml', ...file },
    _i18n: i18n ?? {
      i18nEnabled: false,
      allLocales: ['_default'],
      defaultLocale: '_default',
      structureMap: {},
    },
    ...props,
  };

  collections[name] = collection;

  return collection;
};

/**
 * Create a target for an entry stored in one file.
 * @param {any} collection Collection.
 * @param {string} path File path.
 * @param {Record<string, any>} [props] Entry properties.
 * @returns {any} Target.
 */
const createTarget = (collection, path, props = {}) => ({
  collection,
  entry: { slug: path, locales: { _default: { path, content: {} } }, ...props },
});

/**
 * Create a change.
 * @param {string} type Type.
 * @param {string} key Property name.
 * @param {Record<string, any>} [props] Other properties.
 * @returns {any} Change.
 */
const change = (type, key, props = {}) => ({
  id: `${type}:${key}`,
  type,
  key,
  collectionName: 'posts',
  path: [],
  label: key,
  ...props,
});

const renameA = change('rename', 'a', { newKey: 'b' });

/**
 * Plan the changes and get the data of each file.
 * @param {any[]} changes Changes.
 * @returns {Promise<Record<string, any>>} Data keyed by path.
 */
const planData = async (changes) =>
  Object.fromEntries((await planMigration(changes)).changes.map((c) => [c.path, c.data]));

beforeEach(() => {
  files = {};
  targets = [];
  readonlyTargets = [];
  collections = {};
  entryTemplateFiles.current = [];
  fileStates.clear();
  customFileFormatRegistry.clear();
  vi.mocked(getCollection).mockImplementation((name) => collections[name]);
  vi.mocked(readFileText).mockImplementation(async (path) => files[path]);
  vi.mocked(getAllEntryTemplates).mockReturnValue([]);
  vi.mocked(isReadonly).mockReturnValue(false);
  vi.mocked(getResaveTargets).mockImplementation(({ onReadonly } = {}) => {
    readonlyTargets.forEach((target) => onReadonly?.(target));

    return targets;
  });
});

describe('planMigration()', () => {
  test('does nothing without changes', async () => {
    expect(await planMigration([])).toEqual({
      changes: [],
      collections: [],
      fileCount: 0,
      skipped: [],
    });
    expect(getResaveTargets).not.toHaveBeenCalled();
  });

  test('updates the files the changes apply to', async () => {
    const posts = createCollection();

    files = { 'a.yml': 'a: 1\nz: 2\n', 'b.yml': 'z: 3\n' };
    targets = [createTarget(posts, 'a.yml'), createTarget(posts, 'b.yml')];

    expect(await planMigration([renameA])).toEqual({
      changes: [
        { action: 'update', path: 'a.yml', data: 'b: 1\nz: 2\n', previousSha: 'sha:a.yml' },
      ],
      collections: [{ name: 'posts', label: 'POSTS', count: 1 }],
      fileCount: 1,
      skipped: [],
    });
    expect(fileStates.size).toBe(0);

    files['a.yml'] = 'b: 1\nz: 2\n';
    expect((await planMigration([renameA])).changes).toEqual([]);
  });

  test('leaves other collections and files alone', async () => {
    const posts = createCollection();
    const pages = createCollection({ name: 'pages' });

    files = { 'a.yml': 'a: 1\n', 'p.yml': 'a: 1\n' };
    targets = [createTarget(posts, 'a.yml'), createTarget(pages, 'p.yml')];

    expect(Object.keys(await planData([renameA]))).toEqual(['a.yml']);
  });

  test('matches collection files by name', async () => {
    const about = { name: 'about', _file: { format: 'yaml' }, _i18n: createCollection()._i18n };

    const pages = createCollection({
      name: 'pages',
      _type: 'file',
      _fileMap: { about },
    });

    files = { 'about.yml': 'a: 1\n', 'other.yml': 'a: 1\n' };
    targets = [
      { ...createTarget(pages, 'about.yml'), collectionFile: about },
      createTarget(pages, 'other.yml'),
    ];

    expect(
      Object.keys(await planData([{ ...renameA, collectionName: 'pages', fileName: 'about' }])),
    ).toEqual(['about.yml']);
  });

  test('tells the index file apart', async () => {
    const posts = createCollection({
      index_file: { name: '_index', fields: [{ name: 'a', widget: 'string' }] },
      _file: { format: 'yaml', fullPathRegEx: /^posts\/(?<subPath>.+)\.yml$/ },
    });

    const inheriting = createCollection({
      name: 'docs',
      index_file: true,
      _file: { format: 'yaml', fullPathRegEx: /^docs\/(?<subPath>.+)\.yml$/ },
    });

    files = {
      'posts/_index.yml': 'a: 1\nc: 1\n',
      'posts/x.yml': 'a: 1\nc: 1\n',
      'docs/_index.yml': 'a: 1\nc: 1\n',
    };
    targets = [
      createTarget(posts, 'posts/_index.yml'),
      createTarget(posts, 'posts/x.yml'),
      createTarget(inheriting, 'docs/_index.yml'),
    ];

    expect(
      await planData([
        { ...renameA, isIndexFile: true },
        change('remove', 'c'),
        { ...renameA, collectionName: 'docs' },
      ]),
    ).toEqual({
      'posts/_index.yml': 'b: 1\nc: 1\n',
      'posts/x.yml': 'a: 1\n',
      'docs/_index.yml': 'b: 1\nc: 1\n',
    });
  });

  test('writes unchanged values as they were, under their new names', async () => {
    const yaml = createCollection();
    const json = createCollection({ name: 'json', format: 'json' });
    const toml = createCollection({ name: 'toml', format: 'toml' });

    files = {
      'a.yml': 'a: 10.0\n',
      'a.json': '{\n  "a": 10.0\n}\n',
      'a.toml': 'a = 10.0\nd = 1979-05-27\n',
    };
    targets = [
      createTarget(yaml, 'a.yml'),
      createTarget(json, 'a.json'),
      createTarget(toml, 'a.toml'),
    ];

    const data = await planData(
      ['posts', 'json', 'toml'].flatMap((collectionName) => [
        { ...renameA, collectionName },
        { ...change('rename', 'd', { newKey: 'e' }), collectionName },
      ]),
    );

    expect(data).toEqual({
      'a.yml': 'b: 10.0\n',
      'a.json': '{\n  "b": 10.0\n}\n',
      'a.toml': 'b = 10.0\ne = 1979-05-27\n',
    });
  });

  test('keeps the front matter, its comments and the body', async () => {
    const posts = createCollection({
      format: 'frontmatter',
      fields: [
        { name: 'a', widget: 'string', comment: 'About a' },
        { name: 'meta', widget: 'object', fields: [{ name: 'x', widget: 'string' }] },
      ],
    });

    files = { 'a.md': '---\n# About a\na: 1\n---\n\nHello\n' };
    targets = [createTarget(posts, 'a.md')];

    expect(await planData([renameA])).toEqual({
      'a.md': '---\n# About a\nb: 1\n---\n\nHello\n',
    });
  });

  test('keeps the leading comment and adds the comment of a new field', async () => {
    const posts = createCollection();

    files = { 'a.yml': '# Note\n\nz: 1\n' };
    targets = [createTarget(posts, 'a.yml')];

    expect(
      await planData([
        change('fill', 'a', {
          field: { name: 'a', widget: 'string', default: 'x', comment: 'New' },
          siblingKeys: ['z', 'a'],
        }),
      ]),
    ).toEqual({ 'a.yml': '# Note\n\nz: 1\n# New\na: x\n' });
  });

  test('adds the comment of a new field in an object', async () => {
    files = { 'a.yml': 'o:\n  x: 1\n' };
    targets = [createTarget(createCollection(), 'a.yml')];

    expect(
      await planData([
        change('fill', 'k', {
          path: [{ key: 'o', kind: 'object' }],
          field: { name: 'k', default: 'z', comment: 'New' },
        }),
      ]),
    ).toEqual({ 'a.yml': 'o:\n  x: 1\n  # New\n  k: z\n' });
  });

  test('handles the front matter holding all the locales', async () => {
    const i18n = {
      i18nEnabled: true,
      allLocales: ['en', 'fr'],
      defaultLocale: 'en',
      structureMap: { i18nSingleFile: true },
    };

    files = { 'a.md': '---\nen:\n  a: 1\n  body: X\nfr:\n  a: 2\n---\n' };
    targets = [
      createTarget(createCollection({ format: 'yaml-frontmatter', i18n }), 'a.md', {
        locales: { en: { path: 'a.md', content: {} } },
      }),
    ];

    const { 'a.md': data } = await planData([renameA]);

    expect(data).toContain('en:\n  b: 1\n  body: X\nfr:\n  b: 2\n');
  });

  test('skips a change to the body', async () => {
    const posts = createCollection({ format: 'yaml-frontmatter' });

    const inline = createCollection({
      name: 'inline',
      format: 'yaml-frontmatter',
      file: { bodyField: { key: 'body', inline: true } },
    });

    files = { 'a.md': '---\nt: 1\n---\n\nHello\n', 'i.md': '---\nbody: x\n---\n' };
    targets = [createTarget(posts, 'a.md'), createTarget(inline, 'i.md')];

    const plan = await planMigration([
      change('rename', 'body', { newKey: 'text' }),
      { ...change('rename', 'body', { newKey: 'text' }), collectionName: 'inline' },
    ]);

    expect(plan.skipped).toEqual([{ path: 'a.md', reason: 'body_field' }]);
    expect(plan.changes.map(({ path }) => path)).toEqual(['i.md']);
  });

  test('skips a file whose text below the front matter would be lost', async () => {
    const posts = createCollection({ format: 'yaml-frontmatter' });

    files = {
      'a.md': '---\na: 1\nbody: Short\n---\n\nLong text\n',
      'b.md': '---\na: 1\nbody: Short\n---\n',
    };
    targets = [createTarget(posts, 'a.md'), createTarget(posts, 'b.md')];

    const plan = await planMigration([renameA]);

    expect(plan.skipped).toEqual([{ path: 'a.md', reason: 'data_loss' }]);
    expect(plan.changes.map(({ path }) => path)).toEqual(['b.md']);
    expect(fileStates.size).toBe(0);
  });

  describe('with a file shared by two collection files', () => {
    const fileName = 'settings';

    const renames = {
      a: { ...renameA, collectionName: 'one', fileName },
      c: { ...change('rename', 'c', { newKey: 'd' }), collectionName: 'two', fileName },
    };

    /**
     * Set up two file collections sharing a file.
     * @param {any[]} fieldsOne Fields of the first one.
     * @param {any[]} fieldsTwo Fields of the second one.
     * @returns {any[]} Targets.
     */
    const share = (fieldsOne, fieldsTwo) => {
      const { _i18n } = createCollection();

      const entry = {
        slug: 's',
        locales: { _default: { path: 's.yml', content: {} } },
      };

      return [
        ['one', fieldsOne],
        ['two', fieldsTwo],
      ].map(([name, fields]) => {
        const collectionFile = { name: fileName, _file: { format: 'yaml' }, _i18n, fields };

        const collection = createCollection({
          name: /** @type {string} */ (name),
          _type: 'file',
          _fileMap: { [fileName]: collectionFile },
        });

        return { collection, collectionFile, entry };
      });
    };

    test('applies the changes of both', async () => {
      targets = share([{ name: 'a' }], [{ name: 'c', comment: 'C' }]);
      files = { 's.yml': 'a: 1\nc: 2\n' };

      expect(await planMigration([renames.c])).toMatchObject({
        changes: [{ path: 's.yml', data: 'a: 1\n# C\nd: 2\n' }],
        collections: [{ name: 'two', count: 1 }],
      });
      expect(await planData([renames.a, renames.c])).toEqual({
        's.yml': 'b: 1\n# C\nd: 2\n',
      });
      expect(getResaveTargets).toHaveBeenCalledWith(expect.objectContaining({ shared: true }));
    });

    test('leaves the file alone if the other one still has the field', async () => {
      const skipped = [{ path: 's.yml', reason: 'shared' }];

      targets = share([{ name: 'a' }], [{ name: 'a' }]);
      files = { 's.yml': 'a: 1\n' };

      expect(await planMigration([renames.a])).toMatchObject({ changes: [], skipped });
      expect(
        await planMigration([renames.a, { ...renames.a, collectionName: 'two', newKey: 'c' }]),
      ).toMatchObject({ changes: [], skipped });
      // The same change to both is fine, and so is a new field
      expect(await planData([renames.a, { ...renames.a, collectionName: 'two' }])).toEqual({
        's.yml': 'b: 1\n',
      });
      expect(
        await planData([
          { ...renames.a, type: 'fill', key: 'z', field: { name: 'z', default: 'x' } },
        ]),
      ).toEqual({ 's.yml': 'a: 1\nz: x\n' });

      // A read-only one counts as well
      readonlyTargets = targets.splice(1, 1);
      expect(await planMigration([renames.a])).toMatchObject({ changes: [], skipped });
    });

    test('follows the path of a nested field', async () => {
      const fields = [
        { name: 'o', widget: 'object', fields: [{ name: 'a' }] },
        { name: 'l', widget: 'list', types: [{ name: 't', fields: [{ name: 'a' }] }] },
        {
          name: 's',
          widget: 'list',
          field: { name: 'x', widget: 'object', fields: [{ name: 'a' }] },
        },
      ];

      const typeStep = { key: 'l', kind: 'list', typeKey: 'type' };

      files = { 's.yml': 'o:\n  a: 1\nl:\n  - type: t\n    a: 1\ns:\n  - a: 1\n' };

      const nested = [
        { ...renames.a, path: [{ key: 'o', kind: 'object' }] },
        { ...renames.a, path: [{ ...typeStep, typeName: 't' }] },
        { ...renames.a, path: [{ key: 's', kind: 'list' }] },
        {
          ...renames.a,
          type: 'rename_type',
          key: 'type',
          typeName: 't',
          newKey: 'u',
          path: [{ key: 'l', kind: 'list' }],
        },
      ];

      targets = share(fields, fields);

      const shared = await Promise.all(nested.map((item) => planMigration([item])));

      expect(shared.map(({ skipped }) => skipped[0]?.reason)).toEqual(nested.map(() => 'shared'));

      targets = share(fields, [
        { name: 'o', widget: 'object', fields: [{ name: 'z' }] },
        { name: 'l', widget: 'list', types: [{ name: 'z', fields: [{ name: 'a' }] }] },
      ]);

      const own = await Promise.all(nested.map((item) => planMigration([item])));

      expect(own.map(({ changes }) => changes.length)).toEqual([1, 1, 1, 1]);
    });
  });

  test('doesn’t apply the changes twice after a save that failed halfway', async () => {
    const posts = createCollection();
    const swap = [renameA, change('rename', 'b', { newKey: 'a' })];

    files = { 'one.yml': 'a: 1\nb: 2\n', 'two.yml': 'a: 3\nb: 4\n' };
    targets = [createTarget(posts, 'one.yml'), createTarget(posts, 'two.yml')];

    const { changes } = await planMigration(swap);

    rememberSentFiles([...changes, { action: 'update', path: 'other.yml', data: '' }]);
    // Only the first file has landed
    files['one.yml'] = /** @type {string} */ (changes[0].data);

    expect(await planData(swap)).toEqual({ 'two.yml': 'b: 3\na: 4\n' });
    // The choice can change in the meantime
    expect(await planData([change('remove', 'b')])).toEqual({
      'one.yml': 'a: 1\n',
      'two.yml': 'a: 3\n',
    });
    expect(await planData([change('remove', 'x')])).toEqual({ 'one.yml': 'a: 1\nb: 2\n' });

    // A file changed since is taken as it is
    files['one.yml'] = 'a: 5\nb: 6\n';
    expect((await planData(swap))['one.yml']).toBe('b: 5\na: 6\n');
  });

  test('skips raw files, conflicts and unreadable or unparsable ones', async () => {
    const posts = createCollection();
    const raw = createCollection({ name: 'raw', format: 'raw' });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    files = { 'conflict.yml': 'a: 1\nb: 2\n', 'bad.yml': 'a: [\n', 'r.txt': 'x\n' };
    targets = [
      createTarget(posts, 'conflict.yml'),
      createTarget(posts, 'bad.yml'),
      createTarget(posts, 'missing.yml'),
      createTarget(raw, 'r.txt'),
    ];

    const plan = await planMigration([renameA, { ...renameA, collectionName: 'raw' }]);

    expect(plan.changes).toEqual([]);
    expect(plan.skipped).toEqual([
      { path: 'conflict.yml', reason: 'conflict' },
      { path: 'bad.yml', reason: 'failed' },
      { path: 'missing.yml', reason: 'failed' },
      { path: 'r.txt', reason: 'body_field' },
    ]);
    expect(error).toHaveBeenCalledTimes(2);
    error.mockRestore();
  });

  test('skips a file that would lose data, and one that stays the same', async () => {
    customFileFormatRegistry.set('lossy', {
      extension: 'txt',
      /**
       * Parse the file.
       * @param {string} text File text.
       * @returns {Promise<any>} Content.
       */
      parser: async (text) => JSON.parse(text),
      /**
       * Format the content without the title.
       * @param {any} data Content.
       * @returns {Promise<string>} Text.
       */
      formatter: async (data) => JSON.stringify({ ...data, title: undefined }),
    });
    customFileFormatRegistry.set('same', {
      extension: 'txt',
      /**
       * Parse the file.
       * @param {string} text File text.
       * @returns {Promise<any>} Content.
       */
      parser: async (text) => JSON.parse(text),
      /**
       * Write the file as it was.
       * @returns {Promise<string>} Text.
       */
      formatter: async () => '{"a":1}',
    });

    const lossy = createCollection({ format: 'lossy' });
    const same = createCollection({ name: 'same', format: 'same' });

    files = { 'l.txt': '{"a":1,"title":"t"}', 's.txt': '{"a":1}\n' };
    targets = [createTarget(lossy, 'l.txt'), createTarget(same, 's.txt')];

    const plan = await planMigration([renameA, { ...renameA, collectionName: 'same' }]);

    expect(plan.changes).toEqual([]);
    expect(plan.skipped).toEqual([{ path: 'l.txt', reason: 'data_loss' }]);
  });

  test('handles a file per locale, skipping all of an entry together', async () => {
    const posts = createCollection({
      i18n: {
        i18nEnabled: true,
        allLocales: ['en', 'fr'],
        defaultLocale: 'en',
        structureMap: { i18nMultiFile: true },
      },
    });

    /**
     * Get the locales of an entry.
     * @param {string} slug Slug.
     * @returns {any} Locales.
     */
    const locales = (slug) => ({
      en: { path: `${slug}.en.yml`, content: {} },
      fr: { path: `${slug}.fr.yml`, content: {} },
    });

    files = {
      'ok.en.yml': 'a: 1\n',
      'ok.fr.yml': 'a: 2\n',
      'no.en.yml': 'a: 1\n',
      'no.fr.yml': 'a: 2\nb: 3\n',
    };
    targets = [
      createTarget(posts, 'ok', { locales: locales('ok') }),
      createTarget(posts, 'no', { locales: locales('no') }),
    ];

    const fill = change('fill', 'c', { field: { name: 'c', widget: 'string', default: 'd' } });
    const plan = await planMigration([renameA, fill]);

    expect(Object.fromEntries(plan.changes.map((c) => [c.path, c.data]))).toEqual({
      'ok.en.yml': 'b: 1\nc: d\n',
      'ok.fr.yml': 'b: 2\n',
    });
    expect(plan.skipped).toEqual([
      { path: 'no.en.yml', reason: 'conflict' },
      { path: 'no.fr.yml', reason: 'conflict' },
    ]);
  });

  test('handles all the locales of a single file', async () => {
    const fields = [{ name: 'a', widget: 'string', comment: 'About' }];

    const posts = createCollection({
      fields,
      i18n: {
        i18nEnabled: true,
        allLocales: ['en', 'fr'],
        defaultLocale: 'en',
        structureMap: { i18nSingleFile: true },
      },
    });

    files = { 'a.yml': 'en:\n  # About\n  a: 1\nfr:\n  a: 2\n' };
    targets = [createTarget(posts, 'a.yml', { locales: { en: { path: 'a.yml' } } })];

    expect(await planData([renameA])).toEqual({
      'a.yml': 'en:\n  # About\n  b: 1\nfr:\n  # About\n  b: 2\n',
    });
  });

  test('handles a file storing all the entries', async () => {
    const posts = createCollection({ file: { arrayFile: true } });

    files = { 'all.yml': '- a: 1\n- a: 2\n- a: 3\n' };
    targets = [
      createTarget(posts, 'all.yml', { arrayIndex: 0 }),
      createTarget(posts, 'all.yml', { arrayIndex: 2 }),
    ];

    const plan = await planMigration([renameA]);

    expect(plan.changes).toEqual([
      expect.objectContaining({ path: 'all.yml', data: '- b: 1\n- a: 2\n- b: 3\n' }),
    ]);
    expect(plan.fileCount).toBe(1);

    files['all.yml'] = '- b: 1\n- a: 2\n- b: 3\n';
    expect((await planMigration([renameA])).changes).toEqual([]);
  });

  test('skips an array file with a conflict or no array', async () => {
    const posts = createCollection({ file: { arrayFile: true } });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    files = { 'c.yml': '- a: 1\n  b: 2\n', 'n.yml': 'a: 1\n' };
    targets = [
      createTarget(posts, 'c.yml', { arrayIndex: 0 }),
      createTarget(posts, 'n.yml', { arrayIndex: 0 }),
    ];

    expect((await planMigration([renameA])).skipped).toEqual([
      { path: 'c.yml', reason: 'conflict' },
      { path: 'n.yml', reason: 'failed' },
    ]);
    error.mockRestore();
  });

  test('lists read-only files that would be affected', async () => {
    const posts = createCollection();
    const pages = createCollection({ name: 'pages' });

    files = { 'a.yml': 'a: 1\n' };
    targets = [createTarget(posts, 'a.yml')];
    readonlyTargets = [
      createTarget(posts, 'locked.yml'),
      createTarget(posts, 'a.yml'),
      createTarget(pages, 'other.yml'),
    ];

    expect((await planMigration([renameA])).skipped).toEqual([
      { path: 'locked.yml', reason: 'read_only' },
    ]);
    expect(getLoadedSha).toHaveBeenCalled();
  });
});

describe('planMigration() for entry templates', () => {
  /**
   * Set up a template.
   * @param {string} id Template ID.
   * @param {Record<string, any>} content Content of the locales.
   * @param {string} [collectionName] Collection name.
   */
  const addTemplate = (id, content, collectionName = 'posts') => {
    const path = `.sveltia/templates/${collectionName}/${id}.json`;
    const list = vi.mocked(getAllEntryTemplates)();

    vi.mocked(getAllEntryTemplates).mockReturnValue([
      ...list,
      /** @type {any} */ ({ id, collectionName }),
    ]);
    entryTemplateFiles.current = [
      ...entryTemplateFiles.current,
      /** @type {any} */ ({ path, sha: `sha-${id}`, text: JSON.stringify({ label: id, content }) }),
    ];
  };

  test('migrates the values of the templates', async () => {
    createCollection();
    createCollection({ name: 'pages', _type: 'file', _fileMap: {} });
    addTemplate('t', { _default: { a: 1, b: null, c: 2 } });
    addTemplate('u', { _default: { z: 1 } });
    addTemplate('v', { _default: { a: 1 } }, 'pages');
    addTemplate('w', { _default: { a: 1 } }, 'gone');

    const fill = change('fill', 'd', { field: { name: 'd', widget: 'string', default: 'x' } });
    const plan = await planMigration([renameA, change('remove', 'c'), fill]);

    expect(plan.changes).toEqual([
      {
        action: 'update',
        path: '.sveltia/templates/posts/t.json',
        data: `${JSON.stringify({ label: 't', content: { _default: { b: 1 } } }, null, 2)}\n`,
        previousSha: 'sha-t',
      },
    ]);
    expect(plan.collections).toEqual([{ name: 'posts', label: 'POSTS', count: 1 }]);
  });

  test('doesn’t fill anything or include the index file', async () => {
    createCollection();
    addTemplate('t', { _default: {} });

    const fill = change('fill', 'd', { field: { name: 'd', widget: 'string', default: 'x' } });

    expect((await planMigration([fill, { ...renameA, isIndexFile: true }])).changes).toEqual([]);
  });

  test('skips conflicting, read-only and broken templates', async () => {
    createCollection();
    createCollection({ name: 'locked' });
    addTemplate('conflict', { _default: { a: 1, b: 2 } });
    addTemplate('ok', { _default: { a: 1 } }, 'locked');
    addTemplate('gone', { _default: { a: 1 } });
    entryTemplateFiles.current = entryTemplateFiles.current.filter(
      ({ path }) => !path.endsWith('gone.json'),
    );
    vi.mocked(isReadonly).mockImplementation(
      ({ collection } = {}) => collection?.name === 'locked',
    );

    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const plan = await planMigration([renameA, { ...renameA, collectionName: 'locked' }]);

    expect(plan.changes).toEqual([]);
    expect(plan.skipped).toEqual([
      { path: '.sveltia/templates/posts/conflict.json', reason: 'conflict' },
      { path: '.sveltia/templates/locked/ok.json', reason: 'read_only' },
      { path: '.sveltia/templates/posts/gone.json', reason: 'failed' },
    ]);
    error.mockRestore();
  });
});

describe('isSamePlan()', () => {
  /**
   * Create a plan.
   * @param {[string, string][]} entries Path and data of each change.
   * @returns {any} Plan.
   */
  const plan = (...entries) => ({
    changes: entries.map(([path, data]) => ({ path, data })),
  });

  test('compares the paths and data of the changes', () => {
    expect(isSamePlan(plan(['a', '1'], ['b', '2']), plan(['b', '2'], ['a', '1']))).toBe(true);
    expect(isSamePlan(plan(['a', '1']), plan(['a', '2']))).toBe(false);
    expect(isSamePlan(plan(['a', '1']), plan(['b', '1']))).toBe(false);
    expect(isSamePlan(plan(['a', '1']), plan())).toBe(false);
  });
});
