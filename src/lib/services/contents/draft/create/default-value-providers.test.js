// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

import { defaultValueProviderRegistry } from '$lib/services/api/registries';
import { getCollection } from '$lib/services/contents/collection';
import { getCollectionFile } from '$lib/services/contents/collection/files';
import { buildDraft } from '$lib/services/contents/draft/create';
import {
  getMatchingDefaultValueProviders,
  runDefaultValueProviders,
} from '$lib/services/contents/draft/create/default-value-providers';
import { user } from '$lib/services/user/account.svelte';
import { createMockEntry, initTestConfig, setEntries } from '$lib/test/config';

/**
 * @import { CustomDefaultValueProvider } from '$lib/types/public';
 */

/**
 * Register a provider.
 * @param {CustomDefaultValueProvider['getValues']} getValues Function returning the values.
 * @param {Partial<CustomDefaultValueProvider>} [options] Other options.
 */
const register = (getValues, options = {}) => {
  defaultValueProviderRegistry.add({ ...options, getValues });
};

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
      {
        name: 'posts',
        folder: 'content/posts',
        fields: [
          { name: 'title', widget: 'string' },
          {
            name: 'author',
            widget: 'object',
            fields: [
              { name: 'name', widget: 'string', default: 'Nobody' },
              { name: 'team', widget: 'string', default: 'none' },
            ],
          },
        ],
      },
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
  user.account = undefined;
});

describe('getMatchingDefaultValueProviders()', () => {
  test('matches the collection and file', () => {
    /**
     * Give nothing.
     * @returns {null} Nothing.
     */
    const getValues = () => null;
    const all = { getValues };
    const posts = { collection: 'posts', getValues };
    const about = { collection: 'pages', file: 'about', getValues };

    [all, posts, about].forEach((provider) => defaultValueProviderRegistry.add(provider));

    expect(getMatchingDefaultValueProviders({ collectionName: 'posts' })).toEqual([all, posts]);
    expect(
      getMatchingDefaultValueProviders({ collectionName: 'pages', fileName: 'about' }),
    ).toEqual([all, about]);
    expect(getMatchingDefaultValueProviders({ collectionName: 'pages', fileName: 'home' })).toEqual(
      [all],
    );
  });
});

