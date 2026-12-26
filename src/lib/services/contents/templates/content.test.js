// @vitest-environment happy-dom
// @ts-nocheck
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));

vi.mock('$lib/services/contents/collection', async (importOriginal) => ({
  ...(await importOriginal()),
  getCollection: vi.fn(),
}));

vi.mock('$lib/services/contents/templates', () => ({ getEntryTemplate: vi.fn() }));

vi.mock('$lib/services/contents/collection/entries', async (importOriginal) => ({
  ...(await importOriginal()),
  getEntriesByCollection: vi.fn(() => []),
}));

vi.mock('$lib/services/assets', () => ({ getAssetByPath: vi.fn() }));

vi.mock('$lib/services/assets/folders', async (importOriginal) => ({
  ...(await importOriginal()),
  getAssetFoldersByPath: vi.fn(),
}));

vi.mock('$lib/services/contents/fields/file/helpers', async (importOriginal) => ({
  ...(await importOriginal()),
  getFieldReferenceFolder: vi.fn(),
}));

await import('$lib/services/contents/collection/files');

const { cmsConfig } = await import('$lib/services/config');
const { getCollection } = await import('$lib/services/contents/collection');
const { getEntryTemplate } = await import('$lib/services/contents/templates');
const { getAssetByPath } = await import('$lib/services/assets');
const { getAssetFoldersByPath } = await import('$lib/services/assets/folders');
const { getFieldReferenceFolder } = await import('$lib/services/contents/fields/file/helpers');
const { fieldConfigCacheMap } = await import('$lib/services/contents/entry/fields');
const { buildDraft } = await import('$lib/services/contents/draft/create');
const { getEntriesByCollection } = await import('$lib/services/contents/collection/entries');
const { getSnapshot } = await import('$lib/services/utils/state.svelte');
const { getTemplateContent, hasUnsavableTemplateReferences } = await import('./content');
const BLOB = `blob:${window.location.origin}/5a9f4c1e-4a1b-4a8e-9a39-0f6c4f3a2b11`;

/**
 * Make an entry collection.
 * @param {any[]} fields Fields.
 * @param {object} [options] Options.
 * @param {string[]} [options.locales] Locales.
 * @param {string} [options.subPath] Value of the `path` option.
 * @returns {any} Collection.
 */
const makeCollection = (fields, { locales, subPath, ...options } = {}) => ({
  name: 'posts',
  _type: 'entry',
  fields,
  _file: { subPath },
  _i18n: {
    i18nEnabled: !!locales,
    structureMap: {},
    allLocales: locales ?? ['_default'],
    initialLocales: locales ?? ['_default'],
    defaultLocale: locales?.[0] ?? '_default',
    canonicalSlug: { key: 'translationKey' },
  },
  ...options,
});

/**
 * Build a draft of an existing entry with the given flattened content.
 * @param {any} collection Collection.
 * @param {any} contents Flattened content keyed by locale.
 * @returns {any} Draft.
 */
const buildExisting = (collection, contents) => {
  getCollection.mockReturnValue(collection);

  return buildDraft({
    collection,
    originalEntry: {
      id: 'x',
      slug: 'a',
      subPath: 'a',
      locales: Object.fromEntries(
        Object.entries(contents).map(([locale, content]) => [
          locale,
          { slug: 'a', path: 'content/posts/a/index.md', content },
        ]),
      ),
    },
  });
};

/**
 * Save the values of a draft as a template, then start a new entry with it.
 * @param {any} collection Collection.
 * @param {any} draft Draft.
 * @returns {{ content: any, values: any }} Template content and the values of the new entry.
 */
const roundTrip = (collection, draft) => {
  // Saved as JSON
  const content = JSON.parse(JSON.stringify(getTemplateContent(draft)));

  getEntryTemplate.mockReturnValue({ id: 't', content });

  return { content, values: buildDraft({ collection, templateId: 't' }).originalValues };
};

beforeEach(() => {
  cmsConfig.current = undefined;
  fieldConfigCacheMap.clear();
  getEntryTemplate.mockReset();
  getAssetByPath.mockReset();
  getAssetFoldersByPath.mockReset();
  getFieldReferenceFolder.mockReset();
});

