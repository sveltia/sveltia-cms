// @vitest-environment happy-dom
/* eslint-disable no-script-url -- A link must never become a script */
import { beforeAll, beforeEach, describe, expect, test } from 'vitest';

import {
  getLinkContexts,
  getLinkKey,
  getNewPagePath,
  getPageChanges,
} from '$lib/services/contents/entry/links/page-paths';
import { initTestConfig, setEntries } from '$lib/test/config';

const FIELDS = [
  { name: 'title', i18n: true },
  { name: 'permalink', required: false, i18n: true },
  { name: 'body', widget: 'markdown', required: false, i18n: true },
];

const BASE_CONFIG = {
  media_folder: 'static/uploads',
  i18n: { structure: 'multiple_files', locales: ['en', 'fr', 'de'] },
  collections: [
    { name: 'posts', folder: 'content/posts', fields: FIELDS, preview_path: '/blog/{{slug}}/' },
    {
      name: 'pages',
      folder: 'content/pages',
      fields: FIELDS,
      link_path: '/p/{{slug}}',
      preview_path: '/pages/{{slug}}',
    },
    {
      name: 'random',
      folder: 'content/random',
      fields: FIELDS,
      link_path: '/{{uuid}}/{{slug}}',
      preview_path: "{{fields.permalink | default('{{uuid_short}}')}}/{{slug}}",
    },
    {
      name: 'docs',
      folder: 'content/docs',
      fields: FIELDS,
      preview_path: '/docs/{{slug}}',
      index_file: { fields: FIELDS },
    },
    // Another collection with the same URLs as posts
    { name: 'news', folder: 'content/news', fields: FIELDS, preview_path: '/blog/{{slug}}' },
    { name: 'raw', folder: 'content/raw', fields: FIELDS, link_path: '{{fields.permalink}}' },
    { name: 'silent', folder: 'content/silent', fields: FIELDS },
    {
      name: 'filtered',
      folder: 'content/filtered',
      fields: FIELDS,
      filter: { field: 'title', value: 'shown' },
      preview_path: '/filtered/{{slug}}',
    },
    {
      name: 'site',
      files: [
        {
          name: 'about',
          file: 'data/about.md',
          fields: FIELDS,
          preview_path: '/about/{{fields.permalink}}',
        },
      ],
    },
    {
      name: 'products',
      folder: 'content/products',
      fields: FIELDS,
      preview_path: '/products/{{slug}}',
      companion_files: [{ name: 'spec', path: '{{slug}}.spec', fields: FIELDS }],
    },
  ],
};

/** @type {any} */
const CONFIG = {
  ...BASE_CONFIG,
  // File collections and companion files are left in a single locale
  collections: BASE_CONFIG.collections.map((collection) =>
    collection.files || collection.companion_files ? collection : { ...collection, i18n: true },
  ),
};

/**
 * Create an entry with a file in each of the given locales.
 * @param {string} collectionName Collection name.
 * @param {string} slug Slug.
 * @param {string[]} [locales] Locales.
 * @param {Record<string, any>} [content] Content.
 * @returns {any} Entry.
 */
const createEntry = (collectionName, slug, locales = ['en'], content = {}) => ({
  id: `${collectionName}/${slug}`,
  slug,
  subPath: slug,
  locales: Object.fromEntries(
    locales.map((locale) => [
      locale,
      {
        slug,
        path: `content/${collectionName}/${slug}.${locale}.md`,
        content: { title: slug, ...content },
      },
    ]),
  ),
});

/**
 * Create a copy of an entry with another slug or content.
 * @param {any} entry Entry.
 * @param {Record<string, any>} changes Changes to each locale, or to `all` of them.
 * @returns {any} Entry.
 */
const change = (entry, changes) => ({
  ...entry,
  locales: Object.fromEntries(
    Object.entries(entry.locales).map(([locale, localized]) => {
      const { slug, content } = changes[locale] ?? changes.all ?? {};

      return [
        locale,
        {
          ...localized,
          slug: slug ?? localized.slug,
          content: { ...localized.content, ...content },
        },
      ];
    }),
  ),
});

/**
 * Get the changes for an entry renamed in every locale.
 * @param {any} entry Entry.
 * @param {string} slug New slug.
 * @returns {ReturnType<typeof getPageChanges>} Changes.
 */
const rename = (entry, slug) =>
  getPageChanges([{ id: entry.id, before: entry, after: change(entry, { all: { slug } }) }]);

/**
 * Get the changes for an entry whose `permalink` value is changed.
 * @param {string} from Old value.
 * @param {string} to New value.
 * @returns {ReturnType<typeof getPageChanges>} Changes.
 */
const relink = (from, to) => {
  const entry = createEntry('raw', 'a', ['en'], { permalink: from });
  const after = change(entry, { all: { content: { permalink: to } } });

  return getPageChanges([{ id: entry.id, before: entry, after }]);
};

beforeAll(() => {
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
});

