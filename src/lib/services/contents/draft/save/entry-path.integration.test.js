// @vitest-environment happy-dom
// @ts-nocheck
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getCollection } from '$lib/services/contents/collection';
import { nestedFilterPath } from '$lib/services/contents/collection/nested';
import { buildDraft } from '$lib/services/contents/draft/create';
import {
  createEntryPath,
  getDraftEntryLocation,
  getMoveDestination,
} from '$lib/services/contents/draft/save/entry-path';
import { getSlugs } from '$lib/services/contents/draft/slugs';
import { toggleLocale } from '$lib/services/contents/draft/update/locale';
import { initTestConfig } from '$lib/test/config';

/**
 * Load a collection storing its entries with the `{{year}}/{{slug}}` path and no date field, so the
 * year comes from the time of the save, in the given i18n structure.
 * @param {string} structure I18n structure.
 * @returns {Promise<any>} Collection.
 */
const loadCollection = async (structure) => {
  // The configuration is only loaded in a secure context
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });

  await initTestConfig({
    i18n: { structure, locales: ['en', 'fr'] },
    collections: [
      {
        name: 'posts',
        folder: 'content/posts',
        i18n: true,
        path: '{{year}}/{{slug}}',
        fields: [{ name: 'title', widget: 'string', i18n: true }],
      },
    ],
  });

  return getCollection('posts');
};

/**
 * Load a collection with nested entries that each own a folder.
 * @param {string} path The `path` option.
 * @param {number} [depth] The `nested.depth` option.
 * @returns {Promise<any>} Collection.
 */
const loadNestedCollection = async (path, depth = 100) => {
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });

  await initTestConfig({
    collections: [
      {
        name: 'posts',
        folder: 'content/posts',
        path,
        nested: { depth },
        meta: { path: { index_file: 'index' } },
        fields: [
          { name: 'title', widget: 'string' },
          { name: 'date', widget: 'datetime', format: 'YYYY-MM-DD', time_format: false },
        ],
      },
    ],
  });

  return getCollection('posts');
};

/**
 * Get the path a new entry dated 2077-07-03 is saved with while browsing the given folder.
 * @param {any} collection Collection.
 * @param {string} browsedPath Browsed folder.
 * @returns {string} Path.
 */
const getNewEntryPath = (collection, browsedPath) => {
  nestedFilterPath.current = browsedPath;

  const draft = buildDraft({ collection });

  nestedFilterPath.current = '';
  draft.currentValues._default.title = 'Hello';
  draft.currentValues._default.date = '2077-07-03';

  return getDraftEntryLocation(draft, '_default').path;
};

/**
 * Get the path an existing entry is saved with after being moved to the given folder.
 * @param {any} collection Collection.
 * @param {string} ownPath The entry’s own folder.
 * @param {string} dirPath Picked folder.
 * @returns {string} Path.
 */
const getMovedEntryPath = (collection, ownPath, dirPath) => {
  const slug = `${ownPath}/index`;
  const ownFolderName = ownPath.split('/').at(-1);

  const draft = buildDraft({
    collection,
    originalEntry: {
      id: `posts/${slug}`,
      slug,
      subPath: slug,
      locales: {
        _default: { slug, path: `content/posts/${slug}.md`, content: { title: 'Hello' } },
      },
    },
  });

  draft.currentPath = `${getMoveDestination({ draft, dirPath, ownFolderName })}/${ownFolderName}`;

  return getDraftEntryLocation(draft, '_default').path;
};

/**
 * Get the path of each locale’s file, as the save would.
 * @param {any} draft Entry draft.
 * @returns {Record<string, string>} Paths keyed by locale.
 */
const getPaths = (draft) => {
  const { defaultLocaleSlug, localizedSlugs } = getSlugs({ draft });

  return Object.fromEntries(
    ['en', 'fr'].map((locale) => [
      locale,
      createEntryPath({ draft, locale, slug: localizedSlugs?.[locale] ?? defaultLocaleSlug }),
    ]),
  );
};

describe('contents/draft/save/entry-path (integration)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-05-01T00:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should save a locale enabled later alongside the entry’s file with `multiple_files`', async () => {
    const collection = await loadCollection('multiple_files');

    const draft = buildDraft({
      collection,
      originalEntry: {
        id: 'posts/2023/hello',
        slug: 'hello',
        subPath: '2023/hello',
        locales: {
          en: { slug: 'hello', path: 'content/posts/2023/hello.en.md', content: { title: 'Hi' } },
        },
      },
    });

    toggleLocale({ draft, locale: 'fr' });

    expect(getPaths(draft)).toEqual({
      en: 'content/posts/2023/hello.en.md',
      fr: 'content/posts/2023/hello.fr.md',
    });
  });

  it('should save a locale enabled later alongside the entry’s file with `multiple_folders`', async () => {
    const collection = await loadCollection('multiple_folders');

    const draft = buildDraft({
      collection,
      originalEntry: {
        id: 'posts/2023/hello',
        slug: 'hello',
        subPath: '2023/hello',
        locales: {
          en: { slug: 'hello', path: 'content/posts/en/2023/hello.md', content: { title: 'Hi' } },
        },
      },
    });

    toggleLocale({ draft, locale: 'fr' });

    expect(getPaths(draft)).toEqual({
      en: 'content/posts/en/2023/hello.md',
      fr: 'content/posts/fr/2023/hello.md',
    });
  });

  it('should fill the template for a new entry', async () => {
    const collection = await loadCollection('multiple_files');
    const draft = buildDraft({ collection });

    draft.currentValues.en.title = 'Hello';
    toggleLocale({ draft, locale: 'fr' });

    expect(getPaths(draft)).toEqual({
      en: 'content/posts/2026/hello.en.md',
      fr: 'content/posts/2026/hello.fr.md',
    });
  });

  it('should lay out a new entry in a nested collection with its `path` option', async () => {
    const collection = await loadNestedCollection('{{year}}-{{month}}-{{day}}-{{slug}}/index');
    const path = getNewEntryPath(collection, '2077');

    expect(path).toBe('content/posts/2077/2077-07-03-hello/index.md');
    expect(path).toMatch(collection._file.fullPathRegEx);
  });

  it('should not add the browsed folder of a new entry twice', async () => {
    const collection = await loadNestedCollection('{{year}}/{{slug}}/index');
    const path = getNewEntryPath(collection, '2077');

    expect(path).toBe('content/posts/2077/hello/index.md');
    expect(path).toMatch(collection._file.fullPathRegEx);
  });

  it('should keep a new entry within the depth of its collection', async () => {
    const collection = await loadNestedCollection('{{year}}/{{slug}}/index', 3);
    const path = getNewEntryPath(collection, 'docs');

    expect(path).toBe('content/posts/2077/hello/index.md');
    expect(path).toMatch(collection._file.fullPathRegEx);
  });

  it('should keep a moved entry in its collection', async () => {
    const collection = await loadNestedCollection('{{year}}/{{slug}}/index');
    const path = getMovedEntryPath(collection, '2077/hello', '');

    expect(path).toBe('content/posts/2077/hello/index.md');
    expect(path).toMatch(collection._file.fullPathRegEx);
  });

  it('should keep an entry moved out of a fixed folder in its collection', async () => {
    const collection = await loadNestedCollection('blog/{{slug}}/index');
    const path = getMovedEntryPath(collection, 'blog/hello', 'docs');

    expect(path).toBe('content/posts/docs/blog/hello/index.md');
    expect(path).toMatch(collection._file.fullPathRegEx);
  });
});
