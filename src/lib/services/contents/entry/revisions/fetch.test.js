// @ts-nocheck

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { backend } from '$lib/services/backends';
import { getEarlierEntryPaths } from '$lib/services/contents/entry/earlier-paths';
import { prepareEntries } from '$lib/services/contents/file/process';
import { getEntryFoldersByPath } from '$lib/services/contents/folders';

import { _resetRevisionCache, fetchRevision, getCandidatePathSets } from './fetch';

vi.mock('$lib/services/backends', () => ({
  backend: { current: undefined },
}));
vi.mock('$lib/services/contents/entry/earlier-paths', () => ({
  getEarlierEntryPaths: vi.fn(() => []),
}));
vi.mock('$lib/services/contents/file/process', () => ({
  prepareEntries: vi.fn(async (files) => ({
    entries: [{ id: 'parsed', files }],
    errors: [],
  })),
}));
vi.mock('$lib/services/contents/folders', () => ({
  getEntryFoldersByPath: vi.fn(() => []),
}));

const collection = { name: 'posts' };
const fields = [{ name: 'title' }];
const postsFolder = { collectionName: 'posts', folderPath: 'content/posts' };
const pagesFolder = { collectionName: 'pages', folderPath: 'content/pages' };

const entry = {
  id: 'posts/hello',
  locales: {
    en: { path: 'content/posts/hello.en.md' },
    fr: { path: 'content/posts/hello.fr.md' },
  },
};

/**
 * Set up the backend with a `fetchFilesAtCommit` method serving the given files.
 * @param {Record<string, string>} files Text of each file, keyed by path.
 * @returns {import('vitest').Mock} Method.
 */
const serveFiles = (files) => {
  const fetchFilesAtCommit = vi.fn(async (_sha, paths) => paths.map((path) => files[path]));

  backend.current = { fetchFilesAtCommit };

  return fetchFilesAtCommit;
};

beforeEach(() => {
  _resetRevisionCache();
  backend.current = undefined;
  vi.mocked(getEarlierEntryPaths).mockReturnValue([]);
  vi.mocked(getEntryFoldersByPath).mockImplementation((path) =>
    path.startsWith('content/posts/') ? [pagesFolder, postsFolder] : [],
  );
});

describe('getCandidatePathSets()', () => {
  test('lists the current paths and the earlier ones', () => {
    vi.mocked(getEarlierEntryPaths).mockReturnValue([
      { subPath: 'hi', paths: ['content/posts/hi.en.md', 'content/posts/hi.fr.md'] },
      { subPath: 'hey', paths: ['content/posts/hey.en.md'] },
    ]);

    expect(getCandidatePathSets({ entry, collection, fields })).toEqual({
      own: [['content/posts/hello.en.md', 'content/posts/hello.fr.md']],
      earlier: [['content/posts/hi.en.md', 'content/posts/hi.fr.md'], ['content/posts/hey.en.md']],
    });
    expect(getEarlierEntryPaths).toHaveBeenCalledWith({ collection, fields, entry });
  });

  test('lists only the current paths if the entry hasn’t been renamed', () => {
    expect(getCandidatePathSets({ entry, collection })).toEqual({
      own: [['content/posts/hello.en.md', 'content/posts/hello.fr.md']],
      earlier: [],
    });
  });
});

