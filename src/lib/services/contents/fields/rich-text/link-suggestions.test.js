// @vitest-environment happy-dom
import { beforeEach, describe, expect, test } from 'vitest';

import { cmsConfig } from '$lib/services/config';
import { allEntries } from '$lib/services/contents';
import {
  getLinkSuggestions,
  hasLinkablePages,
  MAX_LINK_SUGGESTIONS,
} from '$lib/services/contents/fields/rich-text/link-suggestions';
import { createMockEntry, initTestConfig, setEntries } from '$lib/test/config';

/**
 * @import { Entry } from '$lib/types/private';
 * @import { Collection, Field } from '$lib/types/public';
 */

/** @type {Field[]} */
const fields = [{ name: 'title', widget: 'string' }];

/**
 * Build a page entry.
 * @param {string} slug Slug.
 * @param {string} title Title.
 * @param {Record<string, any>} [content] Other content.
 * @returns {Entry} Entry.
 */
const createPage = (slug, title, content = {}) =>
  createMockEntry({ slug, folder: 'content/pages', content: { _default: { title, ...content } } });

/**
 * Get the suggestions as text.
 * @param {string} [query] What the user has typed.
 * @param {string} [locale] Locale being edited.
 * @returns {string[]} Labels and URLs.
 */
const suggest = (query = '', locale = '_default') =>
  getLinkSuggestions({ query, locale }).map(({ label, url }) => `${label} ${url}`);

/**
 * Get the suggestions of file paths as text.
 * @param {string} sourcePath Path of the file being edited.
 * @param {string} [query] What the user has typed.
 * @param {string} [locale] Locale being edited.
 * @returns {string[]} Labels and URLs.
 */
const suggestFiles = (sourcePath, query = '', locale = '_default') =>
  getLinkSuggestions({ query, locale, format: 'file', sourcePath }).map(
    ({ label, url }) => `${label} ${url}`,
  );

describe('hasLinkablePages()', () => {
  /** @type {Collection} */
  const posts = { name: 'posts', folder: 'content/posts', fields };
  const file = { name: 'about', file: 'about.yml', fields };
  const backend = /** @type {any} */ ({ name: 'test-repo' });

  test('is false without the `preview_path` option', () => {
    expect(hasLinkablePages(undefined)).toBe(false);
    expect(
      hasLinkablePages({
        backend,
        collections: [posts, { name: 'pages', files: [file] }],
        singletons: [file, { divider: true }],
      }),
    ).toBe(false);
  });

  test('finds the option of a collection, collection file or singleton', () => {
    const linkablePosts = { ...posts, preview_path: 'posts/{{slug}}' };
    const linkableFile = { ...file, preview_path: 'about' };

    // The `link_path` option is enough
    expect(
      hasLinkablePages({ backend, collections: [{ ...posts, link_path: 'posts/{{slug}}' }] }),
    ).toBe(true);
    expect(
      hasLinkablePages({
        backend,
        collections: [posts],
        singletons: [{ ...file, link_path: 'about' }],
      }),
    ).toBe(true);

    expect(hasLinkablePages({ backend, collections: [linkablePosts] })).toBe(true);
    expect(
      hasLinkablePages({ backend, collections: [{ name: 'pages', files: [linkableFile] }] }),
    ).toBe(true);
    expect(hasLinkablePages({ backend, collections: [posts], singletons: [linkableFile] })).toBe(
      true,
    );
    // The editor can’t see a hidden collection
    expect(hasLinkablePages({ backend, collections: [{ ...linkablePosts, hide: true }] })).toBe(
      false,
    );
  });
});

