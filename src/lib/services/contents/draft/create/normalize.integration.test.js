// @ts-nocheck
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Collection whose configuration has outgrown the entry below: `chargeSpeed` was optional when the
 * entry was written and is now required, and `featured` was added later.
 */
const collection = {
  name: 'chargerModels',
  _type: 'entry',
  fields: [
    { name: 'name', widget: 'string' },
    { name: 'chargeSpeed', widget: 'select', options: ['50kW', '240kW'] },
    { name: 'featured', widget: 'boolean', required: false, default: true },
  ],
  _i18n: {
    structureMap: {},
    i18nEnabled: false,
    allLocales: ['_default'],
    initialLocales: ['_default'],
    defaultLocale: '_default',
    canonicalSlug: { key: 'translationKey' },
  },
  editor: { preview: false },
  _file: { format: 'yaml' },
};

const originalEntry = {
  id: 'entry-1',
  slug: 'ev-ultra',
  locales: { _default: { slug: 'ev-ultra', content: { name: 'EV Ultra 240S' } } },
};

vi.mock('$lib/services/contents/collection', async (importOriginal) => ({
  ...(await importOriginal()),
  getCollection: vi.fn(() => collection),
}));

vi.mock('$lib/services/config', () => ({
  cmsConfig: { current: undefined },
}));

vi.mock('$lib/services/contents/draft/backup', () => ({
  restoreBackupIfNeeded: vi.fn(),
}));

// Load the collection files module before anything else imports it. It imports `getCollection` from
// the collection module, which imports it back, so if the mocked collection module loaded first,
// the files module would bind to the original `getCollection` pulled in by `importOriginal()` and
// `resolveCollectionAndFile()` wouldn’t find the collection mocked above.
await import('$lib/services/contents/collection/files');

const { getCollection } = await import('$lib/services/contents/collection');
const { fieldConfigCacheMap } = await import('$lib/services/contents/entry/fields');
const { createDraft } = await import('$lib/services/contents/draft/create');
const { EntryDraftState } = await import('$lib/services/contents/draft/state.svelte');
const { validateEntry } = await import('$lib/services/contents/draft/validate');
const { serializeContent } = await import('$lib/services/contents/draft/save/serialize');
const { user } = await import('$lib/services/user/account.svelte');

describe('contents/draft/create/normalize (integration)', () => {
  /** @type {EntryDraftState} */
  let entryDraft;

  beforeEach(() => {
    entryDraft = new EntryDraftState();
    createDraft({ entryDraft, collection, originalEntry });
  });

  it('should load an existing entry with the values missing from the file filled in', () => {
    // https://github.com/sveltia/sveltia-cms/issues/650
    expect(entryDraft.current.currentValues._default).toEqual({
      name: 'EV Ultra 240S',
      chargeSpeed: '',
      featured: true,
    });

    // The filled-in values are part of the original values as well, so the entry isn’t reported as
    // modified just for having been opened
    expect(entryDraft.current.originalValues._default).toEqual(
      entryDraft.current.currentValues._default,
    );
  });

  it('should apply the new validation rules to an existing entry', async () => {
    // https://github.com/sveltia/sveltia-cms/issues/395
    await expect(validateEntry({ draft: entryDraft.current })).resolves.toBe(false);
    expect(entryDraft.current.validities._default.chargeSpeed.valueMissing).toBe(true);

    entryDraft.current.currentValues._default.chargeSpeed = '240kW';

    await expect(validateEntry({ draft: entryDraft.current })).resolves.toBe(true);
  });

  it('should keep a hand-written entry’s mistyped values from destroying the output', () => {
    // https://github.com/decaporg/decap-cms/issues/836
    // https://github.com/decaporg/decap-cms/issues/3524
    const shapeCollection = {
      ...collection,
      fields: [
        { name: 'name', widget: 'string' },
        {
          name: 'author',
          widget: 'object',
          fields: [
            { name: 'name', widget: 'string' },
            { name: 'email', widget: 'string', required: false },
          ],
        },
        { name: 'tags', widget: 'list', fields: [{ name: 'label', widget: 'string' }] },
      ],
    };

    getCollection.mockReturnValue(shapeCollection);
    fieldConfigCacheMap.clear();

    createDraft({
      entryDraft,
      collection: shapeCollection,
      originalEntry: {
        id: 'entry-2',
        slug: 'hand-written',
        locales: {
          _default: {
            slug: 'hand-written',
            // An Object field holding a plain string and a List field holding bare strings, both of
            // which `unflatten()` would let win over anything the editor writes below them
            content: { name: 42, author: 'Me', 'tags.0': 'news' },
          },
        },
      },
    });

    const draft = entryDraft.current;

    draft.currentValues._default['author.name'] = 'Me';
    draft.currentValues._default['tags.0.label'] = 'News';

    expect(
      serializeContent({ draft, locale: '_default', valueMap: draft.currentValues._default }),
    ).toEqual({
      name: '42',
      author: { name: 'Me', email: '' },
      tags: [{ label: 'News' }],
    });
  });

  it('should give a Hidden field in a duplicated object the same value in a new entry', () => {
    const i18nCollection = {
      ...collection,
      name: 'pages',
      fields: [
        {
          name: 'meta',
          widget: 'object',
          i18n: 'duplicate',
          fields: [
            { name: 'id', widget: 'hidden', default: '{{uuid}}' },
            { name: 'uid', widget: 'uuid' },
          ],
        },
        {
          name: 'private',
          widget: 'object',
          i18n: false,
          fields: [
            { name: 'id', widget: 'hidden', default: '{{uuid}}', i18n: 'duplicate' },
            { name: 'uid', widget: 'uuid', i18n: 'duplicate' },
          ],
        },
      ],
      _i18n: {
        ...collection._i18n,
        i18nEnabled: true,
        allLocales: ['en', 'de'],
        initialLocales: ['en', 'de'],
        defaultLocale: 'en',
      },
    };

    user.account = /** @type {any} */ ({});
    vi.mocked(getCollection).mockReturnValue(i18nCollection);
    fieldConfigCacheMap.clear();
    createDraft({ entryDraft, collection: i18nCollection });

    const { en, de } = entryDraft.current.originalValues;

    vi.mocked(getCollection).mockImplementation(() => collection);
    fieldConfigCacheMap.clear();

    expect(en['meta.id']).toMatch(/^[\da-f-]{36}$/);
    // Neither has an `i18n` option of its own, and the private object isn’t in the other locale
    expect(de).toEqual({ 'meta.id': en['meta.id'], 'meta.uid': en['meta.uid'] });
  });
});