beforeEach(async () => {
  await initTestConfig(CONFIG);
  setEntries([]);
});

describe('getLinkKey()', () => {
  test.each([
    ['/a/b', '/a/b'],
    ['/a/b/', '/a/b'],
    ['/a/b///', '/a/b'],
    ['/a%20b', '/a b'],
    ['/%E3%81%82', '/あ'],
    ['/100%', '/100%'],
    ['/ a / b ', '/a/b'],
    ['/', '/'],
    ['', ''],
  ])('%j', (url, key) => {
    expect(getLinkKey(url)).toBe(key);
  });
});

describe('getLinkContexts()', () => {
  test('gives the collections an entry belongs to, without those filtering it out', () => {
    const shown = createEntry('filtered', 'a', ['en'], { title: 'shown' });
    const hidden = createEntry('filtered', 'b', ['en'], { title: 'other' });

    expect(getLinkContexts(shown).map(({ collection }) => collection.name)).toEqual(['filtered']);
    expect(getLinkContexts(hidden)).toEqual([]);
  });
});

describe('getPageChanges()', () => {
  test('finds nothing when no URL changes', () => {
    expect(rename(createEntry('posts', 'a'), 'a').size).toBe(0);
    expect(getPageChanges([]).size).toBe(0);
  });

  test('finds the new URL in each locale', () => {
    const entry = createEntry('posts', 'a', ['en', 'fr']);
    const changes = rename(entry, 'b');

    expect([...changes.keys()]).toEqual(['/blog/a']);
    expect(changes.get('/blog/a')).toEqual({
      id: entry.id,
      displayLocale: 'en',
      paths: new Map([
        ['en', '/blog/b/'],
        ['fr', '/blog/b/'],
      ]),
    });
  });

  test('takes both the `link_path` and the `preview_path` option', () => {
    const changes = rename(createEntry('pages', 'a'), 'b');

    expect([...changes.keys()]).toEqual(['/p/a', '/pages/a']);
  });

  test.each(['random', 'silent'])('finds nothing in the %s collection', (name) => {
    expect(rename(createEntry(name, 'a'), 'b').size).toBe(0);
  });

  test('finds a change of a collection file', () => {
    const entry = {
      id: 'about',
      slug: 'about',
      subPath: 'about',
      locales: {
        _default: { slug: 'about', path: 'data/about.md', content: { permalink: 'x' } },
      },
    };

    const after = change(entry, { all: { content: { permalink: 'y' } } });
    const changes = getPageChanges([{ id: entry.id, before: entry, after }]);

    expect([...(changes.get('/about/x')?.paths ?? [])]).toEqual([['_default', '/about/y']]);
  });

  test('leaves the index file, whose path is fixed, and a companion file alone', () => {
    expect(rename(createEntry('docs', '_index'), 'b').size).toBe(0);
    expect(rename(createEntry('docs', 'a'), 'b').size).toBe(1);

    const companion = createEntry('products', 'a');

    companion.locales = { _default: { ...companion.locales.en } };
    companion.locales._default.path = 'content/products/a.spec.md';

    expect(rename(companion, 'b').size).toBe(0);
  });

  test('keeps the old URL of a locale the new version doesn’t have', () => {
    const entry = createEntry('posts', 'a', ['en', 'fr']);
    const after = change(entry, { all: { slug: 'b' } });

    delete after.locales.fr;

    const changes = getPageChanges([{ id: entry.id, before: entry, after }]);

    expect(changes.get('/blog/a')?.paths.get('fr')).toBe('/blog/a/');
  });

  test('takes the display locale of an entry without the default locale', () => {
    const changes = rename(createEntry('posts', 'a', ['fr', 'de']), 'b');

    expect(changes.get('/blog/a')?.displayLocale).toBe('fr');
  });

  test('takes the first version of a locale when an entry is relocated twice', () => {
    const entry = createEntry('posts', 'a');

    const changes = getPageChanges([
      { id: entry.id, before: entry, after: change(entry, { all: { slug: 'b' } }) },
      { id: entry.id, before: entry, after: change(entry, { all: { slug: 'c' } }) },
    ]);

    expect(changes.get('/blog/a')?.paths.get('en')).toBe('/blog/b/');
  });

  test.each([
    ['a javascript: URL', '/ok', 'javascript:alert(1)'],
    ['another site', '/ok', 'https://evil.example/x'],
    ['a protocol-relative URL', '/ok', '//evil.example/x'],
    ['an invalid URL', '/ok', 'http://['],
    ['an empty path', '/ok', ''],
    ['a backslash before another host', '/ok', '//site.invalid\\@evil.example/login'],
    ['a backslash', '/ok', '/a\\b'],
    ['a control character', '/ok', '/a\tb'],
    ['a new double slash', '/ok', '//site.invalid/x'],
    ['a scheme without slashes', '/ok', 'https:evil.example/x'],
    ['a new host', '/ok', 'https://evil/x'],
    ['a new protocol-relative host', '/ok', '//evil'],
    ['a protocol-relative host after a space', '/ok', ' //evil'],
    ['three slashes', '/ok', '///evil'],
    ['a new script', '/ok', 'javascript:x'],
    ['another host of a full URL', 'https://site/a', 'https://evil/a'],
    ['another scheme', 'https://site/a', 'http://site/a'],
    ['a full URL, even on the same site', 'https://site/', 'https://site/y'],
    ['an old full URL', 'https://site/a', '/b'],
    ['a protocol-relative path that stays one', '//a.example/x', '//a.example/y'],
    ['an old protocol-relative path', ' //a.example/x', '/b'],
    ['an old backslash', '/a\\b', '/c'],
    ['an old control character', '/a\tb', '/c'],
    ['a script replacing another one', 'javascript:void(0)', 'javascript:x'],
    ['an email link', 'mailto:a@site.example', 'mailto:b@site.example'],
  ])('refuses %s', (_name, from, to) => {
    expect(relink(from, to).size).toBe(0);
  });

  test('allows a relative path', () => {
    expect(getNewPagePath(relink('a/x', 'a/y'), 'a/x', 'en')).toBe('a/y');
  });

  test.each(['', '#top'])('ignores a path that is %j, as it leads to the current page', (path) => {
    expect(relink(path, '/b').has('')).toBe(false);
  });
});

