import { describe, expect, test, vi } from 'vitest';

import { getEntryFields, getFieldHolder } from './field-holder';

const { mockGetIndexFile } = vi.hoisted(() => ({ mockGetIndexFile: vi.fn() }));

vi.mock('$lib/services/contents/collection/entries/index-file', () => ({
  getIndexFile: mockGetIndexFile,
}));

describe('getFieldHolder() and getEntryFields()', () => {
  const title = { name: 'title' };
  const intro = { name: 'intro' };

  test('returns the collection for an ordinary entry', () => {
    const collection = /** @type {any} */ ({ name: 'posts', fields: [title] });

    expect(getFieldHolder({ collection })).toBe(collection);
    expect(getEntryFields({ collection })).toEqual([title]);
    expect(mockGetIndexFile).not.toHaveBeenCalled();
  });

  test('returns the collection file of a file collection or singleton', () => {
    const collectionFile = /** @type {any} */ ({ name: 'about', fields: [intro] });
    const collection = /** @type {any} */ ({ name: 'pages', files: [collectionFile] });

    expect(getFieldHolder({ collection, collectionFile })).toBe(collectionFile);
    expect(getEntryFields({ collection, collectionFile })).toEqual([intro]);
    // A file collection without a file has no fields
    expect(getEntryFields({ collection })).toEqual([]);
  });

  test('returns the index file with fields of its own, or else the collection', () => {
    const collection = /** @type {any} */ ({ name: 'posts', fields: [title] });
    const indexFile = { name: '_index', fields: [intro] };

    mockGetIndexFile.mockReturnValue(indexFile);
    expect(getFieldHolder({ collection, isIndexFile: true })).toBe(indexFile);
    expect(getEntryFields({ collection, isIndexFile: true })).toEqual([intro]);
    expect(mockGetIndexFile).toHaveBeenCalledWith(collection);

    mockGetIndexFile.mockReturnValue({ name: '_index' });
    expect(getFieldHolder({ collection, isIndexFile: true })).toBe(collection);

    mockGetIndexFile.mockReturnValue(undefined);
    expect(getEntryFields({ collection, isIndexFile: true })).toEqual([title]);
  });
});
