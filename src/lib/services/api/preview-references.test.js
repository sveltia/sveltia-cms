// @ts-nocheck
import { Map as ImmutableMap } from 'immutable';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { warnDeprecation } from '$lib/services/config/deprecations';

import { createReferenceGetter, getMetaData, getMetaDataPath } from './preview-references';

// Mock dependencies using vi.hoisted()
const {
  mockGetField,
  mockGetEntriesByCollection,
  mockGetCollectionFileEntry,
  mockGetEntryOptions,
  mockGetCollection,
} = vi.hoisted(() => ({
  mockGetCollection: vi.fn(),
  mockGetField: vi.fn(() => ({ widget: 'text' })),
  mockGetEntriesByCollection: vi.fn(() => []),
  mockGetCollectionFileEntry: vi.fn(),
  // Resolve a `{{slug}}` or bare field name `value_field` like the Relation field does
  mockGetEntryOptions: vi.fn(({ locale, fieldConfig, refEntry }) => {
    const { value_field: valueField = '{{slug}}' } = fieldConfig;

    const value =
      valueField === '{{slug}}' ? refEntry.slug : refEntry.locales[locale]?.content?.[valueField];

    return [{ label: value, value, searchValue: value }];
  }),
}));

vi.mock('$lib/services/config/deprecations');
vi.mock('$lib/services/contents/collection', () => ({
  getCollection: mockGetCollection,
}));

vi.mock('$lib/services/contents/collection/entries', () => ({
  getEntriesByCollection: mockGetEntriesByCollection,
}));

vi.mock('$lib/services/contents/collection/files', () => ({
  getCollectionFileEntry: mockGetCollectionFileEntry,
}));

vi.mock('$lib/services/contents/entry/fields', () => ({
  getField: mockGetField,
  isFieldMultiple: vi.fn(({ multiple }) => !!multiple),
}));

vi.mock('$lib/services/contents/fields/relation/helpers', () => ({
  getEntryOptions: mockGetEntryOptions,
  withPendingEntries: vi.fn((entries) => entries),
}));

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));

