// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

import { defaultValueProviderRegistry } from '$lib/services/api/registries';
import { getCollection } from '$lib/services/contents/collection';
import { isDraftModified } from '$lib/services/contents/draft';
import { buildDraft } from '$lib/services/contents/draft/create';
import { runDefaultValueProviders } from '$lib/services/contents/draft/create/default-value-providers';
import { duplicateDraft } from '$lib/services/contents/draft/create/duplicate';
import { toggleLocale } from '$lib/services/contents/draft/update/locale';
import {
  canResetEntry,
  canResetField,
  resetEntry,
  resetField,
} from '$lib/services/contents/draft/update/reset';
import { getField } from '$lib/services/contents/entry/fields';
import { getEntryTemplate } from '$lib/services/contents/templates';
import { unflattenMap } from '$lib/services/utils/object';
import { getSnapshot } from '$lib/services/utils/state.svelte';
import { createMockEntry, initTestConfig, setEntries } from '$lib/test/config';

/**
 * @import { CustomDefaultValueProvider } from '$lib/types/public';
 */

vi.mock('$lib/services/contents/draft/create/duplicate-assets', () => ({
  copyEntryRelativeAssets: vi.fn(async () => ({})),
}));

vi.mock('$lib/services/contents/templates', async (importOriginal) => ({
  ...(await importOriginal()),
  getEntryTemplate: vi.fn(),
}));

vi.mock('$lib/services/utils/state.svelte', async (importOriginal) => {
  const original = /** @type {any} */ (await importOriginal());

  return { ...original, getSnapshot: vi.fn(original.getSnapshot) };
});

/**
 * Register a provider.
 * @param {CustomDefaultValueProvider['getValues']} getValues Function returning the values.
 * @param {Partial<CustomDefaultValueProvider>} [options] Other options.
 */
const register = (getValues, options = {}) => {
  defaultValueProviderRegistry.add({ ...options, getValues });
};

const fields = [
  { name: 'title', widget: 'string', default: 'Config' },
  { name: 'weight', widget: 'number', value_type: 'int', default: 0 },
  {
    name: 'author',
    widget: 'object',
    fields: [
      { name: 'name', widget: 'string', default: 'Nobody' },
      { name: 'team', widget: 'string', default: 'none' },
    ],
  },
  {
    name: 'meta',
    widget: 'object',
    required: false,
    fields: [
      { name: 'source', widget: 'string', default: 'web' },
      { name: 'note', widget: 'string', default: '' },
    ],
  },
  {
    name: 'links',
    widget: 'list',
    fields: [
      { name: 'url', widget: 'string' },
      { name: 'id', widget: 'uuid' },
    ],
  },
  { name: 'tags', widget: 'list' },
  { name: 'uid', widget: 'uuid' },
  { name: 'secret', widget: 'hidden', default: 'config-{{uuid_short}}' },
  { name: 'total', widget: 'compute', value: '{{fields.weight}}' },
  { name: 'pairs', widget: 'keyvalue' },
  {
    name: 'block',
    widget: 'object',
    required: false,
    types: [
      { name: 'text', fields: [{ name: 'body', widget: 'string', default: 'B' }] },
      { name: 'image', fields: [{ name: 'src', widget: 'string' }] },
    ],
  },
];

/**
 * Get the `posts` collection.
 * @returns {any} Collection.
 */
const getPosts = () => getCollection('posts');

/**
 * Run the providers and build a new draft with their values.
 * @param {Partial<Parameters<typeof buildDraft>[0]>} [args] Other arguments.
 * @returns {Promise<any>} Draft.
 */
const open = async (args = {}) => {
  const collection = getPosts();

  const providerValues = await runDefaultValueProviders({
    collection,
    signal: new AbortController().signal,
  });

  return buildDraft({ collection, providerValues, ...args });
};

beforeAll(() => {
  // The configuration is only loaded in a secure context
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
});

beforeEach(async () => {
  await initTestConfig({
    collections: [
      { name: 'posts', folder: 'content/posts', fields },
      {
        name: 'pages',
        files: [{ name: 'about', file: 'content/about.md', fields: [{ name: 'title' }] }],
      },
    ],
  });
  setEntries([]);
});

afterEach(() => {
  defaultValueProviderRegistry.clear();
});