describe('getTemplateContent()', () => {
  const fields = [
    { name: 'title', widget: 'string', default: 'Default title' },
    { name: 'blank', widget: 'string', default: 'Default blank', required: false },
    {
      name: 'seo',
      widget: 'object',
      required: false,
      fields: [{ name: 'title', widget: 'string' }],
    },
    { name: 'pairs', widget: 'keyvalue' },
    { name: 'code', widget: 'code' },
    {
      name: 'people',
      widget: 'list',
      map_key_field: 'key',
      fields: [
        { name: 'key', widget: 'string' },
        { name: 'role', widget: 'string' },
      ],
    },
    {
      name: 'blocks',
      widget: 'list',
      types: [
        { name: 'text', fields: [{ name: 'body', widget: 'string' }] },
        { name: 'num', fields: [{ name: 'value', widget: 'number' }] },
      ],
    },
    { name: 'tags', widget: 'list', default: ['x'] },
  ];

  const values = {
    title: 'Hello',
    blank: '',
    seo: null,
    'pairs.a': '1',
    'pairs.c': '2',
    'code.code': '  x\n',
    'code.lang': 'js',
    'people.0.key': 'alice',
    'people.0.role': 'writer',
    'blocks.0.type': 'num',
    'blocks.0.value': 1,
    'blocks.1.type': 'text',
    'blocks.1.body': 'a',
    tags: [],
  };

  it.each([false, true])(
    'should give the same values back with omit_empty_optional_fields: %s',
    (omit) => {
      cmsConfig.current = { output: { omit_empty_optional_fields: omit } };

      const collection = makeCollection(fields, { format: 'toml' });
      const draft = buildExisting(collection, { _default: values });
      const original = getSnapshot(draft.originalValues._default);
      const { content, values: newValues } = roundTrip(collection, draft);

      expect(content._default).toMatchObject({
        title: 'Hello',
        blank: '',
        seo: null,
        pairs: { a: '1', c: '2' },
        code: { code: '  x\n', lang: 'js' },
        people: { alice: { role: 'writer' } },
        tags: [],
      });
      expect(newValues._default).toEqual(original);
      expect(draft.currentValues._default.title).toBe('Hello');
    },
  );

  it('should handle a single locale site and a root List field', () => {
    const collection = makeCollection([
      { name: 'items', widget: 'list', root: true, fields: [{ name: 'a', widget: 'string' }] },
    ]);

    const draft = buildExisting(collection, { _default: { 'items.0.a': '1' } });
    const { content, values: newValues } = roundTrip(collection, draft);

    expect(content._default).toEqual([{ a: '1' }]);
    expect(newValues._default).toEqual({ 'items.0.a': '1' });
  });

  it('should save the enabled locales only', () => {
    const collection = makeCollection([{ name: 'title', widget: 'string', i18n: true }], {
      locales: ['en', 'fr', 'de'],
    });

    const draft = buildExisting(collection, {
      en: { title: 'A', translationKey: 'a' },
      fr: { title: 'B', translationKey: 'a' },
    });

    expect(getTemplateContent(draft)).toEqual({ en: { title: 'A' }, fr: { title: 'B' } });
    draft.currentLocales.fr = false;
    expect(getTemplateContent(draft)).toEqual({ en: { title: 'A' } });
  });

  it('should leave out what mustn’t be shared', () => {
    const collection = makeCollection(
      [
        { name: 'uid', widget: 'uuid' },
        { name: 'summary', widget: 'compute', value: '{{fields.title}}' },
        { name: 'number', widget: 'number', auto_increment: true },
        { name: 'title', widget: 'string' },
        { name: 'weight', widget: 'number' },
        {
          name: 'items',
          widget: 'list',
          fields: [
            { name: 'id', widget: 'uuid' },
            { name: 'name', widget: 'string' },
          ],
        },
      ],
      { reorder: { key: 'weight' }, permalink_field: true },
    );

    const draft = buildExisting(collection, {
      _default: {
        uid: 'u',
        summary: 's',
        number: 3,
        title: 'T',
        weight: 2,
        aliases: ['/a'],
        'aliases.0': '/a',
        permalink: '/p',
        translationKey: 'k',
        'items.0.id': 'i',
        'items.0.name': 'n',
      },
    });

    expect(getTemplateContent(draft)._default).toEqual({
      title: 'T',
      items: [{ id: '', name: 'n' }],
    });
    expect(draft.currentValues._default.uid).toBe('u');
  });

  it('should leave out the Hidden values, so a new entry gets its own', () => {
    const collection = makeCollection([
      { name: 'title', widget: 'string' },
      { name: 'created', widget: 'hidden', default: 'new' },
      { name: 'flags', widget: 'hidden', default: ['new'] },
      {
        name: 'meta',
        widget: 'object',
        fields: [
          { name: 'version', widget: 'hidden', default: 'new' },
          { name: 'source', widget: 'hidden', default: { by: 'new' } },
        ],
      },
      {
        name: 'items',
        widget: 'list',
        fields: [
          { name: 'key', widget: 'hidden', default: 'new' },
          { name: 'name', widget: 'string' },
        ],
      },
    ]);

    const draft = buildExisting(collection, {
      _default: {
        title: 'T',
        created: 'old',
        'flags.0': 'old',
        'flags.1': 'older',
        'meta.version': 'old',
        'meta.source.by': 'old',
        'items.0.key': 'old',
        'items.0.name': 'n',
      },
    });

    const { content, values: newValues } = roundTrip(collection, draft);

    expect(content._default).toEqual({ title: 'T', meta: {}, items: [{ name: 'n' }] });
    expect(JSON.stringify(newValues._default)).not.toContain('old');
    expect(newValues._default).toMatchObject({
      title: 'T',
      created: 'new',
      'meta.version': 'new',
      'items.0.key': 'new',
      'items.0.name': 'n',
    });
    expect(draft.currentValues._default.created).toBe('old');
  });

  it('should keep an unknown property but not an unset one', () => {
    const collection = makeCollection([{ name: 'title', widget: 'string' }]);
    const draft = buildExisting(collection, { _default: { title: 'T', legacy: 'x' } });

    draft.currentValues._default.title = undefined;
    expect(getTemplateContent(draft)._default).toEqual({ legacy: 'x' });
  });

  it('should keep a field named like the canonical slug', () => {
    const collection = makeCollection([{ name: 'translationKey', widget: 'string' }]);
    const draft = buildExisting(collection, { _default: { translationKey: 'k' } });

    expect(getTemplateContent(draft)._default).toEqual({ translationKey: 'k' });
  });
});

