// @ts-nocheck
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));

vi.mock('$lib/services/contents/collection', async (importOriginal) => ({
  ...(await importOriginal()),
  getCollection: vi.fn(),
}));

vi.mock('$lib/services/contents/templates', () => ({ getEntryTemplate: vi.fn() }));

await import('$lib/services/contents/collection/files');

const { getCollection } = await import('$lib/services/contents/collection');
const { getEntryTemplate } = await import('$lib/services/contents/templates');
const { fieldConfigCacheMap } = await import('$lib/services/contents/entry/fields');
const { buildDraft } = await import('$lib/services/contents/draft/create');
const { getNewEntryTemplate } = await import('$lib/services/contents/draft/create/template');

/**
 * Make an entry collection.
 * @param {any[]} fields Fields.
 * @param {object} [options] Options.
 * @param {string[]} [options.locales] Locales.
 * @param {string[]} [options.initialLocales] Initially enabled locales.
 * @returns {any} Collection.
 */
const makeCollection = (fields, { locales, initialLocales, ...options } = {}) => ({
  name: 'posts',
  _type: 'entry',
  fields,
  _i18n: {
    i18nEnabled: !!locales,
    structureMap: {},
    allLocales: locales ?? ['_default'],
    initialLocales: initialLocales ?? locales ?? ['_default'],
    defaultLocale: locales?.[0] ?? '_default',
    canonicalSlug: { key: 'translationKey' },
  },
  ...options,
});

/**
 * Build a new entry draft with the given template content.
 * @param {any} collection Collection.
 * @param {any} content Template content.
 * @param {object} [args] Other arguments for `buildDraft()`.
 * @returns {any} Draft.
 */
const build = (collection, content, args = {}) => {
  getCollection.mockReturnValue(collection);
  getEntryTemplate.mockReturnValue({ id: 'a', content });

  return buildDraft({ collection, templateId: 'a', ...args });
};

beforeEach(() => {
  fieldConfigCacheMap.clear();
  getEntryTemplate.mockReset();
});

describe('getNewEntryTemplate()', () => {
  const template = { id: 'a', content: {} };
  const collection = makeCollection([], { default_template: 'def' });

  it('should return the requested or default template', () => {
    getEntryTemplate.mockReturnValue(template);

    expect(getNewEntryTemplate({ collection, templateId: 'a' })).toBe(template);
    expect(getEntryTemplate).toHaveBeenLastCalledWith('posts', 'a');
    expect(getNewEntryTemplate({ collection })).toBe(template);
    expect(getEntryTemplate).toHaveBeenLastCalledWith('posts', 'def');
  });

  it('should return nothing for a blank entry', () => {
    getEntryTemplate.mockReturnValue(template);

    expect(getNewEntryTemplate({ collection, templateId: '' })).toBeUndefined();
    expect(getNewEntryTemplate({ collection: makeCollection([]) })).toBeUndefined();
    expect(getNewEntryTemplate({ collection, isIndexFile: true })).toBeUndefined();
    expect(
      getNewEntryTemplate({ collection: { ...collection, _type: 'file' }, templateId: 'a' }),
    ).toBeUndefined();
    expect(getEntryTemplate).not.toHaveBeenCalled();
  });

  it('should not look up a template for a companion file', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const companion = { ...collection, name: 'posts>itinerary' };

    expect(getNewEntryTemplate({ collection: companion })).toBeUndefined();
    expect(getEntryTemplate).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('should warn about an unknown template', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(getNewEntryTemplate({ collection, templateId: 'x' })).toBeUndefined();
    expect(getNewEntryTemplate({ collection })).toBeUndefined();
    expect(warn).toHaveBeenNthCalledWith(1, expect.stringMatching(/x.*posts/));
    expect(warn).toHaveBeenNthCalledWith(2, expect.stringMatching(/def.*posts/));
    warn.mockRestore();
  });
});