describe('getNewPagePath()', () => {
  /**
   * Build the change of a page at `/x`.
   * @param {[string, string][]} paths New path in each locale.
   * @returns {any} Changes.
   */
  const createChanges = (paths) =>
    new Map([['/x', { id: 'a', displayLocale: 'en', paths: new Map(paths) }]]);

  test('matches an encoded or plain URL, with or without a trailing slash', () => {
    const changes = rename(createEntry('posts', 'あ'), 'い');

    ['/blog/あ', '/blog/あ/', '/blog/%E3%81%82', '/blog/%e3%81%82/'].forEach((url) => {
      expect(getNewPagePath(changes, url, 'en')).toBe('/blog/い/');
    });
    expect(getNewPagePath(changes, '/blog/う', 'en')).toBeUndefined();
  });

  test('takes the URL of the content locale, then of the display locale', () => {
    const entry = createEntry('posts', 'a', ['en', 'fr']);
    const after = change(entry, { en: { slug: 'b' }, fr: { slug: 'c' } });
    const changes = getPageChanges([{ id: entry.id, before: entry, after }]);

    expect(getNewPagePath(changes, '/blog/a', 'en')).toBe('/blog/b/');
    expect(getNewPagePath(changes, '/blog/a', 'fr')).toBe('/blog/c/');
    expect(getNewPagePath(changes, '/blog/a', 'de')).toBe('/blog/b/');
  });

  test('takes the sole URL when neither locale has one', () => {
    const changes = createChanges([
      ['fr', '/y'],
      ['de', '/y'],
    ]);

    expect(getNewPagePath(changes, '/x', 'ja')).toBe('/y');
  });

  test('doesn’t guess between several URLs', () => {
    const changes = createChanges([
      ['fr', '/y'],
      ['de', '/z'],
    ]);

    expect(getNewPagePath(changes, '/x', 'ja')).toBeUndefined();
  });

  test('leaves a URL that is the same in the locale of the content', () => {
    const entry = createEntry('posts', 'a', ['en', 'fr']);
    const after = change(entry, { fr: { slug: 'b' } });
    const changes = getPageChanges([{ id: entry.id, before: entry, after }]);

    expect(getNewPagePath(changes, '/blog/a', 'en')).toBeUndefined();
    expect(getNewPagePath(changes, '/blog/a', 'fr')).toBe('/blog/b/');
  });

  test('leaves a URL another page has as well', () => {
    const post = createEntry('posts', 'a');

    setEntries([post, createEntry('news', 'a'), createEntry('random', 'r')]);

    expect(getNewPagePath(rename(post, 'b'), '/blog/a', 'en')).toBeUndefined();
  });

  test('rewrites a URL only the renamed page has', () => {
    const post = createEntry('posts', 'a');

    setEntries([post, createEntry('posts', 'z', ['fr']), createEntry('raw', 'r')]);

    expect(getNewPagePath(rename(post, 'b'), '/blog/a', 'en')).toBe('/blog/b/');
  });

  test('swaps two URLs without chaining them', () => {
    const one = createEntry('posts', 'a');
    const two = createEntry('posts', 'b');

    setEntries([one, two]);

    const changes = getPageChanges([
      { id: one.id, before: one, after: change(one, { all: { slug: 'b' } }) },
      { id: two.id, before: two, after: change(two, { all: { slug: 'a' } }) },
    ]);

    expect(getNewPagePath(changes, '/blog/a', 'en')).toBe('/blog/b/');
    expect(getNewPagePath(changes, '/blog/b', 'en')).toBe('/blog/a/');
  });
});
