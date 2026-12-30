// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, test } from 'vitest';

import { getCollection } from '$lib/services/contents/collection';
import {
  getBranchRelocations,
  getRelocations,
} from '$lib/services/contents/entry/links/relocations';
import { initTestConfig, setEntries } from '$lib/test/config';

const TITLE = { name: 'title' };

/** @type {any} */
const CONFIG = {
  media_folder: 'static/uploads',
  collections: [
    { name: 'authors', folder: 'content/authors', fields: [TITLE] },
    {
      name: 'posts',
      folder: 'content/posts',
      fields: [
        TITLE,
        { name: 'author', widget: 'relation', collection: 'authors', value_field: '{{slug}}' },
      ],
    },
    {
      name: 'docs',
      folder: 'content/docs',
      fields: [
        TITLE,
        {
          name: 'next',
          widget: 'relation',
          collection: 'docs',
          value_field: '{{slug}}',
          required: false,
        },
      ],
      nested: { depth: 100 },
      meta: { path: { widget: 'string', index_file: '_index' } },
    },
  ],
};

/**
 * Create a stored entry.
 * @param {string} name Collection name.
 * @param {string} subPath Sub path.
 * @param {Record<string, any>} [content] Content.
 * @returns {any} Entry.
 */
const createEntry = (name, subPath, content = {}) => ({
  id: `${name}/${subPath}`,
  slug: subPath,
  subPath,
  locales: {
    _default: {
      slug: subPath,
      path: `content/${name}/${subPath}.md`,
      content: { title: subPath, ...content },
    },
  },
});

/**
 * Rename an entry.
 * @param {string} name Collection name.
 * @param {string} subPath New sub path.
 * @param {any} entry Entry.
 * @returns {any} Renamed entry.
 */
const rename = (name, subPath, entry) => ({ ...createEntry(name, subPath), id: entry.id });

/**
 * Get the ID and the new path of each relocation.
 * @param {any[]} relocations Relocations.
 * @returns {[string, string][]} Pairs.
 */
const summarize = (relocations) =>
  relocations.map(({ id, after }) => [id, after.locales._default.path]);

beforeAll(() => {
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
});

beforeEach(async () => {
  await initTestConfig(CONFIG);
  setEntries([]);
});

describe('getRelocations()', () => {
  test('finds nothing for a new entry', () => {
    const collection = /** @type {any} */ (getCollection('posts'));

    expect(getRelocations({ collection, savingEntry: createEntry('posts', 'a') })).toEqual([]);
  });

  test('gives the saved entry alone when nothing else follows', () => {
    const collection = /** @type {any} */ (getCollection('authors'));
    const originalEntry = createEntry('authors', 'a');
    const savingEntry = rename('authors', 'b', originalEntry);

    setEntries([originalEntry]);

    expect(getRelocations({ collection, originalEntry, savingEntry })).toEqual([
      { id: originalEntry.id, before: originalEntry, after: savingEntry },
    ]);
  });

  test('includes the entries referring to the renamed one', () => {
    const collection = /** @type {any} */ (getCollection('authors'));
    const originalEntry = createEntry('authors', 'a');
    const referrer = createEntry('posts', 'p', { author: 'a' });
    const other = createEntry('posts', 'q', { author: 'z' });

    setEntries([originalEntry, referrer, other]);

    const relocations = getRelocations({
      collection,
      originalEntry,
      savingEntry: rename('authors', 'b', originalEntry),
    });

    expect(relocations.map(({ id }) => id)).toEqual([originalEntry.id, referrer.id]);
    expect(relocations[1].before).toBe(referrer);
    expect(relocations[1].after.locales._default.content.author).toBe('b');
  });

  test('moves the entries below a nested one, with their references', () => {
    const collection = /** @type {any} */ (getCollection('docs'));
    const originalEntry = createEntry('docs', 'a/_index');
    const child = createEntry('docs', 'a/b/_index', { next: 'a' });
    const plain = createEntry('docs', 'a/c/_index');
    const referrer = createEntry('docs', 'z/_index', { next: 'a' });

    setEntries([originalEntry, child, plain, referrer]);

    const relocations = getRelocations({
      collection,
      originalEntry,
      savingEntry: rename('docs', 'x/_index', originalEntry),
    });

    expect(summarize(relocations)).toEqual([
      [originalEntry.id, 'content/docs/x/_index.md'],
      [child.id, 'content/docs/x/b/_index.md'],
      [plain.id, 'content/docs/x/c/_index.md'],
      [referrer.id, 'content/docs/z/_index.md'],
    ]);
    expect(relocations[1].after.locales._default.content.next).toBe('x');
  });

  test('leaves out an entry below none of whose files moves', () => {
    const collection = /** @type {any} */ (getCollection('docs'));
    const originalEntry = createEntry('docs', 'a/_index');
    const child = createEntry('docs', 'a/b/_index');

    child.locales._default.path = 'elsewhere/b.md';
    setEntries([originalEntry, child]);

    const relocations = getRelocations({
      collection,
      originalEntry,
      savingEntry: rename('docs', 'x/_index', originalEntry),
    });

    expect(relocations.map(({ id }) => id)).toEqual([originalEntry.id]);
  });
});

describe('getBranchRelocations()', () => {
  test('gives the moves from the published places, then from the branch ones', () => {
    const collection = /** @type {any} */ (getCollection('docs'));
    const publishedEntry = createEntry('docs', 'a/_index');
    const branchEntry = rename('docs', 'b/_index', publishedEntry);
    const savingEntry = rename('docs', 'c/_index', publishedEntry);
    const child = createEntry('docs', 'a/x/_index');

    setEntries([publishedEntry, child]);

    const relocations = getBranchRelocations({
      collection,
      publishedEntry,
      branchEntry,
      savingEntry,
    });

    expect(
      relocations.map(({ before, after }) => [
        before.locales._default.path,
        after.locales._default.path,
      ]),
    ).toEqual([
      ['content/docs/a/_index.md', 'content/docs/c/_index.md'],
      ['content/docs/a/x/_index.md', 'content/docs/c/x/_index.md'],
      ['content/docs/b/_index.md', 'content/docs/c/_index.md'],
      ['content/docs/b/x/_index.md', 'content/docs/c/x/_index.md'],
    ]);
  });

  test('takes an entry only the branch version moves back to where it is', () => {
    const collection = /** @type {any} */ (getCollection('docs'));
    const publishedEntry = createEntry('docs', 'a/_index');
    const branchEntry = rename('docs', 'b/_index', publishedEntry);
    const child = createEntry('docs', 'a/x/_index');

    setEntries([publishedEntry, child]);

    const relocations = getBranchRelocations({
      collection,
      publishedEntry,
      branchEntry,
      savingEntry: publishedEntry,
    });

    expect(relocations.at(-1)?.before.locales._default.path).toBe('content/docs/b/x/_index.md');
    expect(relocations.at(-1)?.after).toBe(child);
  });
});