describe('runDefaultValueProviders()', () => {
  test('gives nothing to wait for if no provider applies', () => {
    register(() => ({}), { collection: 'pages' });

    expect(
      runDefaultValueProviders({ collection: getPosts(), signal: new AbortController().signal }),
    ).toBeUndefined();
  });

  test('gives the arguments, with only the public user properties', async () => {
    const getValues = vi.fn();
    const { signal } = new AbortController();

    user.account = /** @type {any} */ ({
      login: 'jane',
      name: null,
      token: 'secret',
      email: 'j@example.com',
    });
    register(getValues);

    await runDefaultValueProviders({ collection: getPosts(), signal });

    expect(getValues).toHaveBeenCalledWith({
      locale: '_default',
      defaultLocale: '_default',
      collection: 'posts',
      file: undefined,
      user: { login: 'jane', name: '', email: 'j@example.com' },
      getEntries: expect.any(Function),
      signal,
    });
  });

  test('gives empty user properties when signed out', async () => {
    const getValues = vi.fn();
    const collection = /** @type {any} */ (getCollection('pages'));

    register(getValues);

    await runDefaultValueProviders({
      collection,
      collectionFile: getCollectionFile(collection, 'about'),
      signal: new AbortController().signal,
    });

    expect(getValues).toHaveBeenCalledWith(
      expect.objectContaining({ file: 'about', user: { login: '', name: '', email: '' } }),
    );
  });

  test('gives copies of the entries of a collection', async () => {
    const content = { title: 'A', 'author.name': 'x' };
    /** @type {any} */
    let entries;

    setEntries([createMockEntry({ slug: 'a', content: { _default: content } })]);
    register(async ({ getEntries }) => {
      entries = await getEntries('posts');
      entries[0].data.author.name = 'changed';

      await expect(getEntries('nope')).rejects.toThrow('Collection "nope" not found');

      return undefined;
    });

    await open();

    expect(entries).toEqual([
      { slug: 'a', data: { title: 'A', author: { name: 'changed' } }, i18n: {} },
    ]);
    expect(content['author.name']).toBe('x');
  });

  test('gives the entries of a localized file collection', async () => {
    await initTestConfig({
      i18n: { structure: 'multiple_files', locales: ['en', 'fr'] },
      collections: [
        {
          name: 'pages',
          i18n: true,
          files: [
            {
              name: 'about',
              file: 'content/about.{{locale}}.md',
              i18n: true,
              fields: [{ name: 'title', i18n: true }],
            },
          ],
        },
      ],
    });
    setEntries([
      createMockEntry({
        slug: 'about',
        entry: {
          locales: {
            en: { slug: 'about', path: 'content/about.en.md', content: { title: 'About' } },
            fr: { slug: 'about', path: 'content/about.fr.md', content: { title: 'À propos' } },
          },
        },
      }),
    ]);

    /** @type {any} */
    let entries;

    register(async ({ getEntries }) => {
      entries = await getEntries('pages');

      return undefined;
    });

    const { cmsConfigErrors } = await import('$lib/services/config');

    expect(cmsConfigErrors.current).toEqual([]);

    const collection = /** @type {any} */ (getCollection('pages'));

    await runDefaultValueProviders({
      collection,
      collectionFile: getCollectionFile(collection, 'about'),
      signal: new AbortController().signal,
    });

    expect(entries).toEqual([
      { slug: 'about', data: { title: 'About' }, i18n: { fr: { data: { title: 'À propos' } } } },
    ]);

    // An entry can lack the default locale
    setEntries([
      createMockEntry({
        slug: 'about',
        entry: {
          locales: { fr: { slug: 'about', path: 'content/about.fr.md', content: {} } },
        },
      }),
    ]);

    await runDefaultValueProviders({
      collection,
      collectionFile: getCollectionFile(collection, 'about'),
      signal: new AbortController().signal,
    });

    expect(entries).toEqual([{ slug: 'about', data: {}, i18n: { fr: { data: {} } } }]);
  });

  test('merges the results, the later providers winning, and copies the values', async () => {
    const shared = ['a'];

    register(async () => ({ title: 'first', weight: 1, 'author.name': 'A', tags: ['1', '2'] }));
    register(() => ({ title: 'second', author: { team: 'T', name: undefined }, tags: shared }));
    register(() => ({ weight: undefined, 'links.0.url': 'u' }));
    register(() => null);

    const values = await runDefaultValueProviders({
      collection: getPosts(),
      signal: new AbortController().signal,
    });

    expect(values?._default).toEqual({
      title: 'second',
      weight: 1,
      author: { team: 'T' },
      tags: ['a'],
      links: [{ url: 'u' }],
    });
    expect(values?._default.tags).not.toBe(shared);
  });

  test('skips a failing provider and warns about an unsupported result', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    register(() => {
      throw new Error('sync');
    });
    register(async () => {
      throw new Error('async');
    });
    // Neither can be stored in an entry, but the other values are kept
    register(() => ({ title: register, 'author.name': new Date(), 'author.team': 'kept' }));
    register(() => /** @type {any} */ ('x'));
    register(() => ({ title: 'ok' }));

    const draft = await open();

    expect(draft.currentValues._default.title).toBe('ok');
    expect(draft.currentValues._default).toMatchObject({
      'author.name': 'Nobody',
      'author.team': 'kept',
    });
    expect(error).toHaveBeenCalledTimes(2);

    ['title', 'author.name'].forEach((keyPath) => {
      expect(warn).toHaveBeenCalledWith(
        `A default value provider gave an unsupported value: ${keyPath}`,
        expect.any(TypeError),
      );
    });

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('unsupported'), 'x');
  });

  test('doesn’t report the error of an aborted run', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const controller = new AbortController();

    controller.abort();
    register(async () => {
      throw new Error('aborted');
    });

    await runDefaultValueProviders({ collection: getPosts(), signal: controller.signal });

    expect(error).not.toHaveBeenCalled();
  });
});
