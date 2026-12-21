import { describe, expect, it, vi } from 'vitest';

import { isCollectionIndexFile } from '$lib/services/contents/collection/entries/index-file';

import { getSearchFields } from './fields';

vi.mock('$lib/services/contents/collection/entries/index-file', () => ({
  isCollectionIndexFile: vi.fn(() => false),
}));

/**
 * Make an entry collection with the given options.
 * @param {Record<string, any>} [options] Collection options.
 * @returns {any} Collection.
 */
const createCollection = (options = {}) => ({ name: 'posts', _type: 'entry', ...options });
const entry = /** @type {any} */ ({ id: 'entry' });

/**
 * Get the key paths of the given ones that are searched.
 * @param {string[]} searchFields The `search_fields` option.
 * @param {string[]} keyPaths Key paths to check.
 * @returns {string[]} Searched key paths.
 */
const filter = (searchFields, keyPaths) => {
  const result = getSearchFields(createCollection({ search_fields: searchFields }), entry);

  return keyPaths.filter((keyPath) => result?.matchesKeyPath(keyPath));
};

describe('getSearchFields()', () => {
  it('should not limit a search without a usable option', () => {
    [undefined, [], [1, ''], 'title'].forEach((option) => {
      expect(getSearchFields(createCollection({ search_fields: option }), entry)).toBeUndefined();
    });
  });

  it('should not limit a search of a file collection', () => {
    const collection = createCollection({ _type: 'file', search_fields: ['title'] });

    expect(getSearchFields(collection, entry)).toBeUndefined();
  });

  it('should search the listed fields and everything inside them', () => {
    expect(
      filter(
        ['title', 'author', 'tags'],
        ['title', 'titles', 'author.name', 'authors.0', 'tags.0', 'tags.1', 'body'],
      ),
    ).toEqual(['title', 'author.name', 'tags.0', 'tags.1']);
  });

  it('should match list item wildcards, which can be left out', () => {
    const keyPaths = ['images.0.src', 'images.1.src', 'images.0.alt', 'images.src', 'images'];

    expect(filter(['images.*.src'], keyPaths)).toEqual(['images.0.src', 'images.1.src']);
    expect(filter(['images.src'], keyPaths)).toEqual([
      'images.0.src',
      'images.1.src',
      'images.src',
    ]);
    expect(filter(['images.1.src'], keyPaths)).toEqual(['images.1.src']);
  });

  it('should leave out the subfield name of a single-subfield List field', () => {
    const collection = createCollection({
      search_fields: ['images.*.src', 'links.link.url'],
      fields: [
        { name: 'images', widget: 'list', field: { name: 'src', widget: 'image' } },
        {
          name: 'links',
          widget: 'list',
          field: { name: 'link', widget: 'object', fields: [{ name: 'url' }] },
        },
      ],
    });

    const result = getSearchFields(collection, entry);
    const keyPaths = ['images.0', 'images.1', 'links.0.url', 'links.0.label', 'body'];

    expect(keyPaths.filter((keyPath) => result?.matchesKeyPath(keyPath))).toEqual([
      'images.0',
      'images.1',
      'links.0.url',
    ]);
  });

  it('should accept the `fields.` prefix and an explicit variable type', () => {
    expect(filter(['fields.title', 'blocks.*<image>.alt'], ['title', 'blocks.0.alt'])).toEqual([
      'title',
      'blocks.0.alt',
    ]);
  });

  it('should treat other characters literally', () => {
    expect(filter(['a+b'], ['a+b', 'aab'])).toEqual(['a+b']);
  });

  it('should tell if the summary and the slug are searched', () => {
    const collection = createCollection({ search_fields: ['_summary', 'slug'] });

    expect(getSearchFields(collection, entry)).toMatchObject({
      summary: true,
      slug: true,
    });
    expect(getSearchFields(createCollection({ search_fields: ['title'] }), entry)).toMatchObject({
      summary: false,
      slug: false,
    });
  });

  it('should not limit an index file with fields of its own', () => {
    const own = createCollection({ search_fields: ['title'], index_file: { fields: [] } });
    const shared = createCollection({ search_fields: ['title'], index_file: true });

    vi.mocked(isCollectionIndexFile).mockReturnValue(true);

    const empty = createCollection({ search_fields: ['title'], index_file: null });

    expect(getSearchFields(empty, entry)).toBeDefined();
    expect(getSearchFields(own, entry)).toBeUndefined();
    expect(getSearchFields(shared, entry)).toBeDefined();

    vi.mocked(isCollectionIndexFile).mockReturnValue(false);
    expect(getSearchFields(own, entry)).toBeDefined();
  });
});
