import { describe, expect, test } from 'vitest';

import { applyTextFileChanges, createTextFileListItem, getChangedPaths } from './file-changes';

describe('getChangedPaths()', () => {
  test('includes the path a file is renamed from', () => {
    expect(getChangedPaths([{ path: 'a' }, { path: 'c', previousPath: 'b' }])).toEqual([
      'a',
      'c',
      'b',
    ]);
  });
});

describe('createTextFileListItem()', () => {
  test('creates an item with the file name and byte size', () => {
    expect(
      createTextFileListItem('entryTemplate', { path: 'dir/a.json', sha: 'aaa', text: 'é' }),
    ).toEqual({
      path: 'dir/a.json',
      name: 'a.json',
      sha: 'aaa',
      size: 2,
      text: 'é',
      type: 'entryTemplate',
    });
  });
});

describe('applyTextFileChanges()', () => {
  /**
   * Create a list item.
   * @param {string} path File path.
   * @param {string} [sha] Git object ID.
   * @param {string} [text] File text.
   * @returns {import('$lib/types/private').BaseEntryTemplateListItem} Item.
   */
  const createItem = (path, sha = 'old', text = 'old') =>
    createTextFileListItem('entryTemplate', { path, sha, text });

  const items = ['list/a', 'list/b', 'list/c', 'list/d'].map((path) => createItem(path));

  /**
   * Apply the given changes to the list.
   * @param {import('$lib/types/private').FileChange[]} changes Changes.
   * @returns {import('$lib/types/private').BaseEntryTemplateListItem[]} Updated list.
   */
  const apply = (changes) =>
    applyTextFileChanges({
      type: 'entryTemplate',
      items,
      /**
       * Check whether the path belongs on the list.
       * @param {string} path File path.
       * @returns {boolean} Result.
       */
      isListedPath: (path) => path.startsWith('list/'),
      changes,
      files: { 'list/e': { sha: 'new' } },
    });

  test('creates, updates, moves and deletes files', () => {
    expect(
      apply([
        { action: 'create', path: 'list/e', data: 'new' },
        { action: 'update', path: 'list/a', data: 'updated' },
        { action: 'move', path: 'list/f', previousPath: 'list/b', data: 'moved' },
        { action: 'delete', path: 'list/c' },
        // Moved off the list
        { action: 'move', path: 'other/d', previousPath: 'list/d', data: 'moved' },
      ]),
    ).toEqual([
      createItem('list/a', '', 'updated'),
      createItem('list/e', 'new', 'new'),
      createItem('list/f', '', 'moved'),
    ]);
  });

  test('returns the same list if the changes don’t concern it', () => {
    expect(apply([{ action: 'create', path: 'other/a', data: 'new' }])).toBe(items);
  });
});
