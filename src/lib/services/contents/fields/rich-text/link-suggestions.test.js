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
});