describe('a new draft', () => {
  test('takes the values, keeping the other defaults, and isn’t modified', async () => {
    register(() => ({
      title: 'Provided',
      weight: -3,
      'author.team': 'editorial',
      'meta.note': 'hi',
      links: [{ url: 'u' }],
      tags: ['a', 'b'],
      uid: 'given-uid',
      secret: '{{uuid}}',
      pairs: { k: 'v' },
    }));

    const draft = await open();
    const content = draft.currentValues._default;

    expect(content).toMatchObject({
      title: 'Provided',
      weight: -3,
      'author.name': 'Nobody',
      'author.team': 'editorial',
      'meta.source': 'web',
      'meta.note': 'hi',
      'links.0.url': 'u',
      'tags.0': 'a',
      'tags.1': 'b',
      uid: 'given-uid',
      secret: '{{uuid}}',
      'pairs.k': 'v',
    });
    expect(content.meta).toBeUndefined();
    expect(content['links.0.id']).toEqual(expect.any(String));
    expect(isDraftModified(draft)).toBe(false);
  });

  test('takes a value of a variable type object', async () => {
    register(() => ({ block: { type: 'image', src: 'a.png' } }));

    const draft = await open();

    expect(draft.currentValues._default).toMatchObject({
      'block.type': 'image',
      'block.src': 'a.png',
    });
  });

  test.each([
    ['without a widget', {}],
    ['with the `object` widget', { widget: 'object' }],
  ])('takes the type of the items of a list whose types are %s', async (_label, options) => {
    const types = ['text', 'image'].map((name) => ({
      name,
      ...options,
      fields: [{ name: 'body', widget: 'string' }],
    }));

    await initTestConfig({
      collections: [
        {
          name: 'posts',
          folder: 'content/posts',
          fields: [
            { name: 'blocks', widget: 'list', types },
            {
              name: 'nest',
              widget: 'object',
              fields: [{ name: 'blocks', widget: 'list', typeKey: 'kind', types }],
            },
          ],
        },
      ],
    });
    register(() => ({
      blocks: [{ type: 'image', body: 'a' }],
      nest: { blocks: [{ kind: 'text', body: 'b' }] },
    }));

    expect((await open()).currentValues._default).toMatchObject({
      'blocks.0.type': 'image',
      'blocks.0.body': 'a',
      'nest.blocks.0.kind': 'text',
      'nest.blocks.0.body': 'b',
    });
  });

  test('takes an empty value', async () => {
    register(() => ({ meta: null, title: '' }));

    const draft = await open();

    expect(draft.currentValues._default.title).toBe('');
    expect(draft.currentValues._default.meta).toBeNull();
  });

  test('warns about unknown and Compute fields and ignores them', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    register(() => ({
      nope: 1,
      'author.nope': 2,
      'meta.nope': { deep: 5 },
      'links.0.nope': 3,
      total: 4,
      'block.type': 'text',
      'block.body': 'x',
      'tags.0': 't',
    }));

    const draft = await open();

    expect(draft.currentValues._default).toMatchObject({
      'block.body': 'x',
      'tags.0': 't',
      total: '',
    });
    expect(draft.currentValues._default).not.toHaveProperty('nope');
    expect(draft.currentValues._default).not.toHaveProperty(['author.nope']);
    expect(warn.mock.calls.map(([message]) => message.split(': ').at(-1))).toEqual([
      'nope',
      'author.nope',
      'meta.nope.deep',
      'links.0.nope',
      'total',
    ]);
  });

  test('gives the URL values precedence', async () => {
    register(() => ({ title: 'Provided', 'author.name': 'P', 'author.team': 'Q', meta: null }));

    const draft = await open({
      dynamicValues: { title: 'URL', 'author.name': 'U', 'meta.note': 'N' },
    });

    expect(draft.currentValues._default).toMatchObject({
      title: 'URL',
      'author.name': 'U',
      'author.team': 'Q',
      'meta.note': 'N',
    });
  });

  describe('with a value inside a variable type object taking precedence', () => {
    beforeEach(async () => {
      await initTestConfig({
        collections: [
          {
            name: 'posts',
            folder: 'content/posts',
            fields: [
              {
                name: 'media',
                widget: 'object',
                default: { type: 'video' },
                types: [
                  { name: 'image', fields: ['src', 'alt'] },
                  { name: 'video', fields: ['src', 'poster'] },
                ].map((type) => ({
                  name: type.name,
                  fields: type.fields.map((name) => ({ name, widget: 'string' })),
                })),
              },
              { name: 'pairs', widget: 'keyvalue' },
            ],
          },
        ],
      });
    });

    test('takes the type and the other subfields', async () => {
      register(() => ({ media: { type: 'image', src: 'P', alt: 'Q' } }));

      const expected = { 'media.type': 'image', 'media.src': 'U', 'media.alt': 'Q' };
      const { currentValues } = await open({ dynamicValues: { 'media.src': 'U' } });

      expect(currentValues._default).toMatchObject(expected);

      vi.mocked(getEntryTemplate).mockReturnValue(
        /** @type {any} */ ({ id: 'a', content: { _default: { media: { src: 'U' } } } }),
      );

      const draft = await open({ templateId: 'a' });

      expect(draft.currentValues._default).toMatchObject(expected);
    });

    test('ignores the object if its type doesn’t have the subfield', async () => {
      register(() => ({ media: { type: 'image', src: 'P', alt: 'Q' } }));

      const { currentValues } = await open({ dynamicValues: { 'media.poster': 'U' } });

      expect(currentValues._default).toMatchObject({
        'media.type': 'video',
        'media.src': '',
        'media.poster': 'U',
      });
      expect(currentValues._default).not.toHaveProperty(['media.alt']);
    });

    test('ignores an object given as `null`', async () => {
      register(() => ({ media: null, pairs: { a: 'b' } }));

      const { currentValues } = await open({ dynamicValues: { 'media.src': 'U', 'pairs.x': 'y' } });

      expect(currentValues._default).toMatchObject({
        'media.type': 'video',
        'media.src': 'U',
        'pairs.a': 'b',
      });
    });
  });

  test('gives the entry template precedence, keeping what it omits', async () => {
    vi.mocked(getEntryTemplate).mockReturnValue(
      /** @type {any} */ ({
        id: 'a',
        content: {
          _default: { title: 'Template', author: { name: 'T' }, uid: 'from-template' },
        },
      }),
    );
    register(() => ({
      title: 'Provided',
      weight: 5,
      'author.name': 'P',
      'author.team': 'Q',
      uid: 'from-provider',
    }));

    const draft = await open({ templateId: 'a' });

    expect(draft.currentValues._default).toMatchObject({
      title: 'Template',
      weight: 5,
      'author.name': 'T',
      'author.team': 'Q',
      uid: 'from-provider',
    });
  });

  test('takes a root list', async () => {
    await initTestConfig({
      collections: [
        {
          name: 'posts',
          folder: 'content/posts',
          fields: [{ name: 'items', widget: 'list', root: true, fields: [{ name: 'a' }] }],
        },
      ],
    });
    register(() => ({ items: [{ a: 'x' }] }));

    const draft = await open();

    expect(draft.currentValues._default['items.0.a']).toBe('x');
  });

  test('doesn’t apply to an existing entry', async () => {
    register(() => ({ title: 'Provided' }));

    const draft = await open({
      originalEntry: createMockEntry({ slug: 'a', content: { _default: { title: 'Saved' } } }),
    });

    expect(draft.currentValues._default.title).toBe('Saved');
    expect(draft.defaultValues).toBeUndefined();
  });
});