describe('file references', () => {
  const fields = [
    { name: 'image', widget: 'image' },
    { name: 'gallery', widget: 'image', multiple: true },
    { name: 'files', widget: 'file', multiple: true },
    {
      name: 'hero',
      widget: 'object',
      fields: [
        { name: 'src', widget: 'image' },
        { name: 'photos', widget: 'image', multiple: true },
      ],
    },
    { name: 'body', widget: 'markdown' },
    { name: 'note', widget: 'string' },
  ];

  const relativeFolder = { entryRelative: true, collectionName: 'posts' };

  beforeEach(() => {
    getFieldReferenceFolder.mockReturnValue(relativeFolder);
    getAssetByPath.mockImplementation(({ value }) =>
      value.startsWith('https:') ? undefined : { path: value },
    );
    getAssetFoldersByPath.mockImplementation((path) =>
      path.startsWith('own') ? [relativeFolder] : [{ entryRelative: false }],
    );
  });

  it('should leave out pending uploads and the entry’s own assets', () => {
    const collection = makeCollection(fields, { subPath: '{{slug}}/index' });

    const draft = buildExisting(collection, {
      _default: {
        image: 'own.jpg',
        'gallery.0': BLOB,
        'gallery.1': '/shared/a.jpg',
        'gallery.2': 'own.jpg',
        'gallery.3': 'https://example.com/b.jpg',
        'files.0': BLOB,
        'hero.src': BLOB,
        'hero.photos.0': BLOB,
        body: 'A ![a](own.jpg) B ![b](/shared/a.jpg)',
        note: `x ${BLOB} y`,
      },
    });

    expect(hasUnsavableTemplateReferences(draft)).toBe(true);
    expect(getTemplateContent(draft)._default).toEqual({
      gallery: ['/shared/a.jpg', 'https://example.com/b.jpg'],
      hero: { src: '', photos: [] },
      body: 'A  B ![b](/shared/a.jpg)',
      note: 'x  y',
    });
    expect(draft.currentValues._default.image).toBe('own.jpg');
  });

  it('should keep the assets of a folder shared by entries', () => {
    const collection = makeCollection(fields);
    const draft = buildExisting(collection, { _default: { image: 'own.jpg' } });

    expect(hasUnsavableTemplateReferences(draft)).toBe(false);
    expect(getTemplateContent(draft)._default.image).toBe('own.jpg');

    getFieldReferenceFolder.mockReturnValue({ ...relativeFolder, hasTemplateTags: true });
    expect(hasUnsavableTemplateReferences(draft)).toBe(true);

    getFieldReferenceFolder.mockReturnValue(undefined);
    expect(hasUnsavableTemplateReferences(draft)).toBe(false);
  });

  it('should go by the path option for a new entry', () => {
    const collection = makeCollection(fields, { subPath: '{{slug}}/index' });

    getCollection.mockReturnValue(collection);

    const draft = buildDraft({ collection });

    draft.currentValues._default.image = 'own.jpg';
    expect(hasUnsavableTemplateReferences(draft)).toBe(true);

    getAssetByPath.mockReturnValue(undefined);
    expect(hasUnsavableTemplateReferences(draft)).toBe(false);

    getAssetByPath.mockReturnValue({ path: 'own.jpg' });

    const sharingCollection = makeCollection(fields);
    const sharingDraft = buildDraft({ collection: sharingCollection });

    sharingDraft.currentValues._default.image = 'own.jpg';
    expect(hasUnsavableTemplateReferences(sharingDraft)).toBe(false);
  });
});

