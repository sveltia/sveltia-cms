// @vitest-environment happy-dom
import { beforeEach, describe, expect, test } from 'vitest';

import { cmsConfig } from '$lib/services/config';
import { getCollection } from '$lib/services/contents/collection';
import { getCollectionFile } from '$lib/services/contents/collection/files';
import { initTestConfig } from '$lib/test/config';

import { getDraftSitePath, getSearchResult } from './preview';

const SEO_FIELD = {
  name: 'seo',
  widget: 'seo',
  fields: [{ name: 'metaTitle', property: 'title' }, 'description', 'noindex'],
};

const FIELDS = [
  { name: 'title', widget: 'string' },
  { name: 'description', widget: 'text' },
  SEO_FIELD,
];

/**
 * Create an entry draft.
 * @param {object} [args] Arguments.
 * @param {string} [args.collectionName] Collection name.
 * @param {string} [args.fileName] Collection file name.
 * @param {Record<string, any>} [args.values] Values.
 * @param {Record<string, any>} [args.props] Other properties.
 * @returns {any} Draft.
 */
// DEBUG
const createDraft = ({ collectionName = 'posts', fileName, values = {}, props = {} } = {}) => {
  const collection = /** @type {any} */ (getCollection(collectionName));
  const collectionFile = fileName ? getCollectionFile(collection, fileName) : undefined;

  return {
    id: 'draft',
    isNew: true,
    isIndexFile: false,
    collectionName,
    collection,
    fileName,
    collectionFile,
    fields: (collectionFile ?? collection).fields,
    defaultLocale: '_default',
    currentLocales: { _default: true },
    originalLocales: { _default: true },
    currentSlugs: {},
    slugEditor: {},
    currentValues: { _default: values },
    files: {},
    pendingEntries: [],
    ...props,
  };
};

/**
 * Get the search result of a draft.
 * @param {any} draft Draft.
 * @param {Record<string, any>} [options] Options of the SEO field to override.
 * @returns {any} Search result.
 */
const getResult = (draft, options = {}) =>
  getSearchResult({
    draft,
    locale: '_default',
    keyPath: 'seo',
    fieldConfig: {
      ...draft.fields.find((/** @type {any} */ { name }) => name === 'seo'),
      ...options,
    },
  });

beforeEach(async () => {
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  await initTestConfig({
    site_url: 'https://www.example.com/',
    collections: /** @type {any} */ ([
      {
        name: 'posts',
        folder: 'content/posts',
        preview_path: 'blog/{{slug}}/?ref=cms#top',
        index_file: { fields: FIELDS },
        fields: FIELDS,
      },
      { name: 'notes', folder: 'content/notes', fields: FIELDS },
      {
        name: 'pages',
        files: [{ name: 'about', file: 'content/about.md', preview_path: 'about', fields: FIELDS }],
      },
    ]),
  });
});