describe('fetchRevision()', () => {
  test('throws if there is no backend', async () => {
    await expect(fetchRevision({ entry, collection, fields, sha: 'abc' })).rejects.toThrow(
      'The backend can’t read files at a commit.',
    );
  });

  test('throws if the backend can’t read files at a commit', async () => {
    backend.current = {};

    await expect(fetchRevision({ entry, collection, fields, sha: 'abc' })).rejects.toThrow(
      'The backend can’t read files at a commit.',
    );
  });

  test('reads the entry’s files at the commit and parses them', async () => {
    const fetchFilesAtCommit = serveFiles({
      'content/posts/hello.en.md': '---\ntitle: Hello\n---\n',
      'content/posts/hello.fr.md': '---\ntitle: Bonjour\n---\n',
    });

    const revision = await fetchRevision({ entry, collection, fields, sha: 'abc' });

    expect(fetchFilesAtCommit).toHaveBeenCalledWith('abc', [
      'content/posts/hello.en.md',
      'content/posts/hello.fr.md',
    ]);
    expect(prepareEntries).toHaveBeenCalledWith(
      [
        {
          type: 'entry',
          path: 'content/posts/hello.en.md',
          name: 'hello.en.md',
          sha: '',
          size: 0,
          text: '---\ntitle: Hello\n---\n',
          folder: postsFolder,
        },
        {
          type: 'entry',
          path: 'content/posts/hello.fr.md',
          name: 'hello.fr.md',
          sha: '',
          size: 0,
          text: '---\ntitle: Bonjour\n---\n',
          folder: postsFolder,
        },
        // These aren’t the files a save starts from
      ],
      { detached: true, integerSources: expect.any(Map) },
    );
    expect(revision).toEqual({
      entry: { id: 'parsed', files: expect.any(Array) },
      files: {
        'content/posts/hello.en.md': '---\ntitle: Hello\n---\n',
        'content/posts/hello.fr.md': '---\ntitle: Bonjour\n---\n',
      },
      deleted: false,
      unparsable: false,
    });
  });

  test('includes only the files that existed at the commit', async () => {
    serveFiles({ 'content/posts/hello.en.md': 'en' });

    const revision = await fetchRevision({ entry, collection, fields, sha: 'abc' });

    expect(revision.files).toEqual({ 'content/posts/hello.en.md': 'en' });
    expect(vi.mocked(prepareEntries).mock.calls[0][0]).toHaveLength(1);
  });

  test('reports a deleted entry if none of its files existed at the commit', async () => {
    serveFiles({});

    const revision = await fetchRevision({ entry, collection, fields, sha: 'abc' });

    expect(revision).toEqual({ files: {}, deleted: true, unparsable: false });
    expect(prepareEntries).not.toHaveBeenCalled();
  });

  test('looks for the files at the paths the entry had before it was renamed', async () => {
    vi.mocked(getEarlierEntryPaths).mockReturnValue([
      // Shares a path with the current set, which is only fetched once
      { subPath: 'x', paths: ['content/posts/hello.en.md', 'content/posts/x.fr.md'] },
      { subPath: 'hi', paths: ['content/posts/hi.en.md', 'content/posts/hi.fr.md'] },
    ]);

    const fetchFilesAtCommit = serveFiles({
      'content/posts/hi.en.md': 'en',
      'content/posts/hi.fr.md': 'fr',
    });

    const revision = await fetchRevision({ entry, collection, fields, sha: 'abc' });

    expect(fetchFilesAtCommit).toHaveBeenCalledWith('abc', [
      'content/posts/hello.en.md',
      'content/posts/hello.fr.md',
      'content/posts/x.fr.md',
      'content/posts/hi.en.md',
      'content/posts/hi.fr.md',
    ]);
    expect(revision.files).toEqual({
      'content/posts/hi.en.md': 'en',
      'content/posts/hi.fr.md': 'fr',
    });
    expect(revision.deleted).toBe(false);
    expect(revision.unparsable).toBe(false);
  });

  test('looks for the published files of a renamed draft, on the branch of a draft commit', async () => {
    const renamed = { ...entry, workflow: { previousPaths: ['content/posts/old.en.md'] } };
    const fetchFilesAtCommit = serveFiles({ 'content/posts/old.en.md': 'en' });

    const revision = await fetchRevision({
      entry: renamed,
      collection,
      fields,
      sha: 'abc',
      branch: 'cms/posts/old',
    });

    expect(fetchFilesAtCommit).toHaveBeenCalledWith(
      'abc',
      [...Object.values(entry.locales).map(({ path }) => path), 'content/posts/old.en.md'],
      { branch: 'cms/posts/old' },
    );
    expect(revision.files).toEqual({ 'content/posts/old.en.md': 'en' });
  });

  test('takes the previous paths of a draft that renamed only some of its files', async () => {
    const renamed = {
      ...entry,
      workflow: { previousPaths: ['content/posts/old.en.md', 'content/posts/hello.fr.md'] },
    };

    serveFiles({ 'content/posts/old.en.md': 'en', 'content/posts/hello.fr.md': 'fr' });

    const revision = await fetchRevision({ entry: renamed, collection, fields, sha: 'abc' });

    expect(revision.files).toEqual({
      'content/posts/old.en.md': 'en',
      'content/posts/hello.fr.md': 'fr',
    });
  });

  test('keeps the other locales’ files of a draft that renamed one of them', async () => {
    const renamed = {
      ...entry,
      locales: { ...entry.locales, en: { path: 'content/posts/new.en.md' } },
      workflow: {
        previousPaths: ['content/posts/hello.en.md'],
        pullRequest: {
          files: [{ path: 'content/posts/new.en.md', previousPath: 'content/posts/hello.en.md' }],
        },
      },
    };

    serveFiles({ 'content/posts/hello.en.md': 'en', 'content/posts/hello.fr.md': 'fr' });

    const revision = await fetchRevision({ entry: renamed, collection, fields, sha: 'abc' });

    expect(revision.files).toEqual({
      'content/posts/hello.en.md': 'en',
      'content/posts/hello.fr.md': 'fr',
    });
  });

  test('takes the current folder for a path in none of the collection’s folders', async () => {
    vi.mocked(getEarlierEntryPaths).mockReturnValue([{ subPath: 'hi', paths: ['old/hi.en.md'] }]);
    serveFiles({ 'old/hi.en.md': 'en' });

    await fetchRevision({ entry, collection, fields, sha: 'abc' });

    expect(getEntryFoldersByPath).toHaveBeenCalledWith('old/hi.en.md');
    expect(getEntryFoldersByPath).toHaveBeenCalledWith('content/posts/hello.en.md');
    expect(prepareEntries).toHaveBeenCalledWith(
      [expect.objectContaining({ path: 'old/hi.en.md', name: 'hi.en.md', folder: postsFolder })],
      { detached: true, integerSources: expect.any(Map) },
    );
  });

  test('reports unparsable files if no folder of the collection is found', async () => {
    vi.mocked(getEntryFoldersByPath).mockReturnValue([pagesFolder]);
    serveFiles({ 'content/posts/hello.en.md': 'en' });

    const revision = await fetchRevision({ entry, collection, fields, sha: 'abc' });

    expect(prepareEntries).not.toHaveBeenCalled();
    expect(revision).toEqual({
      entry: undefined,
      files: { 'content/posts/hello.en.md': 'en' },
      deleted: false,
      unparsable: true,
    });
  });

  test('reports unparsable files if they can’t be parsed as an entry', async () => {
    vi.mocked(prepareEntries).mockResolvedValueOnce({ entries: [], errors: [new Error()] });
    serveFiles({ 'content/posts/hello.en.md': '{' });

    const revision = await fetchRevision({ entry, collection, fields, sha: 'abc' });

    expect(revision).toEqual({
      entry: undefined,
      files: { 'content/posts/hello.en.md': '{' },
      deleted: false,
      unparsable: true,
    });
  });

  test('merges localized files that weren’t linked to each other yet', async () => {
    const en = { path: 'content/posts/hello.en.md', content: { title: 'Hello' } };
    const fr = { path: 'content/posts/hello.fr.md', content: { title: 'Bonjour' } };

    serveFiles({ [en.path]: 'en', [fr.path]: 'fr' });
    vi.mocked(prepareEntries).mockResolvedValueOnce({
      entries: [
        { id: '1', locales: { en } },
        { id: '2', locales: { fr } },
      ],
      errors: [],
    });

    const revision = await fetchRevision({ entry, collection, fields, sha: 'abc' });

    expect(revision.entry).toEqual({ id: '1', locales: { en, fr } });
  });

  describe('in a single-file collection', () => {
    const members = {
      name: 'members',
      _type: 'entry',
      _file: { arrayFile: true },
      _i18n: { defaultLocale: '_default' },
      identifier_field: 'name',
    };

    /**
     * Create an entry of the collection.
     * @param {number} index Position in the file.
     * @param {string} name Name.
     * @param {string} [role] Role.
     * @returns {any} Entry.
     */
    const createMember = (index, name, role = '') => ({
      id: `${name}-${index}`,
      slug: String(index),
      subPath: String(index),
      locales: { _default: { path: 'content/posts/members.json', content: { name, role } } },
    });

    /**
     * Fetch a revision of Bob, now the first member, from a file that held the given ones.
     * @param {any[]} entries Entries.
     * @param {any} [entry_] Entry as it is now.
     * @returns {Promise<any>} Revision.
     */
    const fetchMember = async (entries, entry_ = createMember(0, 'Bob')) => {
      _resetRevisionCache();
      serveFiles({ 'content/posts/members.json': '[]' });
      vi.mocked(getEntryFoldersByPath).mockReturnValue([{ collectionName: 'members' }]);
      vi.mocked(prepareEntries).mockResolvedValueOnce({ entries, errors: [] });

      return fetchRevision({ entry: entry_, collection: members, fields, sha: 'abc' });
    };

    const missing = { entry: undefined, files: {}, deleted: true, unparsable: false };

    test('finds the entry by its identifier rather than its position', async () => {
      const bob = createMember(1, 'Bob', 'Editor');

      expect((await fetchMember([createMember(0, 'Alice'), bob])).entry).toBe(bob);
    });

    test('doesn’t take another entry for it', async () => {
      // Before it was added, even if there was only one entry then
      expect(await fetchMember([createMember(0, 'Alice')])).toEqual(missing);
      expect(await fetchMember([])).toEqual(missing);
      // No telling which one it was
      expect(await fetchMember([createMember(0, 'Bob'), createMember(1, 'Bob')])).toEqual(missing);
      // Nothing to tell it by
      expect(await fetchMember([createMember(0, '')], createMember(0, ''))).toEqual(missing);
      expect(await fetchMember([{ ...createMember(0, 'Bob'), locales: {} }])).toEqual(missing);
    });
  });

  test('caches the revision by commit and entry', async () => {
    const fetchFilesAtCommit = serveFiles({ 'content/posts/hello.en.md': 'en' });
    const first = fetchRevision({ entry, collection, fields, sha: 'abc' });

    expect(fetchRevision({ entry, collection, fields, sha: 'abc' })).toBe(first);
    await first;
    expect(fetchFilesAtCommit).toHaveBeenCalledTimes(1);

    // Another commit or another entry is fetched on its own
    await fetchRevision({ entry, collection, fields, sha: 'def' });
    await fetchRevision({ entry: { ...entry, id: 'posts/other' }, collection, fields, sha: 'abc' });
    expect(fetchFilesAtCommit).toHaveBeenCalledTimes(3);

    // Cleared
    _resetRevisionCache();
    await fetchRevision({ entry, collection, fields, sha: 'abc' });
    expect(fetchFilesAtCommit).toHaveBeenCalledTimes(4);
  });

  test('doesn’t cache a failure', async () => {
    const fetchFilesAtCommit = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce(['en']);

    backend.current = { fetchFilesAtCommit };

    await expect(fetchRevision({ entry, collection, fields, sha: 'abc' })).rejects.toThrow(
      'Network error',
    );

    const revision = await fetchRevision({ entry, collection, fields, sha: 'abc' });

    expect(fetchFilesAtCommit).toHaveBeenCalledTimes(2);
    expect(revision.files).toEqual({ 'content/posts/hello.en.md': 'en' });
  });
});