describe('getLinkSuggestions()', () => {
  beforeEach(async () => {
    // The configuration is only loaded in a secure context
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    setEntries([]);
    await initTestConfig({
      collections: [
        {
          name: 'pages',
          folder: 'content/pages',
          preview_path: 'about-us/{{slug}}',
          summary: '{{title}} ({{slug}})',
          fields,
        },
        { name: 'authors', folder: 'content/authors', fields },
        {
          name: 'secrets',
          folder: 'content/secrets',
          hide: true,
          preview_path: 'secrets/{{slug}}',
          fields,
        },
      ],
    });
  });

  test('lists the entries in the collections with the `preview_path` option by title', () => {
    setEntries([
      createPage('what-we-do', 'What We Do'),
      createPage('our-history', 'Our **History**'),
      createMockEntry({ slug: 'alice', folder: 'content/authors' }),
      createMockEntry({ slug: 'plan', folder: 'content/secrets' }),
    ]);

    // With a leading slash, and without the formatting and the summary template
    expect(suggest()).toEqual([
      'Our History /about-us/our-history',
      'What We Do /about-us/what-we-do',
    ]);
  });

  test('matches the title and path, with the closest titles first', () => {
    setEntries([
      createPage('community', 'Community'),
      createPage('history', 'A Short History of Café'),
      createPage('history-museum', 'Museum'),
      createPage('timeline', 'History in Dates'),
    ]);

    expect(suggest('HISTORY')).toEqual([
      'History in Dates /about-us/timeline',
      'A Short History of Café /about-us/history',
      'Museum /about-us/history-museum',
    ]);
    expect(suggest('cafe history')).toEqual(['A Short History of Café /about-us/history']);
    expect(suggest('/about-us/com')).toEqual(['Community /about-us/community']);
    expect(suggest('https://example.com/')).toEqual([]);
  });

  test('limits the number of suggestions', () => {
    setEntries(Array.from({ length: 60 }, (_, i) => createPage(`page-${i}`, `Page ${i}`)));

    expect(suggest()).toHaveLength(MAX_LINK_SUGGESTIONS);
    expect(suggest()[10]).toBe('Page 10 /about-us/page-10');
    expect(suggest('59')).toEqual(['Page 59 /about-us/page-59']);
  });

  test('follows the changes of the entries', () => {
    setEntries([createPage('a', 'A')]);
    expect(suggest()).toEqual(['A /about-us/a']);
    setEntries([...allEntries.current, createPage('b', 'B')]);
    expect(suggest()).toEqual(['A /about-us/a', 'B /about-us/b']);
  });

  test('leaves out an entry whose path can’t be filled, and encodes a space', async () => {
    await initTestConfig({
      collections: [
        {
          name: 'pages',
          folder: 'content/pages',
          preview_path: '{{fields.section}}/{{slug}}',
          fields: [...fields, { name: 'section', widget: 'string' }],
        },
      ],
    });
    setEntries([createPage('a', 'A', { section: 'our team' }), createPage('b', 'B')]);

    expect(suggest()).toEqual(['A /our%20team/a']);
  });

  test('lists an entry in two collections with the same path once', async () => {
    const collection = { folder: 'content/pages', preview_path: '{{slug}}', fields };

    await initTestConfig({
      collections: [
        { name: 'pages', ...collection },
        { name: 'all-pages', ...collection },
      ],
    });
    setEntries([createPage('a', 'A')]);

    expect(suggest()).toEqual(['A /a']);
  });

  test('lists the files of a file collection and singletons by label', async () => {
    await initTestConfig({
      collections: [
        {
          name: 'pages',
          files: [
            { name: 'home', label: 'Home', file: 'content/home.md', preview_path: '/', fields },
            { name: 'legal', label: 'Legal', file: 'content/legal.md', fields },
          ],
        },
      ],
      singletons: [
        { name: 'contact', label: 'Contact', file: 'contact.md', preview_path: 'contact', fields },
      ],
    });
    setEntries(
      ['content/home.md', 'content/legal.md', 'contact.md'].map((path) => ({
        ...createMockEntry({ slug: path }),
        locales: { _default: { slug: path, path, content: { title: 'Welcome!' } } },
      })),
    );

    expect(cmsConfig.current?.singletons).toHaveLength(1);
    expect(suggest()).toEqual(['Contact /contact', 'Home /']);
  });

  test('links to the page in the locale being edited, or else the default locale', async () => {
    await initTestConfig({
      i18n: { structure: 'multiple_folders', locales: ['en', 'fr'], default_locale: 'en' },
      collections: [
        {
          name: 'pages',
          folder: 'content/pages',
          i18n: true,
          preview_path: '{{locale}}/{{slug}}',
          fields: [{ name: 'title', widget: 'string', i18n: true }],
        },
      ],
    });

    /**
     * Build a localized entry.
     * @param {string} slug Slug.
     * @param {Record<string, string>} titles Titles by locale.
     * @returns {Entry} Entry.
     */
    const createLocalizedPage = (slug, titles) => ({
      ...createMockEntry({ slug }),
      locales: Object.fromEntries(
        Object.entries(titles).map(([locale, title]) => [
          locale,
          { slug, path: `content/pages/${locale}/${slug}.md`, content: { title } },
        ]),
      ),
    });

    setEntries([
      createLocalizedPage('about', { en: 'About', fr: 'À propos' }),
      createLocalizedPage('news', { en: 'News' }),
    ]);

    expect(suggest('', 'en')).toEqual(['About /en/about', 'News /en/news']);
    expect(suggest('', 'fr')).toEqual(['À propos /fr/about', 'News /en/news']);
  });

  test('uses the title in the default locale if it isn’t translated', async () => {
    await initTestConfig({
      i18n: { structure: 'single_file', locales: ['en', 'fr'], default_locale: 'en' },
      collections: [
        {
          name: 'pages',
          folder: 'content/pages',
          i18n: true,
          preview_path: '{{locale}}/{{slug}}',
          fields: [...fields, { name: 'body', widget: 'richtext', i18n: true }],
        },
      ],
    });
    setEntries([
      createMockEntry({
        slug: 'acme',
        folder: 'content/pages',
        content: { en: { title: 'ACME Inc.', body: 'Hello' }, fr: { body: 'Bonjour' } },
      }),
    ]);

    expect(suggest('', 'fr')).toEqual(['ACME Inc. /fr/acme']);
  });

  test('uses the heading of a translation if there is no title at all', async () => {
    await initTestConfig({
      i18n: { structure: 'single_file', locales: ['en', 'fr'], default_locale: 'en' },
      collections: [
        {
          name: 'pages',
          folder: 'content/pages',
          i18n: true,
          preview_path: '{{locale}}/{{slug}}',
          fields: [{ name: 'body', widget: 'richtext', i18n: true }],
        },
      ],
    });
    setEntries([
      createMockEntry({
        slug: 'history',
        folder: 'content/pages',
        content: { en: { body: '# Our History' }, fr: { body: '# Notre histoire' } },
      }),
    ]);

    expect(suggest('', 'fr')).toEqual(['Notre histoire /fr/history']);
  });

  test('links to the files relative to the file being edited with the `file` format', () => {
    setEntries([createPage('our-history', 'Our History'), createPage('a', 'A')]);

    expect(suggestFiles('content/posts/hello.md')).toEqual([
      'A ../pages/a.md',
      'Our History ../pages/our-history.md',
    ]);
    expect(suggestFiles('content/pages/hello.md', 'history')).toEqual([
      'Our History ./our-history.md',
    ]);
    // The `url` format is unaffected
    expect(suggest('history')).toEqual(['Our History /about-us/our-history']);
  });

  test('matches the file path with the `file` format', () => {
    setEntries([createPage('a', 'A')]);

    expect(suggestFiles('content/posts/b.md', 'content/pages')).toEqual(['A ../pages/a.md']);
    expect(suggestFiles('content/posts/b.md', 'about-us')).toEqual(['A ../pages/a.md']);
    expect(suggest('content/pages')).toEqual([]);
  });

  test('encodes the characters Markdown doesn’t take in a file path', async () => {
    await initTestConfig({
      collections: [{ name: 'pages', folder: 'content/pages', preview_path: '{{slug}}', fields }],
    });
    setEntries([createPage('a (b)', 'A')]);

    expect(suggestFiles('content/pages/c.md')).toEqual(['A ./a%20%28b%29.md']);
  });

  test('links to a page whose path can’t be filled with the `file` format', async () => {
    await initTestConfig({
      collections: [
        {
          name: 'pages',
          folder: 'content/pages',
          preview_path: '{{fields.section}}/{{slug}}',
          fields: [...fields, { name: 'section', widget: 'string' }],
        },
      ],
    });
    setEntries([createPage('a', 'A')]);

    expect(suggest()).toEqual([]);
    expect(suggestFiles('content/pages/b.md')).toEqual(['A ./a.md']);
  });

  test('uses the path on the site for a data file with the `file` format', async () => {
    await initTestConfig({
      collections: [
        {
          name: 'pages',
          folder: 'content/pages',
          extension: 'yml',
          preview_path: '{{slug}}',
          fields,
        },
      ],
    });
    setEntries([
      {
        ...createMockEntry({ slug: 'a' }),
        locales: {
          _default: { slug: 'a', path: 'content/pages/a.yml', content: { title: 'A' } },
        },
      },
    ]);

    expect(suggestFiles('content/pages/b.md')).toEqual(['A /a']);
  });

  test('uses the paths on the site in a data file or without a source path', () => {
    setEntries([createPage('a', 'A')]);

    expect(suggestFiles('data/home.yml')).toEqual(['A /about-us/a']);
    expect(suggestFiles('')).toEqual(['A /about-us/a']);
  });

  test('leaves out entries without the `preview_path` option with the `file` format', () => {
    setEntries([createMockEntry({ slug: 'alice', folder: 'content/authors' })]);

    expect(suggestFiles('content/pages/b.md')).toEqual([]);
  });

  test('links to the file in the locale being edited', async () => {
    await initTestConfig({
      i18n: { structure: 'multiple_folders', locales: ['en', 'fr'], default_locale: 'en' },
      collections: [
        {
          name: 'pages',
          folder: 'content/pages',
          i18n: true,
          preview_path: '{{locale}}/{{slug}}',
          fields: [{ name: 'title', widget: 'string', i18n: true }],
        },
      ],
    });
    setEntries([
      {
        ...createMockEntry({ slug: 'about' }),
        locales: Object.fromEntries(
          ['en', 'fr'].map((locale) => [
            locale,
            { slug: 'about', path: `content/pages/${locale}/about.md`, content: { title: 'A' } },
          ]),
        ),
      },
    ]);

    expect(suggestFiles('content/pages/fr/b.md', '', 'fr')).toEqual(['A ./about.md']);
  });
});

