// @vitest-environment happy-dom

import { beforeAll, describe, expect, test, vi } from 'vitest';

import { createReferenceGetter } from '$lib/services/api/preview-references';
import { createMockEntry, initTestConfig, setEntries } from '$lib/test/config';

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));

const jane = createMockEntry({
  slug: 'jane',
  folder: 'content/authors',
  content: {
    en: { name: 'Jane', bio: 'Writer', photo: '/jane.jpg', 'address.city': 'Tokyo' },
    fr: { name: 'Jane', bio: 'Autrice' },
  },
});

/**
 * Get what the `author` field refers to.
 * @param {object} args Arguments.
 * @param {string} args.locale Locale.
 * @param {string} args.author Field value.
 * @param {any[]} [args.pendingEntries] Entries not yet among the saved ones.
 * @returns {any} Content.
 */
const getAuthor = ({ locale, author, pendingEntries }) =>
  createReferenceGetter({
    locale,
    getFieldArgs: { collectionName: 'posts', valueMap: { author } },
    pendingEntries,
  })('author');

describe('createReferenceGetter() with a real configuration', () => {
  beforeAll(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    await initTestConfig({
      i18n: { structure: 'single_file', locales: ['en', 'fr'], default_locale: 'en' },
      collections: /** @type {any} */ ([
        {
          name: 'posts',
          folder: 'content/posts',
          i18n: true,
          fields: [
            { name: 'title', widget: 'string', i18n: true },
            {
              name: 'author',
              widget: 'relation',
              collection: 'authors',
              value_field: '{{slug}}',
              i18n: 'duplicate',
            },
          ],
        },
        {
          name: 'authors',
          folder: 'content/authors',
          i18n: true,
          fields: [
            { name: 'name', widget: 'string', i18n: true },
            { name: 'bio', widget: 'string', i18n: true },
            { name: 'photo', widget: 'image' },
            {
              name: 'address',
              widget: 'object',
              fields: [{ name: 'city', widget: 'string' }],
            },
          ],
        },
      ]),
    });
    setEntries([jane]);
  });

  test('includes the fields only stored in the default locale', () => {
    expect(getAuthor({ locale: 'fr', author: 'jane' })).toEqual({
      name: 'Jane',
      bio: 'Autrice',
      photo: '/jane.jpg',
      address: { city: 'Tokyo' },
    });
    expect(getAuthor({ locale: 'en', author: 'jane' }).bio).toBe('Writer');
  });

  test('finds an entry that hasn’t been saved yet', () => {
    const entry = createMockEntry({
      slug: 'ada',
      folder: 'content/authors',
      content: { en: { name: 'Ada' } },
    });

    expect(getAuthor({ locale: 'en', author: 'ada' })).toBeUndefined();
    expect(
      getAuthor({
        locale: 'en',
        author: 'ada',
        pendingEntries: [{ collectionName: 'authors', entry }],
      }),
    ).toEqual({ name: 'Ada' });
  });

  test('takes the edited version of an entry over the saved one', () => {
    const entry = {
      ...jane,
      locales: {
        ...jane.locales,
        en: { ...jane.locales.en, content: { name: 'Jane Doe' } },
      },
    };

    expect(
      getAuthor({
        locale: 'en',
        author: 'jane',
        pendingEntries: [{ collectionName: 'authors', entry }],
      }),
    ).toEqual({ name: 'Jane Doe' });
  });
});