describe('references to unsaved entries', () => {
  const relation = { widget: 'relation', collection: 'tags', value_field: '{{slug}}' };
  const tags = { ...makeCollection([{ name: 'title', widget: 'string' }]), name: 'tags' };

  const fields = [
    { name: 'tag', ...relation },
    { name: 'tags', multiple: true, ...relation },
    { name: 'meta', widget: 'object', fields: [{ name: 'tag', ...relation }] },
    { name: 'items', widget: 'list', fields: [{ name: 'tag', ...relation }] },
    { name: 'byTitle', ...relation, value_field: 'title' },
    { name: 'filed', ...relation, file: 'list' },
    { name: 'note', widget: 'string' },
  ];

  /**
   * Make an entry of the `tags` collection.
   * @param {string} slug Slug.
   * @param {string} [title] Title.
   * @returns {any} Entry.
   */
  const makeTag = (slug, title = slug) => ({
    id: slug,
    slug,
    subPath: slug,
    locales: { _default: { slug, path: `tags/${slug}.md`, content: { title } } },
  });

  /**
   * Build a draft with the given values and pending tags.
   * @param {any} values Flattened values keyed by locale.
   * @param {any[]} pending Entries pending on the draft.
   * @param {object} [options] Options for the collection.
   * @returns {any} Draft.
   */
  const build = (values, pending, options) => {
    const collection = makeCollection(fields, options);
    const draft = buildExisting(collection, values);

    getCollection.mockImplementation((name) => (name === 'tags' ? tags : collection));
    draft.pendingEntries = pending.map((entry) => ({ collectionName: 'tags', entry }));

    return draft;
  };

  beforeEach(() => {
    getEntriesByCollection.mockReturnValue([makeTag('saved', 'Same')]);
  });

  it('should leave them out, keeping the ones to saved entries', () => {
    const draft = build(
      {
        _default: {
          tag: 'new',
          'tags.0': 'new',
          'tags.1': 'saved',
          'meta.tag': 'new',
          'items.0.tag': 'new',
          'items.1.tag': 'saved',
          filed: 'new',
          note: 'new',
        },
      },
      [makeTag('new')],
    );

    expect(hasUnsavableTemplateReferences(draft)).toBe(true);
    expect(getTemplateContent(draft)._default).toMatchObject({
      tags: ['saved'],
      meta: { tag: '' },
      items: [{ tag: '' }, { tag: 'saved' }],
      filed: 'new',
      note: 'new',
    });
  });

  it('should leave them out of every locale', () => {
    const draft = build({ en: { tag: 'saved' }, ja: { tag: 'new' } }, [makeTag('new')], {
      locales: ['en', 'ja'],
    });

    expect(hasUnsavableTemplateReferences(draft)).toBe(true);

    const { en, ja } = getTemplateContent(draft);

    expect(en.tag).toBe('saved');
    expect(ja).not.toHaveProperty('tag');
  });

  it('should keep a value that a saved entry also goes by', () => {
    const draft = build({ _default: { byTitle: 'Same' } }, [makeTag('new', 'Same')]);

    expect(hasUnsavableTemplateReferences(draft)).toBe(false);
    expect(getTemplateContent(draft)._default.byTitle).toBe('Same');
  });
});