describe('getDraftSitePath()', () => {
  test('uses the slug a new entry would be saved with', () => {
    expect(getDraftSitePath(createDraft({ values: { title: 'My Post' } }), '_default')).toBe(
      'blog/my-post/?ref=cms#top',
    );
  });

  test('uses the slug of an existing entry', () => {
    const draft = createDraft({
      values: { title: 'Changed' },
      props: {
        isNew: false,
        currentSlugs: { _: 'old' },
        originalEntry: {
          locales: { _default: { slug: 'old', path: 'content/posts/old.md', content: {} } },
        },
      },
    });

    expect(getDraftSitePath(draft, '_default')).toBe('blog/old/?ref=cms#top');
    // Edited in the Slug panel
    draft.currentSlugs._ = 'new';
    expect(getDraftSitePath(draft, '_default')).toBe('blog/new/?ref=cms#top');
  });

  test('uses the slug of each locale if the slugs are localized', async () => {
    await initTestConfig({
      i18n: { structure: 'multiple_folders', locales: ['en', 'de'], default_locale: 'en' },
      collections: /** @type {any} */ ([
        {
          name: 'posts',
          folder: 'content/posts',
          slug: '{{title | localize}}',
          preview_path: '{{locale}}/{{slug}}',
          i18n: true,
          fields: [{ name: 'title', widget: 'string', i18n: true }],
        },
      ]),
    });

    const draft = createDraft({
      props: {
        defaultLocale: 'en',
        currentLocales: { en: true, de: true },
        currentValues: { en: { title: 'Hello' }, de: { title: 'Hallo' } },
      },
    });

    expect(getDraftSitePath(draft, 'en')).toBe('en/hello');
    expect(getDraftSitePath(draft, 'de')).toBe('de/hallo');
  });

  test('works with a collection file yet to be created and an index file', () => {
    expect(
      getDraftSitePath(
        createDraft({ collectionName: 'pages', fileName: 'about', props: { isNew: false } }),
        '_default',
      ),
    ).toBe('about');
    expect(() =>
      getDraftSitePath(createDraft({ props: { isIndexFile: true } }), '_default'),
    ).not.toThrow();
  });

  test('returns an empty string if the path can’t be filled in', () => {
    const draft = createDraft();

    // There’s no date field
    draft.collection = { ...draft.collection, preview_path: '{{year}}/{{slug}}' };
    expect(getDraftSitePath(draft, '_default')).toBe('');
  });

  test('leaves out the value of a field hidden by its condition', async () => {
    await initTestConfig({
      collections: /** @type {any} */ ([
        {
          name: 'posts',
          folder: 'content/posts',
          slug: '{{title}}',
          preview_path: '{{category}}/{{slug}}',
          fields: [
            { name: 'title', widget: 'string' },
            { name: 'kind', widget: 'string' },
            { name: 'category', widget: 'string', condition: { field: 'kind', eq: 'post' } },
          ],
        },
      ]),
    });

    const values = { title: 'Hello', category: 'news' };
    const shown = createDraft({ values: { ...values, kind: 'post' } });
    const hidden = createDraft({ values: { ...values, kind: 'page' } });

    expect(getDraftSitePath(shown, '_default')).toBe('news/hello');
    expect(getDraftSitePath(hidden, '_default')).not.toContain('news');
  });

  test('returns an empty string without the `preview_path` option', () => {
    expect(getDraftSitePath(createDraft({ collectionName: 'notes' }), '_default')).toBe('');
  });
});

describe('getSearchResult()', () => {
  test('shows the properties', () => {
    expect(
      getResult(
        createDraft({
          values: {
            title: 'My Post',
            'seo.metaTitle': ' Meta ',
            'seo.description': 'About it',
            'seo.noindex': false,
          },
        }),
      ),
    ).toEqual({
      siteName: 'www.example.com',
      breadcrumbs: ['https://www.example.com', 'blog', 'my-post'],
      title: 'Meta',
      description: 'About it',
      noindex: false,
    });
  });

  test('falls back to the fields of the entry', () => {
    const values = { title: 'My Post', description: 'Summary', 'seo.metaTitle': '' };

    expect(getResult(createDraft({ values }))).toMatchObject({
      title: 'My Post',
      description: 'Summary',
    });
    // A property that isn’t listed
    expect(getResult(createDraft({ values }), { fields: [] })).toMatchObject({
      title: 'My Post',
      description: 'Summary',
      noindex: false,
    });
    expect(getResult(createDraft())).toMatchObject({ title: '', description: '' });
  });

  test('shows a number in a hand-written file', () => {
    expect(
      getResult(createDraft({ values: { title: 'Book Review', 'seo.metaTitle': 1984 } })).title,
    ).toBe('1984');
  });

  test('tells a page hidden from search engines', () => {
    expect(getResult(createDraft({ values: { 'seo.noindex': true } })).noindex).toBe(true);
  });

  test('takes a property that isn’t translated from the default locale', () => {
    const draft = createDraft({ collectionName: 'notes' });
    const [, description, noindex] = draft.fields.at(-1).fields;

    draft.currentValues = {
      _default: { 'seo.description': 'English', 'seo.noindex': true },
      de: { title: 'Titel', 'seo.description': 'Deutsch' },
    };

    expect(
      getSearchResult({
        draft,
        locale: 'de',
        keyPath: 'seo',
        fieldConfig: { ...draft.fields.at(-1), fields: [{ ...description, i18n: true }, noindex] },
      }),
    ).toMatchObject({ title: 'Titel', description: 'Deutsch', noindex: true });
  });

  test('shows the name of the site', () => {
    expect(getResult(createDraft(), { site_name: 'My Site' }).siteName).toBe('My Site');
  });

  test('shows a readable path', () => {
    const draft = createDraft({ collectionName: 'pages', fileName: 'about' });

    draft.collectionFile = { ...draft.collectionFile, preview_path: 'caf%C3%A9/100%' };
    expect(getResult(draft).breadcrumbs).toEqual(['https://www.example.com', 'café', '100%']);
  });

  test('works without the site URL', () => {
    const draft = createDraft({ collectionName: 'notes' });

    cmsConfig.current = undefined;
    expect(getResult(draft)).toMatchObject({
      siteName: '',
      breadcrumbs: [],
    });
  });
});
