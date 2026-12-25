// @ts-nocheck
/**
 * Entry drafts for testing the writes made by custom previews.
 */

import { createProxy } from '$lib/services/contents/draft/create/proxy.svelte';
import { initTestConfig } from '$lib/test/config';

/** Fields of the test collection. */
export const fields = [
  { name: 'title', widget: 'string', i18n: true },
  { name: 'body', widget: 'richtext', i18n: true },
  { name: 'locked', widget: 'string', i18n: true, readonly: true },
  { name: 'secret', widget: 'hidden', i18n: true },
  { name: 'total', widget: 'compute', value: '{{fields.title}}', i18n: true },
  { name: 'updated', widget: 'datetime', auto_now: true, i18n: true },
  { name: 'number', widget: 'number', auto_increment: true, i18n: true },
  { name: 'uid', widget: 'uuid', i18n: true },
  { name: 'editable_uid', widget: 'uuid', read_only: false, i18n: true },
  { name: 'date', widget: 'string', i18n: 'duplicate' },
  { name: 'shared', widget: 'string', i18n: 'sync' },
  { name: 'untranslated', widget: 'string' },
  { name: 'toggle', widget: 'boolean', i18n: true },
  { name: 'extra', widget: 'string', i18n: true, condition: { field: 'toggle', eq: true } },
  {
    name: 'hero',
    widget: 'object',
    i18n: true,
    fields: [
      { name: 'title', widget: 'string', i18n: true },
      { name: 'code', widget: 'string', i18n: true, readonly: true },
    ],
  },
  {
    name: 'frozen',
    widget: 'object',
    i18n: true,
    readonly: true,
    fields: [{ name: 'title', widget: 'string', i18n: true, readonly: false }],
  },
  {
    name: 'mirrored',
    widget: 'object',
    i18n: 'duplicate',
    fields: [
      { name: 'title', widget: 'string' },
      { name: 'caption', widget: 'string', i18n: true },
    ],
  },
  {
    name: 'items',
    widget: 'list',
    i18n: true,
    fields: [
      { name: 'title', widget: 'string', i18n: true },
      { name: 'id', widget: 'string', i18n: true, readonly: true },
    ],
  },
  {
    name: 'fixed',
    widget: 'list',
    i18n: true,
    field: { name: 'item', widget: 'string', i18n: true },
  },
  { name: 'tags', widget: 'list', i18n: true },
  {
    name: 'banner',
    widget: 'object',
    i18n: true,
    fields: [
      { name: 'title', widget: 'string', i18n: true },
      { name: 'image', widget: 'string', i18n: 'duplicate' },
      { name: 'color', widget: 'string', i18n: 'sync', required: false },
      { name: 'labels', widget: 'keyvalue', i18n: 'duplicate_keys' },
      {
        name: 'slides',
        widget: 'list',
        i18n: true,
        fields: [
          { name: 'title', widget: 'string', i18n: true },
          { name: 'image', widget: 'string', i18n: 'duplicate' },
        ],
      },
    ],
  },
  {
    name: 'options',
    widget: 'select',
    multiple: true,
    options: ['a', 'b'],
    i18n: true,
  },
  {
    name: 'blocks',
    widget: 'list',
    i18n: true,
    types: [{ name: 'text', fields: [{ name: 'content', widget: 'string', i18n: true }] }],
  },
  { name: 'meta', widget: 'keyvalue', i18n: 'duplicate_keys' },
  {
    name: 'cards',
    widget: 'list',
    i18n: true,
    fields: [
      { name: 'title', widget: 'string', i18n: true },
      { name: 'uid', widget: 'uuid', i18n: true },
    ],
  },
  {
    name: 'card',
    widget: 'object',
    i18n: true,
    fields: [
      { name: 'show', widget: 'boolean', i18n: true },
      { name: 'note', widget: 'string', i18n: true, condition: { field: 'card.show', eq: true } },
    ],
  },
  {
    name: 'single',
    widget: 'list',
    i18n: 'duplicate',
    field: { name: 'item', widget: 'string', i18n: true },
  },
  {
    name: 'typed',
    widget: 'object',
    i18n: 'sync',
    types: [
      { name: 'a', fields: [{ name: 'content', widget: 'string', i18n: true }] },
      { name: 'b' },
    ],
  },
  {
    name: 'author',
    widget: 'relation',
    collection: 'posts',
    value_field: '{{locale}}/{{slug}}',
    i18n: 'sync',
  },
  {
    name: 'editors',
    widget: 'relation',
    multiple: true,
    collection: 'posts',
    value_field: '{{locale}}/{{slug}}',
    i18n: 'duplicate',
  },
  { name: 'subtitle', widget: 'string', i18n: 'duplicate_if_empty' },
  { name: 'links', widget: 'keyvalue', i18n: 'duplicate' },
  {
    name: 'section',
    widget: 'object',
    i18n: true,
    types: [
      { name: 'plain', fields: [{ name: 'text', widget: 'string', i18n: true }] },
      {
        name: 'photo',
        fields: [
          { name: 'caption', widget: 'string', i18n: true },
          { name: 'image', widget: 'string', i18n: 'duplicate' },
        ],
      },
    ],
  },
  {
    name: 'gallery',
    widget: 'object',
    i18n: true,
    fields: [
      { name: 'title', widget: 'string', i18n: true },
      {
        name: 'photos',
        widget: 'list',
        i18n: 'duplicate',
        fields: [
          { name: 'image', widget: 'string' },
          { name: 'caption', widget: 'string', i18n: true },
        ],
      },
      { name: 'labels', widget: 'list', i18n: 'duplicate' },
    ],
  },
  {
    name: 'rows',
    widget: 'list',
    i18n: true,
    fields: [
      { name: 'title', widget: 'string', i18n: true },
      { name: 'specs', widget: 'keyvalue', i18n: 'duplicate_keys' },
    ],
  },
];

