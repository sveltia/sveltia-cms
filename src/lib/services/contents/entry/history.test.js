/* eslint-disable jsdoc/require-returns */
// @ts-nocheck

import { beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('$lib/services/backends', () => ({
  backend: { current: undefined },
}));
vi.mock('$lib/services/contents/entry/earlier-paths', () => ({
  getEarlierEntryPaths: vi.fn(() => [
    { subPath: 'hi', paths: ['content/posts/hi.md', 'content/posts/hi.fr.md'] },
  ]),
}));

describe('history', () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  /**
   * Import the module fresh for each test to reset the module-level cache.
   */
  const importModule = async () => import('$lib/services/contents/entry/history');

  describe('fetchEntryHistory()', () => {
    test('returns cached result on subsequent calls for the same entry', async () => {
      const commits = [{ sha: 'abc', authorName: 'Alice', date: '2025-01-01T00:00:00Z' }];
      const fetchFileCommits = vi.fn().mockResolvedValue(commits);
      const entry = { id: 'entry-1', locales: { _default: { path: 'content/posts/hello.md' } } };

      (await import('$lib/services/backends')).backend.current = { fetchFileCommits };

      const { fetchEntryHistory } = await importModule();
      const result1 = await fetchEntryHistory(entry);

      expect(result1.commits).toEqual(commits);
      expect(fetchFileCommits).toHaveBeenCalledTimes(1);

      // Second call should use cache
      const result2 = await fetchEntryHistory(entry);

      expect(result2).toBe(result1);
      expect(fetchFileCommits).toHaveBeenCalledTimes(1);
    });

    test('returns empty result when backend has no fetchFileCommits', async () => {
      const entry = { id: 'entry-1', locales: { _default: { path: 'content/posts/hello.md' } } };

      (await import('$lib/services/backends')).backend.current = {};

      const { fetchEntryHistory } = await importModule();
      const result = await fetchEntryHistory(entry);

      expect(result).toEqual({ commits: [], loading: false, error: false });
    });

    test('fetches and caches commits successfully', async () => {
      const commits = [
        { sha: 'aaa', authorName: 'Alice', date: '2025-01-01' },
        { sha: 'bbb', authorName: 'Bob', date: '2025-01-02' },
      ];

      const fetchFileCommits = vi.fn().mockResolvedValue(commits);

      const entry = {
        id: 'entry-2',
        locales: {
          en: { path: 'content/posts/en/hello.md' },
          fr: { path: 'content/posts/fr/hello.md' },
        },
      };

      (await import('$lib/services/backends')).backend.current = { fetchFileCommits };

      const { fetchEntryHistory } = await importModule();
      const result = await fetchEntryHistory(entry);

      expect(result).toEqual({ commits, loading: false, error: false });
      expect(fetchFileCommits).toHaveBeenCalledWith([
        'content/posts/en/hello.md',
        'content/posts/fr/hello.md',
      ]);
    });

    test('deduplicates paths for single_file i18n', async () => {
      const fetchFileCommits = vi.fn().mockResolvedValue([]);

      const entry = {
        id: 'entry-3',
        locales: {
          en: { path: 'content/posts/hello.md' },
          fr: { path: 'content/posts/hello.md' },
        },
      };

      (await import('$lib/services/backends')).backend.current = { fetchFileCommits };

      const { fetchEntryHistory } = await importModule();

      await fetchEntryHistory(entry);

      expect(fetchFileCommits).toHaveBeenCalledWith(['content/posts/hello.md']);
    });

    test('includes the files the entry had before it was renamed outside the CMS', async () => {
      const fetchFileCommits = vi.fn().mockResolvedValue([]);
      const collection = { name: 'posts' };
      const fields = [];
      const entry = { id: 'entry-4', locales: { en: { path: 'content/posts/hello.md' } } };

      (await import('$lib/services/backends')).backend.current = { fetchFileCommits };

      const { fetchEntryHistory } = await importModule();
      const { getEarlierEntryPaths } = await import('$lib/services/contents/entry/earlier-paths');

      await fetchEntryHistory(entry, { collection, fields });

      expect(getEarlierEntryPaths).toHaveBeenCalledWith({ collection, fields, entry });
      expect(fetchFileCommits).toHaveBeenCalledWith([
        'content/posts/hello.md',
        'content/posts/hi.md',
        'content/posts/hi.fr.md',
      ]);
    });

    test('returns error result when fetchFileCommits throws', async () => {
      const fetchFileCommits = vi.fn().mockRejectedValue(new Error('API error'));
      const entry = { id: 'entry-4', locales: { _default: { path: 'content/posts/hello.md' } } };

      (await import('$lib/services/backends')).backend.current = { fetchFileCommits };

      const { fetchEntryHistory } = await importModule();
      const result = await fetchEntryHistory(entry);

      expect(result).toEqual({ commits: [], loading: false, error: true });
    });

    test('caches error result and returns it on subsequent calls', async () => {
      const fetchFileCommits = vi.fn().mockRejectedValue(new Error('API error'));
      const entry = { id: 'entry-5', locales: { _default: { path: 'content/posts/hello.md' } } };

      (await import('$lib/services/backends')).backend.current = { fetchFileCommits };

      const { fetchEntryHistory } = await importModule();
      const result1 = await fetchEntryHistory(entry);

      expect(result1.error).toBe(true);

      // Second call should return cached error
      const result2 = await fetchEntryHistory(entry);

      expect(result2).toBe(result1);
      expect(fetchFileCommits).toHaveBeenCalledTimes(1);
    });

    /**
     * Create an unpublished entry.
     * @param {string} headSHA Head commit of its branch.
     */
    const unpublishedEntry = (headSHA) => ({
      id: 'entry-7',
      locales: { en: { path: 'content/posts/new.md' } },
      workflow: {
        previousPaths: ['content/posts/old.md'],
        pullRequest: { branch: 'cms/posts/old', headSHA },
      },
    });

    test('lists the commits of the workflow branch of an unpublished entry first', async () => {
      const fetchFileCommits = vi
        .fn()
        .mockImplementation(async (paths, ref) =>
          ref ? [{ sha: ref.sha }, { sha: 'published' }] : [{ sha: 'published' }],
        );

      (await import('$lib/services/backends')).backend.current = { fetchFileCommits };

      const { fetchEntryHistory } = await importModule();
      const entry = unpublishedEntry('head1');
      const { commits } = await fetchEntryHistory(entry);

      expect(commits).toEqual([
        { sha: 'head1', unpublished: true, branch: 'cms/posts/old' },
        { sha: 'published', onBranch: true },
      ]);
      expect(fetchFileCommits).toHaveBeenCalledWith([
        'content/posts/new.md',
        'content/posts/old.md',
      ]);

      // Cached until the draft is saved again
      await fetchEntryHistory(entry);
      expect(fetchFileCommits).toHaveBeenCalledTimes(2);

      const saved = await fetchEntryHistory(unpublishedEntry('head2'));

      expect(saved.commits[0].sha).toBe('head2');
    });

    test('leaves out branch commits older than a published history that is cut short', async () => {
      const published = [
        ...Array.from({ length: 100 }, (_, i) => ({
          sha: `p${i}`,
          date: new Date(2026, 0, 200 - i),
        })),
        // From another file of the entry, whose history is shorter
        { sha: 'other', date: new Date(2024, 0, 1) },
      ];

      const fetchFileCommits = vi.fn().mockImplementation(async (paths, ref) =>
        ref
          ? [
              { sha: 'draft', date: new Date(2026, 11, 1) },
              { sha: 'old', date: new Date(2025, 0, 1) },
            ]
          : published,
      );

      (await import('$lib/services/backends')).backend.current = { fetchFileCommits };

      const { fetchEntryHistory } = await importModule();
      const { commits } = await fetchEntryHistory(unpublishedEntry('head1'));

      expect(commits.filter(({ unpublished }) => unpublished).map(({ sha }) => sha)).toEqual([
        'draft',
      ]);
    });

    test('keeps the published history if the workflow branch can’t be read', async () => {
      const fetchFileCommits = vi.fn().mockImplementation(async (paths, ref) => {
        if (ref) {
          throw new Error('Not Found');
        }

        return [{ sha: 'published' }];
      });

      vi.spyOn(console, 'error').mockImplementation(() => {});
      (await import('$lib/services/backends')).backend.current = { fetchFileCommits };

      const { fetchEntryHistory } = await importModule();
      const result = await fetchEntryHistory(unpublishedEntry('head1'));

      expect(result).toMatchObject({ commits: [{ sha: 'published' }], error: false });

      // A partial result isn’t cached, so the branch is tried again
      await fetchEntryHistory(unpublishedEntry('head1'));
      expect(fetchFileCommits).toHaveBeenCalledTimes(4);
    });
  });

  describe('clearEntryHistoryCache()', () => {
    test('clears cache for the given entry', async () => {
      const commits = [{ sha: 'abc', authorName: 'Alice', date: '2025-01-01' }];
      const fetchFileCommits = vi.fn().mockResolvedValue(commits);
      const entry = { id: 'entry-6', locales: { _default: { path: 'content/posts/hello.md' } } };

      (await import('$lib/services/backends')).backend.current = { fetchFileCommits };

      const { fetchEntryHistory, clearEntryHistoryCache } = await importModule();

      await fetchEntryHistory(entry);

      expect(fetchFileCommits).toHaveBeenCalledTimes(1);

      // Clear cache
      clearEntryHistoryCache('entry-6');

      // Should fetch again
      await fetchEntryHistory(entry);

      expect(fetchFileCommits).toHaveBeenCalledTimes(2);
    });

    test('does not throw when entryId is not in cache', async () => {
      const { clearEntryHistoryCache } = await importModule();

      // Should not throw
      expect(() => clearEntryHistoryCache('nonexistent-entry')).not.toThrow();
    });

    test('retains cache for other entries after clearing one', async () => {
      const commits1 = [{ sha: 'aaa', authorName: 'Alice', date: '2025-01-01' }];
      const commits2 = [{ sha: 'bbb', authorName: 'Bob', date: '2025-01-02' }];
      const fetchFileCommits = vi.fn();
      const backendObj = { fetchFileCommits };
      const entry1 = { id: 'entry-a', locales: { _default: { path: 'content/posts/a.md' } } };
      const entry2 = { id: 'entry-b', locales: { _default: { path: 'content/posts/b.md' } } };

      (await import('$lib/services/backends')).backend.current = backendObj;

      const { fetchEntryHistory, clearEntryHistoryCache } = await importModule();

      // Fetch entry A
      fetchFileCommits.mockResolvedValue(commits1);

      const resultA = await fetchEntryHistory(entry1);

      expect(resultA.commits).toEqual(commits1);

      // Fetch entry B
      fetchFileCommits.mockResolvedValue(commits2);

      const resultB = await fetchEntryHistory(entry2);

      expect(resultB.commits).toEqual(commits2);
      expect(fetchFileCommits).toHaveBeenCalledTimes(2);

      // Clear cache for entry B only
      clearEntryHistoryCache('entry-b');

      // Entry A should still be cached
      const resultA2 = await fetchEntryHistory(entry1);

      expect(resultA2).toBe(resultA);
      expect(fetchFileCommits).toHaveBeenCalledTimes(2); // No additional fetch
    });
  });
});
