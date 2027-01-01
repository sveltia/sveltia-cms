// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { fileStates } from '$lib/services/contents/file/state';
import { findHiddenTextPaths } from '$lib/services/workflow/hidden-text';
import { initTestConfig } from '$lib/test/config';

const HIDDEN = '---\ntitle: A\nbody: B\n---\nHidden';

/**
 * Make an unpublished entry with a file in the `posts` collection.
 * @param {Record<string, string | undefined>} files Text of each file of the pull request.
 * @param {string} [collectionName] Collection name.
 * @returns {any} Entry.
 */
const createEntry = (files, collectionName = 'posts') => ({
  locales: { _default: { path: 'content/posts/a.md' } },
  workflow: {
    collectionName,
    companionFiles: [{ collectionName, entry: undefined }],
    pullRequest: { files: Object.entries(files).map(([path, text]) => ({ path, text })) },
  },
});

describe('workflow/hidden-text', () => {
  beforeEach(async () => {
    // The configuration is only loaded in a secure context
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    await initTestConfig();
    fileStates.clear();
  });

  test('finds the entry files with text the CMS doesn’t read', async () => {
    const entry = createEntry({ 'content/posts/a.md': HIDDEN, 'content/posts/b.md': HIDDEN });

    expect([
      ...(await findHiddenTextPaths(entry, ['content/posts/a.md', 'content/posts/b.md'])),
    ]).toEqual(['content/posts/a.md']);
    // Nothing is left behind
    expect(fileStates.size).toBe(0);
  });

  test('takes a binary file to have such text, but not one that isn’t on record', async () => {
    const paths = ['content/posts/a.md'];

    expect([
      ...(await findHiddenTextPaths(createEntry({ 'content/posts/a.md': undefined }), paths)),
    ]).toEqual(paths);
    expect((await findHiddenTextPaths(createEntry({}), paths)).size).toBe(0);
  });

  test('takes a file that can’t be parsed to have such text', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const entry = createEntry({ 'content/posts/a.md': '---\n[\n---\n' });

    expect((await findHiddenTextPaths(entry, ['content/posts/a.md'])).size).toBe(1);
    expect(fileStates.size).toBe(0);
  });

  test('leaves content that isn’t an object to the other checks', async () => {
    const path = 'content/posts/a.json';

    await initTestConfig(
      /** @type {any} */ ({
        collections: [
          {
            name: 'posts',
            folder: 'content/posts',
            format: 'json',
            fields: [{ name: 'title', widget: 'string' }],
          },
        ],
      }),
    );

    const entry = createEntry({ [path]: '"text"' });

    entry.locales._default.path = path;

    expect((await findHiddenTextPaths(entry, [path])).size).toBe(0);
  });
});