export const values = {
  title: 'Hello',
  body: 'Text',
  locked: 'x',
  secret: 's',
  total: 'Hello',
  updated: '2026-01-01',
  number: 1,
  uid: 'abc',
  editable_uid: 'abc',
  date: 'd',
  shared: 'sh',
  untranslated: 'u',
  toggle: false,
  extra: '',
  'hero.title': 'Hero',
  'hero.code': 'c',
  'frozen.title': 'f',
  'mirrored.title': 'm',
  'mirrored.caption': 'cap',
  'items.0.title': 'A',
  'items.0.id': '1',
  'items.1.title': 'B',
  'items.1.id': '2',
  'fixed.0': 'one',
  'fixed.1': 'two',
  'tags.0': 't',
  'options.0': 'a',
  'blocks.0.type': 'text',
  'blocks.0.content': 'c',
  'meta.a': '1',
};

/**
 * Make a draft.
 * @param {Record<string, any>} [overrides] Draft properties.
 * @returns {any} Draft.
 */
export const makeDraft = (overrides = {}) => {
  const i18n = { i18nEnabled: true, allLocales: ['en', 'fr'], defaultLocale: 'en' };

  return {
    isNew: false,
    isIndexFile: false,
    collectionName: 'posts',
    collection: { name: 'posts', _type: 'entry', _i18n: i18n },
    fields,
    defaultLocale: 'en',
    currentLocales: { en: true, fr: true },
    currentValues: { en: { ...values }, fr: { ...values } },
    ...overrides,
  };
};

/**
 * Make a draft whose values are held by proxies, which copy shared values between locales.
 * @param {Record<string, Record<string, any>>} originalValues Values, keyed by locale.
 * @returns {any} Draft.
 */
export const makeRealDraft = (originalValues) => {
  const draft = makeDraft({
    originalValues,
    currentValues: {},
    validities: { en: {}, fr: {} },
    validationMessages: { en: {}, fr: {} },
  });

  Object.entries(originalValues).forEach(([locale, target]) => {
    draft.currentValues[locale] = createProxy({ draft, locale, target: { ...target } });
  });

  return draft;
};

/** Values of the `banner` field in each locale. */
export const banner = {
  en: {
    'banner.title': 'Hi',
    'banner.image': '/a.jpg',
    'banner.color': 'red',
    'banner.labels.a': '1',
    'banner.slides.0.title': 'A',
    'banner.slides.0.image': '/1.jpg',
    'banner.slides.1.title': 'B',
    'banner.slides.1.image': '/2.jpg',
  },
  fr: {
    'banner.title': 'Hi fr',
    'banner.image': '/a.jpg',
    'banner.color': 'red',
    'banner.labels.a': 'un',
    'banner.slides.0.title': 'A fr',
    'banner.slides.0.image': '/1.jpg',
    'banner.slides.1.title': 'B fr',
    'banner.slides.1.image': '/2.jpg',
  },
};

/** Items of the `banner.slides` field in the default locale, as given to a preview. */
export const slides = [
  { title: 'A', image: '/1.jpg' },
  { title: 'B', image: '/2.jpg' },
];

/**
 * Load the configuration of the test collection.
 * @param {Record<string, any>} [config] Other options.
 */
export const initPreviewTestConfig = async (config = {}) => {
  // The configuration is only loaded in a secure context
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });

  await initTestConfig({
    i18n: { structure: 'single_file', locales: ['en', 'fr'] },
    collections: [{ name: 'posts', folder: 'content/posts', i18n: true, fields }],
    ...config,
  });
};
