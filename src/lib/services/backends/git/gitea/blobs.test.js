import { beforeEach, describe, expect, test, vi } from 'vitest';

import { fetchRawFile, getRawFilePath } from '$lib/services/backends/git/gitea/blobs';
import { getWorkflowRepository } from '$lib/services/backends/git/gitea/fork';
import { repository } from '$lib/services/backends/git/gitea/repository';
import { fetchAPI } from '$lib/services/backends/git/shared/api';

vi.mock('$lib/services/backends/git/gitea/fork', () => ({
  getWorkflowRepository: vi.fn(),
}));

vi.mock('$lib/services/backends/git/gitea/repository', () => ({
  repository: {
    owner: 'test-owner',
    repo: 'test-repo',
    branch: 'main',
  },
}));

vi.mock('$lib/services/backends/git/shared/api', () => ({
  fetchAPI: vi.fn(),
}));

describe('Gitea blobs service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // A maintainer works on the configured repository unless a test says otherwise
    vi.mocked(getWorkflowRepository).mockReturnValue({ owner: 'test-owner', repo: 'test-repo' });
  });

  describe('getRawFilePath', () => {
    test('encodes the repository, each path segment and the ref', () => {
      expect(
        getRawFilePath({
          owner: 'my org',
          repo: 'my#repo',
          path: 'content/posts/a b?c#d.md',
          ref: 'cms/posts/a&b',
        }),
      ).toBe(
        '/repos/my%20org/my%23repo/raw/content/posts/a%20b%3Fc%23d.md?ref=cms%2Fposts%2Fa%26b',
      );
    });
  });

  describe('fetchRawFile', () => {
    test('should read the file from the configured branch by default', async () => {
      vi.mocked(fetchAPI).mockResolvedValue('# Hello');

      await expect(fetchRawFile('content/posts/hello.md')).resolves.toBe('# Hello');

      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/test-owner/test-repo/raw/content/posts/hello.md?ref=main',
        { responseType: 'text' },
      );
    });

    test('should read the file from the given branch', async () => {
      vi.mocked(fetchAPI).mockResolvedValue('# Hello');

      await fetchRawFile('content/posts/hello.md', 'cms/posts/hello');

      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/test-owner/test-repo/raw/content/posts/hello.md?ref=cms%2Fposts%2Fhello',
        { responseType: 'text' },
      );
    });

    test('should read a workflow branch from the contributor’s fork', async () => {
      vi.mocked(getWorkflowRepository).mockReturnValue({ owner: 'me', repo: 'fork' });
      vi.mocked(fetchAPI).mockResolvedValue('# Hello');

      await fetchRawFile('content/posts/hello.md', 'cms/me/fork/posts/hello');

      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/me/fork/raw/content/posts/hello.md?ref=cms%2Fme%2Ffork%2Fposts%2Fhello',
        { responseType: 'text' },
      );
    });

    test('should fall back to an empty ref without a configured branch', async () => {
      const { branch } = repository;

      repository.branch = undefined;
      vi.mocked(fetchAPI).mockResolvedValue('# Hello');

      await fetchRawFile('content/posts/hello.md');

      expect(fetchAPI).toHaveBeenCalledWith(
        '/repos/test-owner/test-repo/raw/content/posts/hello.md?ref=',
        { responseType: 'text' },
      );

      repository.branch = branch;
    });
  });
});