describe('restoring the default value', () => {
  test('uses the provided value of a field, subfield or list', async () => {
    register(() => ({
      title: 'Provided',
      'author.team': 'editorial',
      'meta.note': 'hi',
      tags: ['a'],
      secret: 's',
    }));

    const draft = await open();
    const content = draft.currentValues._default;
    const [title, weight, author, meta, , tags] = draft.fields;
    const args = { draft, locale: '_default', action: /** @type {const} */ ('restore') };

    content.title = 'x';
    content.weight = 9;
    content['author.team'] = 'y';
    content['tags.1'] = 'b';

    expect(
      canResetField({ ...args, valueMap: content, fieldConfig: title, keyPath: 'title' }),
    ).toBe(true);

    resetField({ ...args, fieldConfig: title, keyPath: 'title' });
    resetField({ ...args, fieldConfig: weight, keyPath: 'weight' });
    resetField({ ...args, fieldConfig: author, keyPath: 'author' });
    resetField({ ...args, fieldConfig: tags, keyPath: 'tags' });

    expect(content).toMatchObject({
      title: 'Provided',
      weight: 0,
      'author.name': 'Nobody',
      'author.team': 'editorial',
      'tags.0': 'a',
    });
    expect(content).not.toHaveProperty(['tags.1']);

    // An object collapsed by the user gets the values again, along with the other defaults
    Object.keys(content)
      .filter((key) => key.startsWith('meta.'))
      .forEach((key) => delete content[key]);
    content.meta = null;
    resetField({ ...args, fieldConfig: meta, keyPath: 'meta' });

    expect(content).toMatchObject({ 'meta.source': 'web', 'meta.note': 'hi' });
  });

  test('works on the whole entry, and leaves the entry alone otherwise', async () => {
    register(() => ({ title: 'Provided' }));

    const draft = await open();

    expect(canResetEntry({ draft, action: 'restore' })).toBe(false);

    draft.currentValues._default.title = 'x';

    expect(canResetEntry({ draft, action: 'restore' })).toBe(true);

    resetEntry({ draft, action: 'restore' });

    expect(draft.currentValues._default.title).toBe('Provided');

    resetEntry({ draft, action: 'clear' });

    expect(draft.currentValues._default.title).toBe('');
  });

  test('ignores the value given for a list item, which may be another one by now', async () => {
    register(() => ({ links: [{ url: 'first' }, { url: 'second' }] }));

    const draft = await open();
    const content = draft.currentValues._default;
    const [fieldConfig] = /** @type {any} */ (draft.fields[4]).fields;

    content['links.0.url'] = 'second';
    resetField({
      draft,
      locale: '_default',
      fieldConfig,
      keyPath: 'links.0.url',
      action: 'restore',
    });

    expect(content['links.0.url']).toBe('');
  });

  test('puts a removed object back with its own default value', async () => {
    await initTestConfig({
      collections: [
        {
          name: 'posts',
          folder: 'content/posts',
          fields: [
            {
              name: 'media',
              widget: 'object',
              required: false,
              default: { type: 'video', src: 'default.mp4' },
              types: ['image', 'video'].map((name) => ({
                name,
                fields: [
                  { name: 'src', widget: 'string' },
                  { name: 'alt', widget: 'string' },
                ],
              })),
            },
          ],
        },
      ],
    });
    register(() => ({ 'media.alt': 'Provided' }));

    const draft = await open();
    const content = draft.currentValues._default;
    const [fieldConfig] = draft.fields;

    const expected = {
      'media.type': 'video',
      'media.src': 'default.mp4',
      'media.alt': 'Provided',
    };

    expect(content).toMatchObject(expected);

    Object.keys(content).forEach((key) => delete content[key]);
    content.media = null;
    resetField({ draft, locale: '_default', fieldConfig, keyPath: 'media', action: 'restore' });

    expect(content).toMatchObject(expected);
    expect(content).not.toHaveProperty(['media']);
  });

  test('ignores the values of another variable type', async () => {
    register(() => ({ block: { type: 'image', src: 'a.png' } }));

    const draft = await open();
    const content = draft.currentValues._default;
    const fieldConfig = /** @type {any} */ (draft.fields.at(-1));

    delete content['block.src'];
    content['block.type'] = 'text';
    content['block.body'] = 'typed';
    resetField({ draft, locale: '_default', fieldConfig, keyPath: 'block', action: 'restore' });

    expect(content['block.body']).toBe('B');
    expect(content).not.toHaveProperty(['block.src']);
  });
});

