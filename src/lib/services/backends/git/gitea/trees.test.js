import { beforeEach, describe, expect, test, vi } from 'vitest';

import { fetchBlobSHAs } from '$lib/services/backends/git/gitea/trees';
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
});