describe('getLinkSuggestions() with the `link_path` option', () => {
  beforeEach(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    setEntries([]);
    await initTestConfig({
      i18n: { structure: 'multiple_folders', locales: ['en', 'fr'], default_locale: 'en' },
      collections: [
        {
          name: 'pages',
          folder: 'content/pages',
          i18n: true,
          preview_path: '{{locale}}/about-us/{{slug}}',
          link_path: '/about-us/{{slug}}',
          fields: [{ name: 'title', widget: 'string', i18n: true }],
        },
        // Without a leading slash, as the path is used as it is
        { name: 'docs', folder: 'content/docs', link_path: '@/docs/{{slug}}.md', fields },
        { name: 'news', folder: 'content/news', preview_path: 'news/{{slug}}', fields },
      ],
    });
  });

  /**
   * Build an entry in the given folder with one locale.
   * @param {string} folder Folder.
   * @param {string} slug Slug.
   * @param {string} title Title.
   * @param {string} [locale] Locale.
   * @returns {Entry} Entry.
   */
  const createEntry = (folder, slug, title, locale = '_default') => ({
    ...createMockEntry({ slug, folder }),
    locales: {
      [locale]: {
        slug,
        path: `${folder}/${locale === '_default' ? '' : `${locale}/`}${slug}.md`,
        content: { title },
      },
    },
  });

  test('uses the path as it is, falling back to `preview_path`', () => {
    setEntries([
      createEntry('content/pages', 'team', 'Team', 'en'),
      createEntry('content/docs', 'intro', 'Intro'),
      createEntry('content/news', 'launch', 'Launch'),
    ]);

    expect(
      getLinkSuggestions({ query: '', locale: 'en' }).map(({ label, url }) => `${label} ${url}`),
    ).toEqual(['Intro @/docs/intro.md', 'Launch /news/launch', 'Team /about-us/team']);
  });

  test('links to the file of an entry with only the `link_path` option', () => {
    setEntries([createEntry('content/docs', 'intro', 'Intro')]);

    expect(
      getLinkSuggestions({
        query: '',
        locale: 'en',
        format: 'file',
        sourcePath: 'content/docs/other.md',
      }),
    ).toEqual([{ label: 'Intro', url: './intro.md' }]);
  });
});
