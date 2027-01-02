import { beforeEach, describe, expect, test, vi } from 'vitest';

import { fetchBlobSHAs, fetchTreeChanges } from '$lib/services/backends/git/gitea/trees';
import { fetchAPI } from '$lib/services/backends/git/shared/api';
import { answerTreeRequest } from '$lib/test/gitea-trees';

vi.mock('$lib/services/backends/git/shared/api');

describe('Gitea trees service', () => {
  describe('fetchBlobSHAs', () => {
    const repoPath = { owner: 'alice', repo: 'website' };
    const TREES_PATH = '/repos/alice/website/git/trees';

    beforeEach(() => {
      vi.mocked(fetchAPI).mockImplementation(
        async (path) =>
          answerTreeRequest(path, {
            'README.md': 'readme-sha',
            'content/posts/a.md': 'a-sha',
            'content/posts/b.md': 'b-sha',
            'static/c.png': 'c-sha',
          }) ?? {},
      );
    });

    test('looks the files up by object ID, listing each folder once', async () => {
      const shas = await fetchBlobSHAs({
        repoPath,
        commitSHA: 'head1',
        paths: ['README.md', 'content/posts/a.md', 'content/posts/b.md'],
      });

      expect([...shas]).toEqual([
        ['README.md', 'readme-sha'],
        ['content/posts/a.md', 'a-sha'],
        ['content/posts/b.md', 'b-sha'],
      ]);
      // No path or name a tag could take over, and nothing for the folder without the files
      expect(vi.mocked(fetchAPI).mock.calls).toEqual([
        [`${TREES_PATH}/head1?page=1`],
        [`${TREES_PATH}/tree%3Acontent?page=1`],
        [`${TREES_PATH}/tree%3Acontent/posts?page=1`],
      ]);
    });

    test('leaves out a file that isn’t there, and a folder', async () => {
      const shas = await fetchBlobSHAs({
        repoPath,
        commitSHA: 'head1',
        paths: ['content/posts/x.md', 'missing/a.md', 'static', 'static/c.png'],
      });

      expect([...shas]).toEqual([['static/c.png', 'c-sha']]);
    });

    test('finds nothing without a commit', async () => {
      const shas = await fetchBlobSHAs({ repoPath, commitSHA: undefined, paths: ['README.md'] });

      expect(shas.size).toBe(0);
      expect(fetchAPI).not.toHaveBeenCalled();
    });

    test('passes a failure on rather than take the files for missing', async () => {
      const error = new Error('Not Found', { cause: { status: 404 } });

      vi.mocked(fetchAPI).mockRejectedValue(error);

      await expect(
        fetchBlobSHAs({ repoPath, commitSHA: 'head1', paths: ['README.md'] }),
      ).rejects.toBe(error);
    });
  });

  describe('fetchTreeChanges', () => {
    const args = {
      repoPath: { owner: 'alice', repo: 'website' },
      baseSHA: 'base',
      headSHA: 'head',
    };

    /**
     * Make a tree entry.
     * @param {string} path Name.
     * @param {string} sha Git object ID.
     * @param {string} [mode] Git file mode.
     * @returns {Record<string, string>} Entry.
     */
    const entry = (path, sha, mode = '100644') => ({
      path,
      sha,
      mode,
      type: { '040000': 'tree', 160000: 'commit' }[mode] ?? 'blob',
    });

    /**
     * Make a folder entry, whose SHA is also its key for {@link mockTrees}.
     * @param {string} path Name.
     * @param {string} sha Git object ID.
     * @returns {Record<string, string>} Entry.
     */
    const folder = (path, sha) => entry(path, sha, '040000');

    /**
     * Mock the listing of trees.
     * @param {Record<string, Record<string, string>[]>} trees Entries of each tree, by SHA.
     */
    const mockTrees = (trees) => {
      vi.mocked(fetchAPI).mockImplementation(async (path) => {
        const tree = trees[path.match(/trees\/([^?]+)/)?.[1] ?? ''];

        return { tree, truncated: false, total_count: tree.length };
      });
    };

    test('finds the files that differ, listing only the folders that do', async () => {
      mockTrees({
        base: [
          entry('same.md', 'a'),
          entry('changed.md', 'b'),
          entry('removed.md', 'c'),
          entry('run.sh', 'd'),
          entry('module', 'e', '160000'),
          folder('same', 'same-folder'),
          folder('posts', 'posts1'),
          folder('old', 'old-folder'),
        ],
        head: [
          entry('same.md', 'a'),
          entry('changed.md', 'b2'),
          entry('added.md', 'f'),
          entry('run.sh', 'd', '100755'),
          entry('module', 'e2', '160000'),
          folder('same', 'same-folder'),
          folder('posts', 'posts2'),
          folder('new', 'new-folder'),
        ],
        posts1: [entry('1.md', 'g'), entry('2.md', 'h')],
        posts2: [entry('1.md', 'g'), entry('2.md', 'h2')],
        'old-folder': [entry('a.md', 'i')],
        'new-folder': [entry('a.md', 'i')],
      });

      expect(Object.fromEntries(await fetchTreeChanges(args))).toEqual({
        'changed.md': 'modified',
        'removed.md': 'removed',
        'added.md': 'added',
        'run.sh': 'modified',
        module: 'modified',
        'posts/2.md': 'modified',
        'old/a.md': 'removed',
        'new/a.md': 'added',
      });
      expect(fetchAPI).not.toHaveBeenCalledWith(expect.stringContaining('same-folder'));
    });

    test('tells a file replaced with a folder, and the other way around', async () => {
      mockTrees({
        base: [entry('a', '1'), folder('b', 'b-folder')],
        head: [folder('a', 'a-folder'), entry('b', '2')],
        'a-folder': [entry('x.md', '3')],
        'b-folder': [entry('y.md', '4')],
      });

      expect(Object.fromEntries(await fetchTreeChanges(args))).toEqual({
        a: 'removed',
        'a/x.md': 'added',
        b: 'added',
        'b/y.md': 'removed',
      });
    });

    test('doesn’t miss a change to one of two entries with the same unreadable name', async () => {
      mockTrees({
        base: [entry('x\uFFFD', '1'), entry('x\uFFFD', '2'), folder('d\uFFFD', 'd1')],
        head: [
          entry('x\uFFFD', '3'),
          entry('x\uFFFD', '2'),
          folder('d\uFFFD', 'd2'),
          folder('d\uFFFD', 'd1'),
        ],
      });

      expect(Object.fromEntries(await fetchTreeChanges(args))).toEqual({
        'x\uFFFD': 'modified',
        'd\uFFFD': 'modified',
      });
    });

    test('finds nothing between two commits with the same files', async () => {
      mockTrees({ base: [entry('a.md', '1')], head: [entry('a.md', '1')] });

      expect((await fetchTreeChanges(args)).size).toBe(0);
    });
  });
});