describe('buildDraft() with a template', () => {
  it('should replace whole fields and keep the other defaults', () => {
    const collection = makeCollection([
      { name: 'title', widget: 'string', default: 'Default title' },
      { name: 'tags', widget: 'list', default: ['x', 'y', 'z'] },
      { name: 'draft', widget: 'boolean', default: true },
      { name: 'uid', widget: 'uuid' },
      {
        name: 'authors',
        widget: 'list',
        map_key_field: 'key',
        fields: [
          { name: 'key', widget: 'string' },
          { name: 'id', widget: 'uuid' },
          { name: 'role', widget: 'string', default: 'writer' },
        ],
      },
    ]);

    const content = {
      _default: {
        title: '{{title}}',
        tags: ['a'],
        uid: 'fixed',
        authors: { alice: { id: 'fixed' } },
        unknown: 'ignored',
      },
    };

    const original = structuredClone(content);
    const draft = build(collection, content);
    const values = draft.originalValues._default;

    expect(values).toEqual({
      title: '{{title}}',
      'tags.0': 'a',
      draft: true,
      uid: expect.stringMatching(/.{8,}/),
      'authors.0.key': 'alice',
      'authors.0.id': expect.stringMatching(/.{8,}/),
      'authors.0.role': 'writer',
    });
    expect(values.uid).not.toBe('fixed');
    expect(values['authors.0.id']).not.toBe('fixed');
    expect(draft.currentValues._default).toEqual(values);
    expect(draft.prefilled).toBe(false);
    expect(draft.templateId).toBe('a');
    // The template isn’t changed
    expect(content).toEqual(original);
  });

  it('should let the dynamic default values win', () => {
    const collection = makeCollection([
      { name: 'title', widget: 'string' },
      { name: 'tags', widget: 'list' },
      {
        name: 'author',
        widget: 'object',
        required: false,
        fields: [
          { name: 'name', widget: 'string' },
          { name: 'email', widget: 'string' },
        ],
      },
    ]);

    const content = {
      _default: { title: 'Template', tags: ['a'], author: { name: 'A', email: 'a@example.com' } },
    };

    const dynamicValues = {
      title: 'URL',
      'author.name': 'B',
      'tags.0': 'ignored',
      body: 'no such field',
      empty: ' ',
    };

    expect(build(collection, content, { dynamicValues }).originalValues._default).toEqual({
      title: 'URL',
      'tags.0': 'a',
      'author.name': 'B',
      'author.email': 'a@example.com',
    });

    expect(
      build(collection, { _default: { author: null } }, { dynamicValues }).originalValues._default,
    ).toEqual({ title: 'URL', 'author.name': 'B', 'author.email': '', tags: [] });
  });

  it('should not share a UUID in a Compute field', () => {
    const collection = makeCollection([
      { name: 'title', widget: 'string' },
      { name: 'ref', widget: 'compute', value: 'post-{{uuid}}' },
    ]);

    expect(
      build(collection, { _default: { title: 'A', ref: 'post-1' } }).originalValues._default,
    ).toEqual({ title: 'A', ref: '' });
  });

  it('should replace the default items of a mirrored list in a translatable object', () => {
    const collection = makeCollection(
      [
        {
          name: 'meta',
          widget: 'object',
          i18n: true,
          fields: [
            { name: 'label', widget: 'string', i18n: true, default: 'L' },
            { name: 'tags', widget: 'list', i18n: 'duplicate', default: ['x', 'y'] },
          ],
        },
      ],
      { locales: ['en', 'fr'] },
    );

    expect(build(collection, { en: { meta: { tags: ['a'] } } }).originalValues.fr).toEqual({
      'meta.label': 'L',
      'meta.tags.0': 'a',
    });
  });

  it('should apply the items of a paired list with a single primitive subfield', () => {
    const collection = makeCollection(
      [
        {
          name: 'tags',
          widget: 'list',
          i18n: true,
          field: { name: 'tag', widget: 'string', i18n: 'duplicate_if_empty' },
        },
      ],
      { locales: ['en', 'ja'] },
    );

    const { originalValues } = build(collection, {
      en: { tags: ['a', 'b'] },
      // The third item is one the default locale doesn’t have
      ja: { tags: ['あ', 'い', 'う'] },
    });

    expect(originalValues.ja).toEqual({ 'tags.0': 'あ', 'tags.1': 'い' });
  });

  it('should mirror the default locale and leave untranslated fields out', () => {
    const collection = makeCollection(
      [
        { name: 'title', widget: 'string', i18n: true },
        { name: 'price', widget: 'number', i18n: 'duplicate' },
        { name: 'code', widget: 'string' },
        { name: 'tags', widget: 'list', i18n: 'sync' },
        { name: 'ref', widget: 'relation', value_field: '{{locale}}/{{slug}}', i18n: 'duplicate' },
        {
          name: 'meta',
          widget: 'object',
          required: false,
          i18n: true,
          fields: [
            { name: 'label', widget: 'string', i18n: true },
            { name: 'sku', widget: 'string', i18n: 'duplicate' },
          ],
        },
        {
          name: 'items',
          widget: 'list',
          i18n: true,
          fields: [
            { name: 'label', widget: 'string', i18n: true },
            { name: 'sku', widget: 'string', i18n: 'duplicate' },
          ],
        },
        {
          name: 'blocks',
          widget: 'list',
          i18n: 'duplicate',
          types: [{ name: 'text', fields: [{ name: 'body', widget: 'string', i18n: true }] }],
        },
        {
          name: 'plain',
          widget: 'object',
          fields: [{ name: 'sub', widget: 'string', i18n: 'duplicate' }],
        },
        { name: 'extra', widget: 'hidden', i18n: true },
      ],
      { locales: ['en', 'fr', 'de'] },
    );

    const en = {
      title: 'Hello',
      price: 10,
      code: 'X',
      tags: ['a'],
      ref: 'en/post',
      meta: { label: 'L', sku: 'S' },
      items: [{ label: 'One', sku: '1' }],
      blocks: [{ type: 'text', body: 'Body' }],
      plain: { sub: 'P' },
      extra: [{ a: ['1'] }],
    };

    const draft = build(collection, {
      en,
      fr: {
        title: 'Bonjour',
        price: 20,
        code: 'Y',
        tags: ['b', 'c'],
        meta: null,
        items: [{ label: 'Un', sku: '2' }, { label: 'Deux' }],
        blocks: [{ type: 'text', body: 'Corps' }, { type: 'text' }],
        extra: [{ a: ['2'] }],
      },
    });

    const { fr, de } = draft.originalValues;

    expect(fr).toEqual({
      title: 'Bonjour',
      price: 10,
      'tags.0': 'a',
      ref: 'fr/post',
      meta: null,
      'items.0.label': 'Un',
      'items.0.sku': '1',
      'blocks.0.type': 'text',
      'blocks.0.body': 'Corps',
      'extra.0.a.0': '2',
    });
    // A locale the template doesn’t give takes the mirrored values only
    expect(de).toMatchObject({
      price: 10,
      'tags.0': 'a',
      ref: 'de/post',
      'items.0.sku': '1',
      'items.0.label': '',
      'blocks.0.type': 'text',
    });
    expect(de.title).toBe('');
    expect(de.code).toBeUndefined();
  });

  it('should keep the defaults of a locale without the default locale', () => {
    const collection = makeCollection(
      [
        { name: 'title', widget: 'string', i18n: true, default: 'D' },
        { name: 'price', widget: 'number', i18n: 'duplicate' },
      ],
      { locales: ['en', 'fr'], initialLocales: ['fr'] },
    );

    const draft = build(collection, { en: { price: 1 }, fr: { title: 'Bonjour' } });

    expect(draft.originalValues).toEqual({ fr: { title: 'Bonjour', price: null } });
  });

  it('should ignore invalid content of a locale', () => {
    const collection = makeCollection([{ name: 'title', widget: 'string', default: 'D' }]);

    expect(build(collection, { _default: 'text' }).originalValues._default).toEqual({
      title: 'D',
    });
    expect(build(collection, {}).originalValues._default).toEqual({ title: 'D' });
  });
});