describe('preview references', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockGetField.mockReturnValue({ widget: 'text' });
    mockGetEntriesByCollection.mockReturnValue([]);
  });

  describe('getMetaDataPath', () => {
    it('should drop the index of a missing or non-List parent field', () => {
      mockGetField.mockReturnValue(undefined);

      expect(
        getMetaDataPath({ getFieldArgs: { collectionName: 'posts' }, keyPath: 'unknown.0.name' }),
      ).toEqual(['unknown', 'name']);
    });

    it('should keep a numeric top-level field name', () => {
      expect(
        getMetaDataPath({ getFieldArgs: { collectionName: 'posts' }, keyPath: '2024.author' }),
      ).toEqual(['2024', 'author']);
      expect(mockGetField).not.toHaveBeenCalled();
    });
  });

  describe('getMetaData', () => {
    it('should return empty metadata when no relation fields', () => {
      mockGetField.mockReturnValueOnce({ widget: 'text' });

      const result = getMetaData({
        locale: 'en',
        getFieldArgs: {
          collectionName: 'posts',
          fileName: undefined,
          valueMap: {},
          isIndexFile: false,
        },
      });

      expect(result instanceof ImmutableMap).toBe(true);
    });

    it.each([
      ['the default locale of the referenced collection', { en: { content: { name: 'Jane' } } }],
      ['the content without i18n', { _default: { content: { name: 'Jane' } } }],
    ])('should fall back to %s for an entry without content in the locale', (_label, locales) => {
      mockGetField.mockReturnValueOnce({
        widget: 'relation',
        collection: 'authors',
        value_field: '{{slug}}',
      });
      mockGetEntriesByCollection.mockReturnValueOnce([{ slug: 'jane', locales }]);
      mockGetCollection.mockReturnValueOnce({ _i18n: { defaultLocale: 'en' } });

      const result = getMetaData({
        locale: 'fr',
        getFieldArgs: { collectionName: 'posts', valueMap: { author: 'jane' } },
      });

      expect(result.toJS()).toEqual({ author: { authors: { jane: { name: 'Jane' } } } });
    });

    it('should leave the metadata empty for an entry without content in any locale', () => {
      mockGetField.mockReturnValueOnce({
        widget: 'relation',
        collection: 'authors',
        value_field: '{{slug}}',
      });
      mockGetEntriesByCollection.mockReturnValueOnce([{ slug: 'jane', locales: { de: {} } }]);

      const result = getMetaData({
        locale: 'fr',
        getFieldArgs: { collectionName: 'posts', valueMap: { author: 'jane' } },
      });

      expect(result.toJS()).toEqual({ author: { authors: { jane: undefined } } });
    });

    it('should leave out a value of a `collections` field that no entry matches', () => {
      mockGetField.mockReturnValueOnce({ widget: 'relation', collections: ['authors'] });
      mockGetEntriesByCollection.mockReturnValueOnce([]);

      const result = getMetaData({
        locale: 'en',
        getFieldArgs: { collectionName: 'posts', valueMap: { author: 'authors/nobody' } },
      });

      expect(result.toJS()).toEqual({});
    });

    it('should ignore missing field definitions when building metadata', () => {
      mockGetField.mockReturnValueOnce(undefined);

      const result = getMetaData({
        locale: 'en',
        getFieldArgs: {
          collectionName: 'posts',
          fileName: undefined,
          valueMap: { relatedPost: 'related-post' },
          isIndexFile: false,
        },
      });

      expect(result instanceof ImmutableMap).toBe(true);
      expect(result.size).toBe(0);
    });

    it('should populate metadata for relation fields', () => {
      const mockRefEntry = {
        slug: 'related-post',
        locales: { en: { content: { title: 'Related Post Title' } } },
      };

      mockGetField.mockReturnValueOnce({
        widget: 'relation',
        collection: 'posts',
        value_field: '{{slug}}',
      });
      // @ts-ignore
      mockGetEntriesByCollection.mockReturnValueOnce([mockRefEntry]);

      const result = getMetaData({
        locale: 'en',
        getFieldArgs: {
          collectionName: 'posts',
          fileName: undefined,
          valueMap: { relatedPost: 'related-post' },
          isIndexFile: false,
        },
      });

      expect(result instanceof ImmutableMap).toBe(true);
    });

    it('should look up referenced entries once per entry list, keeping the first match', () => {
      const first = { slug: 'dup', locales: { en: { content: { title: 'First' } } } };
      const second = { slug: 'dup', locales: { en: { content: { title: 'Second' } } } };
      const refEntries = [first, second];

      /**
       * Build the metadata of an entry referencing `dup`.
       * @returns {any} Metadata as a plain object.
       */
      const build = () => {
        mockGetField.mockReturnValueOnce({
          widget: 'relation',
          collection: 'posts',
          value_field: '{{slug}}',
        });
        // @ts-ignore
        mockGetEntriesByCollection.mockReturnValueOnce(refEntries);

        return getMetaData({
          locale: 'en',
          getFieldArgs: {
            collectionName: 'posts',
            fileName: undefined,
            valueMap: { relatedPost: 'dup' },
            isIndexFile: false,
          },
        }).toJS();
      };

      expect(build().relatedPost.posts.dup.title).toBe('First');
      // Answered from the lookup table cached with the entry list
      expect(build().relatedPost.posts.dup.title).toBe('First');
    });

    it('should key referenced entries by the values the `value_field` template resolves to', () => {
      const alice = {
        slug: 'alice',
        locales: { en: { content: { 'name.first': 'Alice', 'tags.0': 'a', 'tags.1': 'b' } } },
      };

      const bob = { slug: 'bob', locales: { en: { content: { 'name.first': 'Bob' } } } };

      const field = {
        widget: 'relation',
        collection: 'authors',
        value_field: '{{locale}}/{{fields.name.first}}-{{tags.*}}',
      };

      // The parent key path `authors` of a value resolves to the Relation field too
      mockGetField.mockReturnValue(field);
      mockGetEntriesByCollection.mockReturnValueOnce([alice, bob]);
      // What the Relation field stores, including one value per list item
      mockGetEntryOptions
        .mockReturnValueOnce([{ value: 'en/Alice-a' }, { value: 'en/Alice-b' }])
        .mockReturnValueOnce([{ value: 'en/Bob-' }]);

      const result = getMetaData({
        locale: 'en',
        getFieldArgs: {
          collectionName: 'posts',
          fileName: undefined,
          valueMap: { 'authors.0': 'en/Alice-b', 'authors.1': 'en/Bob-', 'authors.2': 'missing' },
          isIndexFile: false,
        },
      }).toJS();

      expect(mockGetEntryOptions).toHaveBeenCalledWith({
        locale: 'en',
        fieldConfig: field,
        refEntry: alice,
      });
      // The referenced entry’s data is nested, not flattened
      expect(result.authors.authors['en/Alice-b'].name.first).toBe('Alice');
      expect(result.authors.authors['en/Bob-'].name.first).toBe('Bob');
      expect(result.authors.authors['en/Bob-']).not.toHaveProperty(['name.first']);
      expect(result.authors.authors.missing).toBeUndefined();
    });

    it('should match a numeric stored value against the string option value', () => {
      const entry = { slug: 'one', locales: { en: { content: { id: 1, title: 'One' } } } };
      const field = { widget: 'relation', collection: 'items', value_field: 'id' };

      mockGetField.mockReturnValueOnce(field);
      mockGetEntriesByCollection.mockReturnValueOnce([entry]);
      mockGetEntryOptions.mockReturnValueOnce([{ value: '1' }]);

      const result = getMetaData({
        locale: 'en',
        getFieldArgs: {
          collectionName: 'posts',
          fileName: undefined,
          valueMap: { item: 1 },
          isIndexFile: false,
        },
      }).toJS();

      expect(result.item.items[1].title).toBe('One');
    });

    it('should handle multiple relation fields', () => {
      const mockRefEntry1 = {
        slug: 'post-1',
        locales: { en: { content: { title: 'Post 1' } } },
      };

      const mockRefEntry2 = {
        slug: 'author-1',
        locales: { en: { content: { name: 'Author 1' } } },
      };

      mockGetField
        .mockReturnValueOnce({
          widget: 'relation',
          collection: 'posts',
          value_field: '{{slug}}',
        })
        .mockReturnValueOnce({
          widget: 'relation',
          collection: 'authors',
          value_field: '{{slug}}',
        });

      mockGetEntriesByCollection
        .mockReturnValueOnce([mockRefEntry1])
        .mockReturnValueOnce([mockRefEntry2]);

      const result = getMetaData({
        locale: 'en',
        getFieldArgs: {
          collectionName: 'posts',
          fileName: undefined,
          valueMap: { relatedPost: 'post-1', author: 'author-1' },
          isIndexFile: false,
        },
      });

      expect(result instanceof ImmutableMap).toBe(true);
    });

    it('should use cached entries when multiple relation fields reference same collection', () => {
      const mockRefEntry1 = {
        slug: 'post-1',
        locales: { en: { content: { title: 'Post 1' } } },
      };

      const mockRefEntry2 = {
        slug: 'post-2',
        locales: { en: { content: { title: 'Post 2' } } },
      };

      mockGetField
        .mockReturnValueOnce({
          widget: 'relation',
          collection: 'posts',
          value_field: '{{slug}}',
        })
        .mockReturnValueOnce({
          widget: 'relation',
          collection: 'posts',
          value_field: '{{slug}}',
        });

      // Should only be called once - second field uses cache
      mockGetEntriesByCollection.mockReturnValueOnce([mockRefEntry1, mockRefEntry2]);

      const result = getMetaData({
        locale: 'en',
        getFieldArgs: {
          collectionName: 'posts',
          fileName: undefined,
          valueMap: { relatedPost1: 'post-1', relatedPost2: 'post-2' },
          isIndexFile: false,
        },
      });

      expect(result instanceof ImmutableMap).toBe(true);
      // Verify entries were only fetched once (cache was used for second field)
      expect(mockGetEntriesByCollection).toHaveBeenCalledTimes(1);
    });

    it('should use slug matching by default', () => {
      const mockEntry = {
        slug: 'test-entry',
        locales: { en: { content: {} } },
      };

      mockGetField.mockReturnValueOnce({
        widget: 'relation',
        collection: 'posts',
      });
      mockGetEntriesByCollection.mockReturnValueOnce([mockEntry]);

      const result = getMetaData({
        locale: 'en',
        getFieldArgs: {
          collectionName: 'posts',
          fileName: undefined,
          valueMap: { related: 'test-entry' },
          isIndexFile: false,
        },
      });

      expect(result instanceof ImmutableMap).toBe(true);
    });

    it('should match by custom value_field when specified', () => {
      const mockEntry = {
        slug: 'test-entry',
        locales: { en: { content: { id: 'custom-id', title: 'Entry' } } },
      };

      mockGetField.mockReturnValueOnce({
        widget: 'relation',
        collection: 'posts',
        value_field: 'id',
      });
      mockGetEntriesByCollection.mockReturnValueOnce([mockEntry]);

      const result = getMetaData({
        locale: 'en',
        getFieldArgs: {
          collectionName: 'posts',
          fileName: undefined,
          valueMap: { related: 'custom-id' },
          isIndexFile: false,
        },
      });

      expect(result instanceof ImmutableMap).toBe(true);
      expect(mockGetField).toHaveBeenCalled();
      // Verify that the matching logic works
      expect(mockGetEntriesByCollection).toHaveBeenCalledWith('posts');
    });

    it('should use file entry when relation field has file property', () => {
      const mockEntry = {
        slug: 'config',
        locales: { en: { content: { id: 'config-file', title: 'Config' } } },
      };

      mockGetField.mockReset();
      mockGetField.mockReturnValue({
        widget: 'relation',
        collection: 'pages',
        file: 'config.json',
        value_field: 'id',
      });

      mockGetCollectionFileEntry.mockReturnValueOnce(mockEntry);

      const result = getMetaData({
        locale: 'en',
        getFieldArgs: {
          collectionName: 'pages',
          fileName: undefined,
          valueMap: { pageConfig: 'config-file' },
          isIndexFile: false,
        },
      });

      expect(result instanceof ImmutableMap).toBe(true);
      // Verify file entry was requested
      expect(mockGetCollectionFileEntry).toHaveBeenCalledWith('pages', 'config.json');
    });

    it('should handle entries without requested locale in relation field', () => {
      const mockEntry = {
        slug: 'test-entry',
        locales: {
          en: { content: { id: '1', title: 'English' } },
          // No ja locale
        },
      };

      mockGetField.mockReturnValueOnce({
        widget: 'relation',
        collection: 'posts',
        value_field: 'id',
      });
      mockGetEntriesByCollection.mockReturnValueOnce([mockEntry]);

      const result = getMetaData({
        locale: 'ja', // Request Japanese but entry only has English
        getFieldArgs: {
          collectionName: 'posts',
          fileName: undefined,
          valueMap: { related: '1' },
          isIndexFile: false,
        },
      });

      expect(result instanceof ImmutableMap).toBe(true);
    });

    describe('nests the metadata of a field like Decap CMS', () => {
      const relation = { widget: 'relation', collection: 'authors', value_field: '{{slug}}' };

      /** @type {Record<string, any>} */
      const fields = {
        author: relation,
        authors: { ...relation, multiple: true },
        'authors.*': { ...relation, multiple: true },
        info: { widget: 'object', fields: [{ ...relation, name: 'author' }] },
        'info.author': relation,
        books: { widget: 'list', fields: [{ ...relation, name: 'author' }] },
        'books.*.author': relation,
        tags: { widget: 'list', field: { ...relation, name: 'tag' } },
        'tags.*': relation,
        items: { widget: 'list', field: { widget: 'object', name: 'item', fields: [] } },
        'items.*.author': relation,
      };

      const jane = { slug: 'jane', locales: { en: { content: { name: 'Jane' } } } };
      const john = { slug: 'john', locales: { en: { content: { name: 'John' } } } };

      /**
       * Build the metadata of the given content.
       * @param {Record<string, string>} valueMap Flattened content.
       * @returns {any} Metadata as a plain object.
       */
      const build = (valueMap) => {
        mockGetField.mockImplementation(({ keyPath }) => fields[keyPath.replace(/\.\d+/g, '.*')]);
        mockGetEntriesByCollection.mockReturnValue([jane, john]);

        return getMetaData({
          locale: 'en',
          getFieldArgs: { collectionName: 'posts', valueMap },
        }).toJS();
      };

      it('for a top-level Relation field', () => {
        expect(build({ author: 'jane' })).toEqual({
          author: { authors: { jane: { name: 'Jane' } } },
        });
      });

      it('for a Relation field with the `multiple` option', () => {
        expect(build({ 'authors.0': 'jane', 'authors.1': 'john' })).toEqual({
          authors: { authors: { jane: { name: 'Jane' }, john: { name: 'John' } } },
        });
      });

      it('for a Relation field in an Object field, also keeping the flattened key path', () => {
        const metadata = { authors: { jane: { name: 'Jane' } } };

        expect(build({ 'info.author': 'jane' })).toEqual({
          info: { author: metadata },
          'info.author': metadata,
        });
      });

      it('for a Relation field in List items, merging the items', () => {
        expect(build({ 'books.0.author': 'jane', 'books.1.author': 'john' })).toEqual({
          books: { author: { authors: { jane: { name: 'Jane' }, john: { name: 'John' } } } },
          'books.0.author': { authors: { jane: { name: 'Jane' } } },
          'books.1.author': { authors: { john: { name: 'John' } } },
        });
      });

      it('for the single Relation subfield of a List field, under the subfield’s name', () => {
        const metadata = { authors: { jane: { name: 'Jane' }, john: { name: 'John' } } };

        // The List field’s own name holds the legacy metadata too
        expect(build({ 'tags.0': 'jane', 'tags.1': 'john' })).toEqual({
          tags: { tag: metadata, ...metadata },
        });
      });

      it('for a Relation field in an Object field with a numeric name', () => {
        const metadata = { authors: { jane: { name: 'Jane' } } };

        fields.years = { widget: 'object', fields: [{ ...relation, name: '2024' }] };
        // The mock looks a numeric segment up as `*`
        fields['years.*'] = relation;

        try {
          expect(build({ 'years.2024': 'jane' })).toEqual({
            years: { 2024: metadata },
            'years.2024': metadata,
          });
        } finally {
          delete fields.years;
          delete fields['years.*'];
        }
      });

      describe('deprecation warning', () => {
        /**
         * Build the metadata of the given content as an Immutable Map.
         * @param {Record<string, string>} valueMap Flattened content.
         * @returns {any} Metadata.
         */
        const buildMap = (valueMap) => {
          build(valueMap);

          return getMetaData({
            locale: 'en',
            getFieldArgs: { collectionName: 'posts', valueMap },
          });
        };

        it.each([
          ['get', (map) => map.get('info.author')],
          ['getIn', (map) => map.getIn(['info.author', 'authors', 'jane'])],
        ])('warns about a flat key path read with `%s()`', (_method, read) => {
          const result = read(buildMap({ 'info.author': 'jane' }));

          expect(result.toJS()).toBeTruthy();
          expect(warnDeprecation).toHaveBeenCalledExactlyOnceWith('flat_metadata_keys');
        });

        it('warns about a List item’s flat key path', () => {
          const map = buildMap({ 'books.0.author': 'jane' });

          expect(map.getIn(['books.0.author', 'authors', 'jane', 'name'])).toBe('Jane');
          expect(warnDeprecation).toHaveBeenCalledWith('flat_metadata_keys');
        });

        it('warns about the single subfield’s metadata under the List field’s name', () => {
          const map = buildMap({ 'tags.0': 'jane' });

          expect(map.getIn(['tags', 'authors', 'jane', 'name'])).toBe('Jane');
          expect(warnDeprecation).toHaveBeenCalledWith('flat_metadata_keys');
        });

        it('leaves a Map without deprecated keys alone, like the shared empty Map', () => {
          expect(Object.hasOwn(buildMap({}), 'get')).toBe(false);
          expect(Object.hasOwn(ImmutableMap(), 'get')).toBe(false);
          expect(Object.hasOwn(buildMap({ author: 'jane' }), 'get')).toBe(false);
        });

        it('keeps the not-set value of a read', () => {
          const map = buildMap({ 'info.author': 'jane' });

          expect(map.get('unknown', 'fallback')).toBe('fallback');
          expect(map.getIn(['tags', 'authors'], 'fallback')).toBe('fallback');
        });

        it('stays quiet about the current paths and about building the Map', () => {
          const map = buildMap({
            author: 'jane',
            'info.author': 'jane',
            'books.0.author': 'jane',
            'tags.0': 'jane',
          });

          expect(map.getIn(['author', 'authors', 'jane', 'name'])).toBe('Jane');
          expect(map.getIn(['info', 'author', 'authors', 'jane', 'name'])).toBe('Jane');
          expect(map.getIn(['books', 'author', 'authors', 'jane', 'name'])).toBe('Jane');
          expect(map.getIn(['tags', 'tag', 'authors', 'jane', 'name'])).toBe('Jane');
          map.toJS();
          expect(warnDeprecation).not.toHaveBeenCalled();
        });

        it('stays quiet about a single subfield named after the referenced collection', () => {
          fields.writers = { widget: 'list', field: { ...relation, name: 'authors' } };
          fields['writers.*'] = relation;

          try {
            const map = buildMap({ 'writers.0': 'jane' });

            expect(map.getIn(['writers', 'authors', 'authors', 'jane', 'name'])).toBe('Jane');
            expect(warnDeprecation).not.toHaveBeenCalled();
          } finally {
            delete fields.writers;
            delete fields['writers.*'];
          }
        });
      });

      it('for a field name and value that are also `Object.prototype` members', () => {
        fields.constructor = relation;
        jane.slug = '__proto__';

        try {
          build({ constructor: '__proto__' });

          // Read the Immutable Map, as `toJS()` would turn `__proto__` back into the prototype
          const result = getMetaData({
            locale: 'en',
            getFieldArgs: { collectionName: 'posts', valueMap: { constructor: '__proto__' } },
          });

          expect(result.keySeq().toArray()).toEqual(['constructor']);
          expect(result.getIn(['constructor', 'authors', '__proto__']).toJS()).toEqual({
            name: 'Jane',
          });
          expect(Object.hasOwn(Object, 'authors')).toBe(false);
        } finally {
          delete fields.constructor;
          jane.slug = 'jane';
        }
      });

      it('for a Relation field in the single Object subfield of a List field', () => {
        const metadata = { authors: { jane: { name: 'Jane' } } };

        expect(build({ 'items.0.author': 'jane' })).toEqual({
          items: { item: { author: metadata } },
          'items.0.author': metadata,
        });
      });
    });
  });

  describe('createReferenceGetter', () => {
    const relation = { widget: 'relation', collection: 'authors', value_field: '{{slug}}' };
    const multiple = { ...relation, multiple: true };

    /**
     * Create an entry with content in the given locales.
     * @param {string} slug Slug.
     * @param {Record<string, any>} [locales] Content keyed by locale.
     * @returns {any} Entry.
     */
    const createEntry = (slug, locales = { en: { name: slug, 'address.city': 'Tokyo' } }) => ({
      slug,
      locales: Object.fromEntries(
        Object.entries(locales).map(([locale, content]) => [locale, { content }]),
      ),
    });

    const jane = createEntry('jane');
    const john = createEntry('john');
    const janeContent = { name: 'jane', address: { city: 'Tokyo' } };
    const johnContent = { name: 'john', address: { city: 'Tokyo' } };

    /**
     * Create the function for a value map.
     * @param {Record<string, any>} fields Field configurations keyed by key path.
     * @param {Record<string, any>} valueMap Flattened content.
     * @param {string} [locale] Locale.
     * @returns {(keyPath: any) => any} Function.
     */
    const create = (fields, valueMap, locale = 'en') => {
      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => fields[keyPath]);

      return createReferenceGetter({
        locale,
        getFieldArgs: { collectionName: 'posts', valueMap },
      });
    };

    beforeEach(() => {
      mockGetCollection.mockReturnValue({ _i18n: { defaultLocale: 'en' } });
      mockGetEntriesByCollection.mockReturnValue([jane, john]);
    });

    it('should return the referenced entry content of a field', () => {
      const getReference = create({ author: relation }, { author: 'jane' });

      expect(getReference('author')).toEqual(janeContent);
    });

    it.each([
      ['there is no value', {}],
      ['the value is empty', { author: '' }],
      ['the value is null', { author: null }],
      ['no entry matches', { author: 'nobody' }],
    ])('should return `undefined` when %s', (_label, valueMap) => {
      expect(create({ author: relation }, valueMap)('author')).toBeUndefined();
    });

    it('should look up entries only when called', () => {
      const getReference = create({ author: relation }, { author: 'jane' });

      expect(mockGetEntriesByCollection).not.toHaveBeenCalled();
      getReference('author');
      getReference('author');
      expect(mockGetEntriesByCollection).toHaveBeenCalledOnce();
    });

    it('should return the contents of a `multiple` field in the order of the values', () => {
      const getReference = create(
        { authors: multiple },
        { 'authors.10': 'jane', 'authors.2': 'john', 'authors.3': 'nobody' },
      );

      expect(getReference('authors')).toEqual([johnContent, janeContent]);
    });

    it('should return an empty array for a `multiple` field without a value', () => {
      expect(create({ authors: multiple }, { authors: [] })('authors')).toEqual([]);
    });

    it('should return one value of a `multiple` field with an index', () => {
      const getReference = create(
        { authors: multiple, 'authors.0': multiple, 'authors.1': multiple },
        { 'authors.0': 'john' },
      );

      expect(getReference('authors.0')).toEqual(johnContent);
      expect(getReference('authors.1')).toBeUndefined();
    });

    it('should look up nested fields', () => {
      const getReference = create(
        {
          'details.author': relation,
          'books.0.author': relation,
          tags: { widget: 'list', field: relation },
          'tags.0': relation,
        },
        { 'details.author': 'jane', 'books.0.author': 'john', 'tags.0': 'jane' },
      );

      expect(getReference('details.author')).toEqual(janeContent);
      expect(getReference('books.0.author')).toEqual(johnContent);
      expect(getReference('tags.0')).toEqual(janeContent);
      // The List field itself isn’t a Relation field
      expect(getReference('tags')).toBeUndefined();
    });

    it('should return an array for a `multiple` single subfield of a List item', () => {
      const getReference = create(
        { tags: { widget: 'list', field: multiple }, 'tags.0': multiple },
        { 'tags.0.0': 'john', 'tags.0.1': 'jane' },
      );

      expect(getReference('tags.0')).toEqual([johnContent, janeContent]);
    });

    it.each([['title'], ['unknown'], [''], [undefined], [1], [null], [{}]])(
      'should return `undefined` for %j',
      (keyPath) => {
        const getReference = create({ title: { widget: 'string' } }, { title: 'Hello' });

        expect(getReference(keyPath)).toBeUndefined();
      },
    );

    it('should support the `collections` option', () => {
      const field = { widget: 'relation', collections: ['authors', 'guests'], multiple: true };

      mockGetEntriesByCollection.mockImplementation((name) =>
        name === 'guests' ? [john] : [jane],
      );

      const getReference = create(
        { people: field },
        { 'people.0': 'guests/john', 'people.1': 'authors/jane', 'people.2': 'authors/x' },
      );

      mockGetEntryOptions.mockImplementation(({ fieldConfig, refEntry }) => {
        const value = `${fieldConfig.collection}/${refEntry.slug}`;

        return [{ label: value, value, searchValue: value }];
      });

      expect(getReference('people')).toEqual([johnContent, janeContent]);
    });

    it.each([
      ['the current locale', { fr: { name: 'fr' }, en: { name: 'en' } }, 'fr'],
      ['the default locale', { en: { name: 'en' }, _default: { name: 'd' } }, 'en'],
      ['the content without i18n', { _default: { name: 'd' } }, 'd'],
    ])('should use %s', (_label, locales, name) => {
      mockGetEntriesByCollection.mockReturnValue([createEntry('jane', locales)]);

      expect(create({ author: relation }, { author: 'jane' }, 'fr')('author')).toEqual({ name });
    });

    it('should return `undefined` for an entry without content in any of the locales', () => {
      mockGetEntriesByCollection.mockReturnValue([createEntry('jane', { de: { name: 'de' } })]);

      expect(create({ author: relation }, { author: 'jane' }, 'fr')('author')).toBeUndefined();
    });

    it('should not let the caller change the referenced entry', () => {
      const entry = createEntry('jane', { en: { tags: [] } });

      mockGetEntriesByCollection.mockReturnValue([entry]);

      const result = create({ author: relation }, { author: 'jane' })('author');

      result.tags.push('new');
      expect(entry.locales.en.content.tags).toEqual([]);
    });
  });
});