describe('duplicateDraft()', () => {
  test('runs the providers again and takes their values for Hidden fields only', async () => {
    let count = 0;

    register(() => {
      count += 1;

      return { title: `t${count}`, secret: `s${count}` };
    });

    const draft = await open();
    const entryDraft = /** @type {any} */ ({ current: draft });

    draft.currentValues._default.title = 'mine';

    const duplicate = await duplicateDraft(entryDraft);

    expect(duplicate?.currentValues._default).toMatchObject({ title: 'mine', secret: 's2' });
    expect(duplicate?.defaultValues?._default).toMatchObject({ title: 't2', secret: 's2' });
  });

  test('gives up if the draft is replaced while the providers run', async () => {
    const draft = await open();
    const entryDraft = /** @type {any} */ ({ current: draft });

    register(() => {
      entryDraft.current = /** @type {any} */ ({});

      return {};
    });

    expect(await duplicateDraft(entryDraft)).toBeUndefined();
  });

  test('gives up if the editor is closed while the providers run', async () => {
    const draft = await open();
    const entryDraft = /** @type {any} */ ({ current: draft });
    const controller = new AbortController();
    /** @type {AbortSignal | undefined} */
    let givenSignal;

    register(({ signal }) => {
      givenSignal = signal;
      controller.abort();

      return {};
    });

    expect(await duplicateDraft(entryDraft, { signal: controller.signal })).toBeUndefined();
    expect(givenSignal).toBe(controller.signal);
    // The draft is kept
    expect(entryDraft.current).toBe(draft);
  });
});

describe('with i18n', () => {
  beforeEach(async () => {
    await initTestConfig({
      i18n: {
        structure: 'multiple_files',
        locales: ['en', 'fr', 'de'],
        initial_locales: ['en', 'fr'],
      },
      collections: [
        {
          name: 'posts',
          folder: 'content/posts',
          i18n: true,
          fields: [
            { name: 'title', widget: 'string', i18n: true },
            { name: 'code', widget: 'string', i18n: 'duplicate' },
            { name: 'note', widget: 'string' },
            { name: 'secret', widget: 'hidden', i18n: 'duplicate', default: '' },
            { name: 'path', widget: 'hidden', i18n: true, default: '' },
            {
              name: 'items',
              widget: 'list',
              i18n: true,
              fields: [
                { name: 'label', widget: 'string', i18n: true },
                { name: 'key', widget: 'string', i18n: 'duplicate' },
                { name: 'ref', widget: 'hidden', i18n: true, default: 'config' },
              ],
            },
            {
              name: 'extra',
              widget: 'object',
              i18n: true,
              required: false,
              fields: [
                { name: 'label', widget: 'string', i18n: true },
                { name: 'hint', widget: 'hidden', i18n: true },
              ],
            },
            {
              name: 'media',
              widget: 'object',
              i18n: true,
              required: false,
              types: ['image', 'video'].map((name) => ({
                name,
                fields: [
                  { name: 'src', widget: 'string', i18n: true },
                  { name: 'mark', widget: 'hidden', i18n: true },
                ],
              })),
            },
            {
              name: 'plain',
              widget: 'object',
              i18n: true,
              fields: [
                { name: 'type', widget: 'string', i18n: true },
                { name: 'other', widget: 'string', i18n: true },
              ],
            },
            {
              name: 'shared',
              widget: 'object',
              i18n: true,
              required: false,
              fields: [
                { name: 'text', widget: 'string', i18n: true },
                { name: 'dup', widget: 'string', i18n: 'duplicate' },
                { name: 'sync', widget: 'string', i18n: 'sync' },
                {
                  name: 'rows',
                  widget: 'list',
                  i18n: 'duplicate',
                  fields: [{ name: 'cell', widget: 'string' }],
                },
                { name: 'words', widget: 'list', i18n: 'duplicate' },
                {
                  name: 'kind',
                  widget: 'object',
                  i18n: true,
                  types: ['a', 'b'].map((name) => ({
                    name,
                    fields: [{ name: 'dup', widget: 'string', i18n: 'duplicate' }],
                  })),
                },
              ],
            },
            {
              name: 'blocks',
              widget: 'list',
              i18n: true,
              types: [
                {
                  name: 'text',
                  fields: [
                    { name: 'body', widget: 'string', i18n: true },
                    { name: 'key', widget: 'string', i18n: 'duplicate' },
                  ],
                },
                { name: 'quote', fields: [{ name: 'body', widget: 'string', i18n: true }] },
              ],
            },
            { name: 'pairs', widget: 'keyvalue', i18n: 'duplicate_keys' },
            {
              name: 'outer',
              widget: 'object',
              i18n: 'duplicate',
              required: false,
              fields: [
                {
                  name: 'inner',
                  widget: 'object',
                  i18n: true,
                  required: false,
                  fields: [{ name: 'dup', widget: 'string', i18n: 'duplicate' }],
                },
              ],
            },
            {
              name: 'cover',
              widget: 'object',
              i18n: true,
              default: { type: 'image' },
              types: [
                {
                  name: 'image',
                  fields: [
                    { name: 'mark', widget: 'hidden', i18n: true },
                    { name: 'src', widget: 'string', i18n: 'duplicate' },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
  });

  /** Register a provider giving locale-specific values. */
  const registerLocalized = () => {
    register(({ locale }) => ({
      title: `Title ${locale}`,
      code: `code-${locale}`,
      note: `note-${locale}`,
      secret: `secret-${locale}`,
      path: { root: `/${locale}` },
      items: [{ label: `label-${locale}`, key: `key-${locale}` }],
    }));
  };

  test('follows the i18n options', async () => {
    registerLocalized();

    const draft = await open();

    expect(draft.currentValues.en).toMatchObject({ title: 'Title en', code: 'code-en' });
    expect(draft.currentValues.fr).toMatchObject({
      title: 'Title fr',
      code: 'code-en',
      secret: 'secret-en',
      'items.0.label': 'label-fr',
      'items.0.key': 'key-en',
    });
    expect(draft.currentValues.fr).not.toHaveProperty('note');
    expect(Object.keys(draft.defaultValues)).toEqual(['en', 'fr', 'de']);
    expect(isDraftModified(draft)).toBe(false);
  });

  test('applies the values when a locale is enabled', async () => {
    registerLocalized();

    const draft = await open();

    toggleLocale({ draft, locale: 'de' });

    expect(draft.currentValues.de).toMatchObject({
      title: 'Title de',
      code: 'code-en',
      secret: 'secret-en',
      'path.root': '/de',
      'items.0.label': 'label-de',
      'items.0.key': 'key-en',
    });
    expect(draft.originalValues.de).toMatchObject({ title: 'Title de' });
  });

  describe('enabling a locale with Hidden fields in objects', () => {
    beforeEach(() => {
      register(({ locale }) => ({
        extra: { label: 'L', hint: `hint-${locale}` },
        media: { type: 'image', src: 'S', mark: `mark-${locale}` },
        // The type is given by the default value of the object
        'cover.mark': `cover-${locale}`,
      }));
    });

    test('applies the values to the same objects', async () => {
      const draft = await open();

      toggleLocale({ draft, locale: 'de' });

      expect(draft.currentValues.de).toMatchObject({
        'extra.hint': 'hint-de',
        'media.mark': 'mark-de',
        'cover.mark': 'cover-de',
      });
    });

    test('leaves out an object that is removed or of another type', async () => {
      const draft = await open();
      const { en } = draft.currentValues;

      ['extra.label', 'extra.hint'].forEach((key) => {
        delete en[key];
      });
      en.extra = null;
      en['media.type'] = 'video';
      en['media.mark'] = 'mine';

      toggleLocale({ draft, locale: 'de' });

      expect(draft.currentValues.de).toMatchObject({
        extra: null,
        'media.type': 'video',
        'media.mark': 'mine',
      });
      expect(draft.currentValues.de).not.toHaveProperty(['extra.hint']);
    });
  });

  test('gives the object of a duplicate no value meant for another type', async () => {
    register(() => ({ media: { type: 'image', mark: 'provided' } }));

    const draft = await open();
    const { en } = draft.currentValues;

    en['media.mark'] = 'mine';

    const same = await duplicateDraft(/** @type {any} */ ({ current: draft }));

    expect(same?.currentValues.en['media.mark']).toBe('provided');

    en['media.type'] = 'video';

    const other = await duplicateDraft(/** @type {any} */ ({ current: draft }));

    // The field has no default value, so it keeps the value of the original entry
    expect(other?.currentValues.en['media.mark']).toBe('mine');
  });

  test('gives the list items of a duplicate no values meant for other items', async () => {
    register(() => ({ items: [{ label: 'provided', ref: 'provided' }], path: 'provided' }));

    const draft = await open();
    const { en } = draft.currentValues;

    Object.assign(en, { 'items.0.label': 'mine', 'items.0.ref': 'mine', path: 'mine' });

    const duplicate = await duplicateDraft(/** @type {any} */ ({ current: draft }));

    expect(duplicate?.currentValues.en).toMatchObject({
      'items.0.label': 'mine',
      'items.0.ref': 'config',
      path: 'provided',
    });
  });

  test('restores an object with a plain subfield named like a type key', async () => {
    register(() => ({ plain: { type: 'q', other: 'o' } }));

    const draft = await open();
    const { en } = draft.currentValues;

    en['plain.type'] = 'changed';
    en['plain.other'] = 'changed';
    resetEntry({ draft, locale: 'en', action: 'restore' });

    expect(en).toMatchObject({ 'plain.type': 'q', 'plain.other': 'o' });
  });

  test('restores a subfield without the value given for another type', async () => {
    register(() => ({ media: { type: 'image', src: 'provided' } }));

    const draft = await open();
    const { en } = draft.currentValues;

    const args = {
      draft,
      locale: 'en',
      fieldConfig: /** @type {any} */ ({ name: 'src', widget: 'string', i18n: true }),
      keyPath: 'media.src',
      action: /** @type {const} */ ('restore'),
    };

    en['media.src'] = '';

    expect(canResetField({ ...args, valueMap: en })).toBe(true);

    en['media.type'] = 'video';

    expect(canResetField({ ...args, valueMap: en })).toBe(false);

    en['media.src'] = 'typed';
    resetField(args);

    expect(en['media.src']).toBe('');
  });

  describe('restoring an object removed in another locale', () => {
    const provided = {
      text: 'T',
      dup: 'D',
      sync: 'S',
      rows: [{ cell: '1' }, { cell: '2' }],
      kind: { type: 'a', dup: 'KD' },
    };

    /**
     * Open a draft with the `shared` object removed in French.
     * @returns {Promise<any>} Draft.
     */
    const openRemoved = async () => {
      register(() => ({ shared: provided }));

      const draft = await open();
      const { fr } = draft.currentValues;

      Object.keys(fr)
        .filter((key) => key.startsWith('shared.'))
        .forEach((key) => delete fr[key]);
      fr.shared = null;

      return draft;
    };

    /**
     * Change the values of the `shared` object in the default locale.
     * @param {any} draft Draft.
     */
    const editDefaultLocale = ({ currentValues: { en } }) => {
      en['shared.text'] = 'edited';
      en['shared.dup'] = 'edited';
      en['shared.sync'] = 'edited';
      en['shared.rows.0.cell'] = 'edited';
      delete en['shared.rows.1.cell'];
    };

    test('takes the shared values from the default locale', async () => {
      const draft = await openRemoved();

      editDefaultLocale(draft);
      draft.currentValues.en['shared.kind.dup'] = 'edited';
      draft.currentValues.fr.shared = null;
      resetEntry({ draft, locale: 'fr', action: 'restore' });

      const { en, fr } = draft.currentValues;

      expect(fr).toMatchObject({
        'shared.text': 'T',
        'shared.dup': 'edited',
        'shared.rows.0.cell': 'edited',
        'shared.kind.dup': 'edited',
      });
      expect(fr).not.toHaveProperty(['shared.rows.1.cell']);
      // An empty list is held as an array, which is a proxy in a draft
      expect(fr['shared.words']).toEqual([]);
      // Restoring a synced field restores it in every locale
      expect(en['shared.sync']).toBe('S');
      expect(fr['shared.sync']).toBe('S');
      expect(en['shared.text']).toBe('edited');
    });

    test('keeps the values the default locale has no counterpart for', async () => {
      const draft = await openRemoved();
      const { en, fr } = draft.currentValues;

      en['shared.kind.type'] = 'b';
      en['shared.kind.dup'] = 'other';
      fr.shared = null;
      resetEntry({ draft, locale: 'fr', action: 'restore' });

      expect(fr).toMatchObject({ 'shared.kind.type': 'a', 'shared.kind.dup': 'KD' });
    });

    test.each([
      [
        'removed there',
        (/** @type {any} */ { currentValues: { en } }) => {
          Object.keys(en)
            .filter((key) => key.startsWith('shared.'))
            .forEach((key) => delete en[key]);
          en.shared = null;
        },
      ],
      [
        'in a disabled locale',
        (/** @type {any} */ draft) => {
          delete draft.currentValues.en;
        },
      ],
    ])('keeps the values if the object of the default locale is %s', async (_label, remove) => {
      const draft = await openRemoved();

      remove(draft);
      draft.currentValues.fr.shared = null;
      resetEntry({ draft, locale: 'fr', action: 'restore' });

      expect(draft.currentValues.fr).toMatchObject({
        'shared.dup': 'D',
        'shared.rows.1.cell': '2',
        'shared.kind.dup': 'KD',
      });
    });
  });

  test('restores the values of each locale', async () => {
    registerLocalized();

    const draft = await open();

    draft.currentValues.fr.title = 'x';
    resetEntry({ draft, locale: 'fr', action: 'restore' });

    expect(draft.currentValues.fr.title).toBe('Title fr');

    draft.currentValues.en.code = 'x';
    resetEntry({ draft, locale: 'en', action: 'restore' });

    expect(draft.currentValues.fr.code).toBe('code-en');
  });

  test('takes a shared value only the default locale is given', async () => {
    register(({ locale }) => (locale === 'en' ? { code: 'C' } : {}));

    const draft = await open();

    expect(draft.currentValues.fr.code).toBe('C');
  });

  test('takes a shared value of a typed list item only the default locale is given', async () => {
    register(({ locale }) =>
      locale === 'en' ? { blocks: [{ type: 'text', body: 'B', key: 'K' }] } : {},
    );

    const draft = await open();

    expect(draft.currentValues.fr['blocks.0.key']).toBe('K');
  });

  test('follows the value the default locale takes from the entry template', async () => {
    vi.mocked(getEntryTemplate).mockReturnValueOnce(
      /** @type {any} */ ({
        content: { en: { cover: { type: 'image', src: 'Template' } } },
      }),
    );
    register(() => ({ 'cover.src': 'Provider' }));

    const { en, fr } = (await open({ templateId: 'x' })).currentValues;

    expect(en['cover.src']).toBe('Template');
    expect(fr['cover.src']).toBe('Template');
  });

  test('keeps the values of an object of another type than in the default locale', async () => {
    register(({ locale }) => ({
      shared: { dup: `D-${locale}`, kind: { type: locale === 'en' ? 'a' : 'b', dup: locale } },
    }));

    const { en, fr } = (await open()).currentValues;

    expect(en).toMatchObject({ 'shared.kind.type': 'a', 'shared.kind.dup': 'en' });
    expect(fr).toMatchObject({
      'shared.dup': 'D-en',
      'shared.kind.type': 'b',
      'shared.kind.dup': 'fr',
    });
  });

  test.each([
    [
      'the entry',
      (/** @type {any} */ draft) => {
        resetEntry({ draft, action: 'restore' });
      },
    ],
    [
      'the object',
      (/** @type {any} */ draft) => {
        resetField({
          draft,
          locale: 'en',
          keyPath: 'cover',
          fieldConfig: draft.fields.find((/** @type {any} */ { name }) => name === 'cover'),
          action: 'restore',
        });
      },
    ],
  ])(
    'keeps a shared value only the default locale is given on restoring %s',
    async (_, restore) => {
      register(({ locale }) => (locale === 'en' ? { cover: { type: 'image', src: 'C' } } : {}));

      const draft = await open();
      const { en, fr } = draft.currentValues;

      expect(fr['cover.src']).toBe('C');

      en['cover.src'] = 'edited';
      fr['cover.src'] = 'edited';
      restore(draft);

      expect(en['cover.src']).toBe('C');
      expect(fr['cover.src']).toBe('C');
    },
  );

  test('takes the keys of a KeyValue field only the default locale is given', async () => {
    register(({ locale }) => (locale === 'en' ? { pairs: { a: '1' } } : {}));

    const { en, fr } = (await open()).currentValues;

    expect(en['pairs.a']).toBe('1');
    expect(fr).toHaveProperty(['pairs.a'], '');
    expect(fr).not.toHaveProperty(['pairs.']);
  });

  test('keeps a shared value of an object the default locale doesn’t have on restoring', async () => {
    register(({ locale }) => ({ outer: { inner: locale === 'fr' ? { dup: 'D' } : null } }));

    const draft = await open();
    const { en, fr } = draft.currentValues;

    fr['outer.inner.dup'] = 'D';
    resetEntry({ draft, action: 'restore' });

    expect(en['outer.inner']).toBeNull();
    expect(fr).toHaveProperty(['outer.inner.dup']);
  });

  test('copies the shared values only once on restoring the entry', async () => {
    registerLocalized();

    const draft = await open();

    vi.mocked(getSnapshot).mockClear();
    resetEntry({ draft, action: 'restore' });

    expect(getSnapshot).toHaveBeenCalledOnce();
  });

  test('keeps the type of the list items only the default locale is given', async () => {
    register(({ locale }) =>
      locale === 'en'
        ? {
            blocks: [
              { type: 'text', body: 'B', key: 'K' },
              { type: 'quote', body: 'Q' },
            ],
          }
        : {},
    );

    const draft = await open();

    toggleLocale({ draft, locale: 'de' });

    const { fr, de } = draft.currentValues;
    const expected = { 'blocks.0.type': 'text', 'blocks.0.key': 'K', 'blocks.1.type': 'quote' };

    expect(fr).toMatchObject({ ...expected, 'blocks.0.body': '', 'blocks.1.body': '' });
    expect(de).toMatchObject(expected);

    resetField({
      draft,
      locale: 'en',
      keyPath: 'blocks',
      fieldConfig: draft.fields.find((/** @type {any} */ { name }) => name === 'blocks'),
      action: 'restore',
    });

    expect(fr).toMatchObject(expected);
    expect(de).toMatchObject(expected);
  });

  test('doesn’t bring back an object removed in another locale on restoring its subfield', async () => {
    register(() => ({ shared: { text: 'T', rows: [{ cell: '1' }] } }));

    const draft = await open();
    const { en, fr } = draft.currentValues;

    // This reaches French as well, so do it first
    en['shared.rows.0.cell'] = 'edited';
    Object.keys(fr)
      .filter((key) => key.startsWith('shared.'))
      .forEach((key) => delete fr[key]);
    fr.shared = null;

    resetField({
      draft,
      locale: 'en',
      keyPath: 'shared.rows',
      fieldConfig: draft.fields
        .find((/** @type {any} */ { name }) => name === 'shared')
        .fields.find((/** @type {any} */ { name }) => name === 'rows'),
      action: 'restore',
    });

    expect(en['shared.rows.0.cell']).toBe('1');
    expect(fr.shared).toBeNull();
    expect(Object.keys(fr).filter((key) => key.startsWith('shared.'))).toEqual([]);
  });
});

describe('with the `duplicate_if_empty` strategy', () => {
  /** @type {import('$lib/types/public').StringField} */
  const alt = { name: 'alt', widget: 'string', i18n: 'duplicate_if_empty' };
  const label = { name: 'label', widget: 'string', i18n: true };

  beforeEach(async () => {
    await initTestConfig({
      i18n: { structure: 'multiple_files', locales: ['en', 'fr', 'de'] },
      collections: [
        {
          name: 'posts',
          folder: 'content/posts',
          i18n: true,
          fields: [
            { name: 'title', widget: 'string', i18n: true },
            alt,
            { ...alt, name: 'own', default: 'config' },
            {
              name: 'photo',
              widget: 'object',
              i18n: true,
              required: false,
              fields: [
                alt,
                label,
                { name: 'credit', widget: 'object', i18n: true, fields: [alt, label] },
                {
                  name: 'license',
                  widget: 'object',
                  i18n: true,
                  types: [{ name: 'free', fields: [label] }],
                },
              ],
            },
            { name: 'gallery', widget: 'list', i18n: true, fields: [alt, label] },
          ],
        },
      ],
    });
  });

  test('restores the value given for the default locale only', async () => {
    register(
      ({ locale }) =>
        ({
          en: { alt: 'A', own: 'O', 'photo.alt': 'P' },
          fr: { alt: '', 'photo.label': '' },
          de: { 'photo.label': '' },
        })[locale],
    );

    const draft = await open();
    const { fr, de } = draft.currentValues;
    const expected = { alt: 'A', own: 'config', 'photo.alt': 'P' };

    expect(fr).toMatchObject(expected);
    expect(de).toMatchObject(expected);
    expect(canResetEntry({ draft, action: 'restore' })).toBe(false);

    Object.assign(fr, { alt: 'x', own: 'x', 'photo.alt': 'x', 'photo.label': 'x' });
    resetEntry({ draft, action: 'restore' });

    expect(fr).toMatchObject({ ...expected, 'photo.label': '' });
    expect(de).toMatchObject(expected);
  });

  test('restores a removed object with the values given for the default locale', async () => {
    register(({ locale }) => ({
      photo:
        locale === 'en'
          ? { alt: 'P', label: 'L', credit: { alt: 'C', label: 'M' } }
          : { label: `L ${locale}` },
    }));

    const draft = await open();
    const { fr } = draft.currentValues;

    const expected = {
      'photo.alt': 'P',
      'photo.label': 'L fr',
      'photo.credit.alt': 'C',
      'photo.credit.label': '',
    };

    expect(fr).toMatchObject(expected);

    Object.keys(fr)
      .filter((key) => key.startsWith('photo.'))
      .forEach((key) => delete fr[key]);
    fr.photo = null;

    resetField({
      draft,
      locale: 'fr',
      keyPath: 'photo',
      fieldConfig: draft.fields.find((/** @type {any} */ { name }) => name === 'photo'),
      action: 'restore',
    });

    expect(fr).toMatchObject(expected);
  });

  test('gives every locale the list items given for the default locale only', async () => {
    register(({ locale }) =>
      locale === 'en' ? { gallery: [{ alt: 'A', label: 'L' }, { label: 'M' }] } : {},
    );

    const draft = await open();

    const expected = {
      'gallery.0.alt': 'A',
      'gallery.0.label': '',
      'gallery.1.alt': '',
      'gallery.1.label': '',
    };

    expect(draft.currentValues.fr).toMatchObject(expected);
    expect(draft.currentValues.de).toMatchObject(expected);
  });
});

describe('with the `unset_optional_fields` output option', () => {
  beforeEach(async () => {
    /** @type {import('$lib/types/public').Field[]} */
    const subFields = [
      { name: 'key', widget: 'string', i18n: 'duplicate', required: false },
      { name: 'label', widget: 'string', i18n: true, required: false },
      { name: 'size', widget: 'string', i18n: true, required: false, default: 'small' },
    ];

    await initTestConfig({
      output: { unset_optional_fields: true },
      i18n: { structure: 'multiple_files', locales: ['en', 'fr'] },
      collections: [
        {
          name: 'posts',
          folder: 'content/posts',
          i18n: true,
          fields: [
            { name: 'title', widget: 'string', i18n: true },
            { name: 'rows', widget: 'list', i18n: true, required: false, fields: subFields },
            {
              name: 'badge',
              widget: 'object',
              i18n: true,
              required: false,
              fields: [
                { name: 'label', widget: 'string', i18n: true, required: false },
                {
                  name: 'key',
                  widget: 'string',
                  i18n: 'duplicate',
                  required: false,
                  default: 'k',
                },
              ],
            },
            {
              name: 'promo',
              widget: 'object',
              i18n: 'duplicate',
              required: false,
              fields: [
                { name: 'label', widget: 'string', i18n: true },
                {
                  name: 'media',
                  widget: 'object',
                  required: false,
                  types: [
                    { name: 'photo', fields: [{ name: 'alt', widget: 'string', i18n: true }] },
                  ],
                },
              ],
            },
            { name: 'tags', widget: 'list', i18n: 'duplicate', required: false },
            {
              name: 'refs',
              widget: 'list',
              i18n: 'duplicate',
              required: false,
              fields: [
                { name: 'id', widget: 'hidden', i18n: true },
                { name: 'text', widget: 'string', required: false },
              ],
            },
            {
              name: 'link',
              widget: 'object',
              i18n: true,
              required: false,
              types: [
                { name: 'plain' },
                {
                  name: 'full',
                  fields: [{ name: 'rel', widget: 'string', i18n: true, default: 'none' }],
                },
              ],
            },
            { name: 'card', widget: 'object', i18n: true, required: false, fields: subFields },
          ],
        },
      ],
    });
  });

  test('gives every locale the items whose paired subfield is left unset', async () => {
    register(({ locale }) =>
      locale === 'en'
        ? { rows: [{ label: 'A' }, { key: 'K', label: 'B' }, { label: 'C' }], tags: ['t'] }
        : {},
    );

    const { en, fr } = (await open()).currentValues;

    expect(unflattenMap({ ...en }).rows).toHaveLength(3);
    expect(unflattenMap({ ...fr })).toMatchObject({ rows: [{}, { key: 'K' }, {}], tags: ['t'] });
  });

  test('applies the `default` options in an object added to hold a value', async () => {
    register(() => ({ 'card.label': 'L' }));

    const draft = await open();
    const expected = { 'card.label': 'L', 'card.size': 'small' };

    expect(draft.currentValues.en).toMatchObject(expected);
    expect(draft.currentValues.fr).toMatchObject(expected);
    expect(draft.currentValues.en).not.toHaveProperty('card.key');
    expect(canResetEntry({ draft, action: 'restore' })).toBe(false);
  });

  test('applies the `default` option of a duplicated field if only the locale has the object', async () => {
    register(({ locale }) => (locale === 'en' ? {} : { 'badge.label': 'L' }));

    const draft = await open();

    expect(draft.currentValues.en).not.toHaveProperty(['badge.key']);
    expect(draft.currentValues.fr).toMatchObject({ 'badge.label': 'L', 'badge.key': 'k' });
    expect(canResetEntry({ draft, action: 'restore' })).toBe(false);

    const { fr } = draft.currentValues;

    delete fr['badge.label'];
    delete fr['badge.key'];
    resetEntry({ draft, action: 'restore' });
    expect(fr).toMatchObject({ 'badge.label': 'L', 'badge.key': 'k' });
  });

  test('keeps an object given as removed', async () => {
    register(() => ({ card: null }));

    const { en } = (await open()).currentValues;

    expect(Object.keys(en).filter((key) => key.startsWith('card.'))).toEqual([]);
  });

  test('gives every locale the items with nothing but a translatable Hidden value', async () => {
    register(({ locale }) => (locale === 'en' ? { refs: [{ id: '1' }] } : {}));

    const { fr } = (await open()).currentValues;

    expect(fr['refs.0']).toEqual({});
  });

  test('applies the `default` options of the given variable type', async () => {
    register(({ locale }) => ({ link: { type: locale === 'en' ? 'full' : 'plain' } }));

    const { en, fr } = (await open()).currentValues;

    expect(en).toMatchObject({ 'link.type': 'full', 'link.rel': 'none' });
    expect(fr['link.type']).toBe('plain');
    expect(fr).not.toHaveProperty(['link.rel']);
  });

  test('keeps the variable type of an object the default locale is not given', async () => {
    register(({ locale }) =>
      locale === 'en' ? {} : { promo: { label: 'L', media: { type: 'photo', alt: 'A' } } },
    );

    const draft = await open();
    const { en, fr } = draft.currentValues;
    const keyPath = 'promo';

    const fieldConfig = /** @type {import('$lib/types/public').Field} */ (
      getField({ collectionName: 'posts', keyPath, valueMap: en })
    );

    Object.assign(fr, { 'promo.media.type': 'photo', 'promo.media.alt': 'A' });
    resetField({ draft, keyPath, locale: 'en', fieldConfig, action: 'set' });

    expect(en).toHaveProperty(['promo.label']);
    expect(fr).toMatchObject({ 'promo.media.type': 'photo', 'promo.media.alt': 'A' });
  });
});
