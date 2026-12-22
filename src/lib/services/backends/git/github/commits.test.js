import { encodeBase64 } from '@sveltia/utils/file';
import { sleep } from '@sveltia/utils/misc';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { saveProgress } from '$lib/services/backends/commit-progress';
import {
  commitChanges,
  fetchFileCommits,
  fetchLastCommit,
  findLandedCommit,
  getNextPayloadSize,
  INITIAL_COMMIT_PAYLOAD_SIZE,
  isStaleHeadError,
  MAX_COMMIT_PAYLOAD_SIZE,
  MIN_COMMIT_PAYLOAD_SIZE,
  STALE_HEAD_RECHECK_INTERVAL,
} from '$lib/services/backends/git/github/commits';
import {
  getBranchRepository,
  getContentRepository,
  getWorkflowRepository,
} from '$lib/services/backends/git/github/fork';
import { createGitDataCommit } from '$lib/services/backends/git/github/git-data';
import { repository } from '$lib/services/backends/git/github/repository';
import { fetchGraphQL } from '$lib/services/backends/git/shared/api';
import { SPLIT_COMMIT_COOLDOWN } from '$lib/services/backends/git/shared/commit-split';
import {
  createCommitMessage,
  signOffCommitMessage,
} from '$lib/services/backends/git/shared/commits';
import { repositoryHead } from '$lib/services/backends/git/shared/head';
import { user } from '$lib/services/user/account.svelte';
import { getGitHash } from '$lib/services/utils/file';
import { FILE_READ_CONCURRENCY } from '$lib/services/utils/scheduling';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { createConcurrencyProbe, createTrackedFile } from '$lib/test/concurrency';

// Mock dependencies
vi.mock('$lib/services/backends/git/github/fork');
vi.mock('$lib/services/backends/git/github/git-data', async (importOriginal) => {
  const { isSecondaryRateLimitError, RATE_LIMIT_DELAYS } = /** @type {any} */ (
    await importOriginal()
  );

  // The rate limit is told and waited for as the real module does
  return { createGitDataCommit: vi.fn(), isSecondaryRateLimitError, RATE_LIMIT_DELAYS };
});
vi.mock('$lib/services/user/account.svelte', () => ({ user: { account: undefined } }));
vi.mock('$lib/services/backends/git/github/repository');
vi.mock('$lib/services/backends/git/shared/api');
vi.mock('$lib/services/backends/git/shared/commits', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  createCommitMessage: vi.fn().mockReturnValue('Test commit message'),
  signOffCommitMessage: vi.fn((message) => message),
}));
vi.mock('$lib/services/backends/git/shared/head', () => ({
  repositoryHead: { current: '' },
}));
vi.mock('@sveltia/i18n', () => ({
  _: vi.fn(() => 'Translation message'),
}));
vi.mock('@sveltia/utils/file', () => ({
  encodeBase64: vi.fn().mockResolvedValue('base64content'),
}));
vi.mock('@sveltia/utils/misc', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  sleep: vi.fn().mockResolvedValue(undefined),
}));

// Mock global FileReader
Object.defineProperty(global, 'FileReader', {
  value: vi.fn().mockImplementation(() => ({
    readAsText: vi.fn(),
    result: '',
    onload: null,
    onerror: null,
  })),
});

describe('GitHub commits service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(encodeBase64).mockResolvedValue('base64content');
    Object.assign(repository, {
      owner: 'test-owner',
      repo: 'test-repo',
      branch: 'main',
    });
    forkedRepository.current = undefined;
    repositoryHead.current = '';
    user.account = undefined;
    vi.mocked(getWorkflowRepository).mockReturnValue({ owner: 'test-owner', repo: 'test-repo' });
    vi.mocked(getBranchRepository).mockImplementation((branch) => ({
      ...getWorkflowRepository(),
      branch,
    }));
  });

  describe('fetchLastCommit', () => {
    test('fetches last commit successfully', async () => {
      const mockCommit = {
        repository: {
          ref: {
            target: {
              history: {
                nodes: [
                  {
                    oid: 'abc123def456',
                    message: 'Test commit message',
                  },
                ],
              },
            },
          },
        },
      };

      vi.mocked(fetchGraphQL).mockResolvedValue(mockCommit);

      const result = await fetchLastCommit();

      expect(fetchGraphQL).toHaveBeenCalledWith(expect.stringContaining('query'), {
        owner: 'test-owner',
        repo: 'test-repo',
      });

      expect(result).toEqual({
        hash: 'abc123def456',
        message: 'Test commit message',
      });
    });

    test('fetches last commit on an Editorial Workflow branch', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: {
          ref: {
            target: {
              history: { nodes: [{ oid: 'abc123def456', message: 'Test commit message' }] },
            },
          },
        },
      });

      const result = await fetchLastCommit('cms/posts/hello');

      expect(fetchGraphQL).toHaveBeenCalledWith(expect.stringContaining('query'), {
        owner: 'test-owner',
        repo: 'test-repo',
        branch: 'cms/posts/hello',
      });

      expect(result).toEqual({
        hash: 'abc123def456',
        message: 'Test commit message',
      });
    });

    test('handles commit without author', async () => {
      const mockCommit = {
        repository: {
          ref: {
            target: {
              history: {
                nodes: [
                  {
                    oid: 'abc123def456',
                    message: 'Test commit',
                  },
                ],
              },
            },
          },
        },
      };

      vi.mocked(fetchGraphQL).mockResolvedValue(mockCommit);

      const result = await fetchLastCommit();

      expect(result).toEqual({
        hash: 'abc123def456',
        message: 'Test commit',
      });
    });

    test('throws error when repository not found', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({ repository: null });

      await expect(fetchLastCommit()).rejects.toThrow('Failed to retrieve the last commit hash.');
    });

    test('throws error when branch not found', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: { ref: null },
      });

      await expect(fetchLastCommit()).rejects.toThrow('Failed to retrieve the last commit hash.');
    });
  });

  describe('commitChanges', () => {
    test('commits changes successfully', async () => {
      const changes = /** @type {any[]} */ ([
        {
          action: 'create',
          path: 'content/test-entry.md',
          data: 'title: Test Entry\ncontent: Test content',
        },
        {
          action: 'update',
          path: 'content/updated-entry.md',
          data: 'title: Updated Entry\ncontent: Updated content',
        },
        {
          action: 'delete',
          path: 'content/deleted-entry.md',
        },
      ]);

      const options = /** @type {any} */ ({
        commitType: 'create',
        commitMessage: 'Add new entry',
        currentUser: {
          name: 'Test User',
          email: 'test@example.com',
        },
      });

      // Mock fetchLastCommit
      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({
          repository: {
            ref: {
              target: {
                history: {
                  nodes: [{ oid: 'base-commit-sha', message: 'Base commit' }],
                },
              },
            },
          },
        })
        .mockResolvedValueOnce({
          createCommitOnBranch: {
            commit: {
              oid: 'new-commit-sha',
              committedDate: '2023-01-01T00:00:00Z',
              file_0: { oid: 'file-sha-1' },
              file_1: { oid: 'file-sha-2' },
            },
          },
        });

      const result = await commitChanges(changes, options);

      expect(fetchGraphQL).toHaveBeenCalledTimes(2);
      expect(result).toEqual({
        sha: 'new-commit-sha',
        date: new Date('2023-01-01T00:00:00Z'),
        files: {
          'content/test-entry.md': { sha: 'file-sha-1' },
          'content/updated-entry.md': { sha: 'file-sha-2' },
        },
      });
    });

    test('sends a signed-off message as a headline and a body', async () => {
      vi.mocked(signOffCommitMessage).mockReturnValueOnce(
        'Test commit message\n\nSigned-off-by: Test User <test@example.com>',
      );
      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({
          repository: { ref: { target: { history: { nodes: [{ oid: 'base-sha' }] } } } },
        })
        .mockResolvedValueOnce({
          createCommitOnBranch: {
            commit: { oid: 'new-commit-sha', committedDate: '2023-01-01T00:00:00Z' },
          },
        });

      await commitChanges([], /** @type {any} */ ({ commitType: 'update' }));

      expect(signOffCommitMessage).toHaveBeenCalledWith('Test commit message');
      expect(vi.mocked(fetchGraphQL).mock.calls[1][1]?.input.message).toEqual({
        headline: 'Test commit message',
        body: 'Signed-off-by: Test User <test@example.com>',
      });
    });

    test('sends a message without a body as a headline only', async () => {
      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({
          repository: { ref: { target: { history: { nodes: [{ oid: 'base-sha' }] } } } },
        })
        .mockResolvedValueOnce({
          createCommitOnBranch: {
            commit: { oid: 'new-commit-sha', committedDate: '2023-01-01T00:00:00Z' },
          },
        });

      await commitChanges([], /** @type {any} */ ({ commitType: 'update' }));

      expect(vi.mocked(fetchGraphQL).mock.calls[1][1]?.input.message).toEqual({
        headline: 'Test commit message',
      });
    });

    test('skips the head lookup when the caller already knows it', async () => {
      const changes = /** @type {any[]} */ ([]);

      const options = /** @type {any} */ ({
        commitType: 'create',
        branch: 'cms/posts/hello',
        headOid: 'known-head-sha',
      });

      vi.mocked(fetchGraphQL).mockResolvedValueOnce({
        createCommitOnBranch: {
          commit: { oid: 'new-commit-sha', committedDate: '2023-01-01T00:00:00Z' },
        },
      });

      await commitChanges(changes, options);

      // Only the commit mutation, with no request to look the branch head up first
      expect(fetchGraphQL).toHaveBeenCalledTimes(1);

      expect(fetchGraphQL).toHaveBeenCalledWith(
        expect.stringContaining('createCommitOnBranch'),
        {
          input: expect.objectContaining({ expectedHeadOid: 'known-head-sha' }),
        },
        { retryable: true },
      );
    });

    test('expects the head the loaded site data reflects on the configured branch', async () => {
      repositoryHead.current = 'loaded-head-sha';

      vi.mocked(fetchGraphQL).mockResolvedValueOnce({
        createCommitOnBranch: {
          commit: { oid: 'new-commit-sha', committedDate: '2023-01-01T00:00:00Z' },
        },
      });

      await commitChanges([], /** @type {any} */ ({ commitType: 'update' }));

      // No lookup: the known head is what the commit must go on top of
      expect(fetchGraphQL).toHaveBeenCalledTimes(1);
      expect(fetchGraphQL).toHaveBeenCalledWith(
        expect.stringContaining('createCommitOnBranch'),
        {
          input: expect.objectContaining({ expectedHeadOid: 'loaded-head-sha' }),
        },
        { retryable: true },
      );
    });

    test('still looks the head up for a workflow branch', async () => {
      repositoryHead.current = 'loaded-head-sha';

      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({
          repository: {
            ref: { target: { history: { nodes: [{ oid: 'branch-head-sha', message: '' }] } } },
          },
        })
        .mockResolvedValueOnce({
          createCommitOnBranch: {
            commit: { oid: 'new-commit-sha', committedDate: '2023-01-01T00:00:00Z' },
          },
        });

      await commitChanges([], /** @type {any} */ ({ commitType: 'update', branch: 'cms/posts/a' }));

      expect(fetchGraphQL).toHaveBeenCalledTimes(2);
      expect(fetchGraphQL).toHaveBeenLastCalledWith(
        expect.stringContaining('createCommitOnBranch'),
        { input: expect.objectContaining({ expectedHeadOid: 'branch-head-sha' }) },
        { retryable: true },
      );
    });

    test('doesn’t look for a landed commit after a request refused outright', async () => {
      repositoryHead.current = 'loaded-head-sha';

      const apiError = new Error('Server responded with an error', { cause: { status: 403 } });

      vi.mocked(fetchGraphQL)
        .mockRejectedValueOnce(apiError)
        .mockResolvedValueOnce({
          repository: {
            ref: { target: { history: { nodes: [{ oid: 'loaded-head-sha', message: '' }] } } },
          },
        });

      await expect(commitChanges([], /** @type {any} */ ({ commitType: 'update' }))).rejects.toBe(
        apiError,
      );
      // Only the head is looked up, for the check for a moved branch
      expect(fetchGraphQL).toHaveBeenCalledTimes(2);
      expect(vi.mocked(fetchGraphQL).mock.calls[1][0]).toContain('history(first: 1)');
    });

    test('reports a commit refused because the branch has moved', async () => {
      repositoryHead.current = 'loaded-head-sha';

      const apiError = new Error('Server responded with an error', {
        cause: { status: 200, message: 'Expected branch to point to "loaded-head-sha"' },
      });

      vi.mocked(fetchGraphQL)
        .mockRejectedValueOnce(apiError)
        // The head lookup that follows finds a commit on top of a different one
        .mockResolvedValueOnce({
          repository: {
            ref: {
              target: { oid: 'someone-elses-sha', parents: { nodes: [{ oid: 'another-sha' }] } },
            },
          },
        });

      await expect(
        commitChanges([], /** @type {any} */ ({ commitType: 'update' })),
      ).rejects.toThrow('The branch has moved since the site data was loaded.');
      // The head isn’t looked up again
      expect(fetchGraphQL).toHaveBeenCalledTimes(2);
    });

    test('passes any other failure on when the head is where it was expected', async () => {
      repositoryHead.current = 'loaded-head-sha';

      const apiError = new Error('Server responded with an error', { cause: { status: 500 } });

      vi.mocked(fetchGraphQL)
        .mockRejectedValueOnce(apiError)
        .mockResolvedValueOnce({ repository: { ref: { target: { oid: 'loaded-head-sha' } } } });

      await expect(commitChanges([], /** @type {any} */ ({ commitType: 'update' }))).rejects.toBe(
        apiError,
      );
      expect(fetchGraphQL).toHaveBeenCalledTimes(2);
    });

    test('passes the failure on when the head can’t be looked up afterwards', async () => {
      repositoryHead.current = 'loaded-head-sha';

      const apiError = new Error('Server responded with an error', { cause: { status: 500 } });

      vi.mocked(fetchGraphQL)
        .mockRejectedValueOnce(apiError)
        .mockRejectedValueOnce(new Error('Failed to send the request'));

      await expect(commitChanges([], /** @type {any} */ ({ commitType: 'update' }))).rejects.toBe(
        apiError,
      );
    });

    test('passes a failure on a workflow branch on without checking for a moved branch', async () => {
      const apiError = new Error('Server responded with an error', { cause: { status: 500 } });

      vi.mocked(fetchGraphQL)
        .mockRejectedValueOnce(apiError)
        // The branch has moved, but not with the commit
        .mockResolvedValueOnce({ repository: { ref: { target: { oid: 'other' } } } });

      await expect(
        commitChanges(
          [],
          /** @type {any} */ ({ commitType: 'update', branch: 'cms/posts/a', headOid: 'known' }),
        ),
      ).rejects.toBe(apiError);
      expect(fetchGraphQL).toHaveBeenCalledTimes(2);
    });

    test('handles empty changes', async () => {
      const changes = /** @type {any[]} */ ([]);

      const options = /** @type {any} */ ({
        commitType: 'update',
        commitMessage: 'No changes',
        currentUser: {
          name: 'Test User',
          email: 'test@example.com',
        },
      });

      // Mock fetchLastCommit and commitChanges
      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({
          repository: {
            ref: {
              target: {
                history: {
                  nodes: [{ oid: 'base-commit-sha', message: 'Base commit' }],
                },
              },
            },
          },
        })
        .mockResolvedValueOnce({
          createCommitOnBranch: {
            commit: {
              oid: 'empty-commit-sha',
              committedDate: '2023-01-01T00:00:00Z',
            },
          },
        });

      const result = await commitChanges(changes, options);

      expect(result.sha).toBe('empty-commit-sha');
    });

    test('handles API errors', async () => {
      const changes = /** @type {any[]} */ ([
        {
          action: 'create',
          path: 'content/test-entry.md',
          data: 'title: Test Entry',
        },
      ]);

      const options = /** @type {any} */ ({
        commitType: 'create',
        commitMessage: 'Add new entry',
        currentUser: {
          name: 'Test User',
          email: 'test@example.com',
        },
      });

      const error = new Error('API Error');

      vi.mocked(fetchGraphQL).mockRejectedValue(error);

      await expect(commitChanges(changes, options)).rejects.toThrow('API Error');
    });

    test('builds correct GraphQL mutation', async () => {
      const changes = /** @type {any[]} */ ([
        {
          action: 'create',
          path: 'new-file.md',
          data: 'content',
        },
      ]);

      const options = /** @type {any} */ ({
        commitType: 'create',
        commitMessage: 'Add new file',
        currentUser: {
          name: 'Test User',
          email: 'test@example.com',
        },
      });

      // Mock fetchLastCommit and commitChanges
      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({
          repository: {
            ref: {
              target: {
                history: {
                  nodes: [{ oid: 'base-sha', message: 'Base' }],
                },
              },
            },
          },
        })
        .mockResolvedValueOnce({
          createCommitOnBranch: {
            commit: {
              oid: 'test-sha',
              committedDate: '2023-01-01T00:00:00Z',
              file_0: { oid: 'file-sha' },
            },
          },
        });

      await commitChanges(changes, options);

      expect(fetchGraphQL).toHaveBeenNthCalledWith(
        2,
        expect.stringContaining('mutation'),
        expect.objectContaining({
          input: expect.objectContaining({
            branch: {
              repositoryNameWithOwner: 'test-owner/test-repo',
              branchName: 'main',
            },
            expectedHeadOid: 'base-sha',
          }),
        }),
        { retryable: true },
      );
    });

    test('handles changes with undefined data', async () => {
      const changes = /** @type {any[]} */ ([
        {
          action: 'create',
          path: 'empty-file.md',
          data: undefined, // This should trigger the data ?? '' fallback
        },
      ]);

      const options = /** @type {any} */ ({
        commitType: 'create',
        commitMessage: 'Add empty file',
        currentUser: {
          name: 'Test User',
          email: 'test@example.com',
        },
      });

      // Mock fetchLastCommit and commitChanges
      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({
          repository: {
            ref: {
              target: {
                history: {
                  nodes: [{ oid: 'base-sha', message: 'Base' }],
                },
              },
            },
          },
        })
        .mockResolvedValueOnce({
          createCommitOnBranch: {
            commit: {
              oid: 'empty-file-sha',
              committedDate: '2023-01-01T00:00:00Z',
              file_0: { oid: 'empty-content-sha' },
            },
          },
        });

      const result = await commitChanges(changes, options);

      expect(result.sha).toBe('empty-file-sha');
      // Verify that encodeBase64 was called with empty string
      expect(vi.mocked(encodeBase64)).toHaveBeenCalledWith('');
    });

    test('skips OID query for files over 10 MB', async () => {
      const largeFile = new File([new ArrayBuffer(11 * 1024 * 1024)], 'large-file.pdf', {
        type: 'application/pdf',
      });

      const changes = /** @type {any[]} */ ([
        {
          action: 'create',
          path: 'content/small-entry.md',
          data: 'title: Small Entry',
        },
        {
          action: 'create',
          path: 'public/files/large-file.pdf',
          data: largeFile,
        },
      ]);

      const options = /** @type {any} */ ({
        commitType: 'create',
      });

      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({
          repository: {
            ref: {
              target: {
                history: {
                  nodes: [{ oid: 'base-sha', message: 'Base' }],
                },
              },
            },
          },
        })
        // The large file is over the size of a commit, so it goes on its own
        .mockResolvedValueOnce({
          createCommitOnBranch: {
            commit: {
              oid: 'commit-sha-1',
              committedDate: '2023-01-01T00:00:00Z',
              // file_1 is not present because the large file OID query was skipped
            },
          },
        })
        .mockResolvedValueOnce({
          createCommitOnBranch: {
            commit: {
              oid: 'commit-sha',
              committedDate: '2023-01-01T00:00:00Z',
              file_0: { oid: 'small-file-sha' },
            },
          },
        });

      const result = await commitChanges(changes, options);

      // Verify the mutation queries only include an OID lookup for the small file
      const queries = vi
        .mocked(fetchGraphQL)
        .mock.calls.slice(1)
        .map(([query]) => /** @type {string} */ (query));

      expect(queries).toHaveLength(2);
      expect(queries[0]).not.toContain('file_1: file(path:');
      expect(queries[1]).toContain('file_0: file(path: "content/small-entry.md") { oid }');

      expect(result.files).toEqual({
        'content/small-entry.md': { sha: 'small-file-sha' },
        'public/files/large-file.pdf': { sha: undefined, file: largeFile },
      });
    });

    test('skips OID query when all files are over 10 MB', async () => {
      const largeFile = new File([new ArrayBuffer(11 * 1024 * 1024)], 'large.bin', {
        type: 'application/octet-stream',
      });

      const changes = /** @type {any[]} */ ([
        {
          action: 'create',
          path: 'public/files/large.bin',
          data: largeFile,
        },
      ]);

      const options = /** @type {any} */ ({
        commitType: 'create',
      });

      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({
          repository: {
            ref: {
              target: {
                history: {
                  nodes: [{ oid: 'base-sha', message: 'Base' }],
                },
              },
            },
          },
        })
        .mockResolvedValueOnce({
          createCommitOnBranch: {
            commit: {
              oid: 'commit-sha',
              committedDate: '2023-01-01T00:00:00Z',
            },
          },
        });

      const result = await commitChanges(changes, options);
      const mutationCall = vi.mocked(fetchGraphQL).mock.calls[1];
      const query = /** @type {string} */ (mutationCall[0]);

      expect(query).not.toContain('file(path:');
      expect(result.files).toEqual({
        'public/files/large.bin': { sha: undefined, file: largeFile },
      });
    });

    test('includes OID query for files at exactly 10 MB', async () => {
      const exactFile = new File([new ArrayBuffer(10 * 1024 * 1024)], 'exact.bin', {
        type: 'application/octet-stream',
      });

      const changes = /** @type {any[]} */ ([
        {
          action: 'create',
          path: 'public/files/exact.bin',
          data: exactFile,
        },
      ]);

      const options = /** @type {any} */ ({
        commitType: 'create',
      });

      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({
          repository: {
            ref: {
              target: {
                history: {
                  nodes: [{ oid: 'base-sha', message: 'Base' }],
                },
              },
            },
          },
        })
        .mockResolvedValueOnce({
          createCommitOnBranch: {
            commit: {
              oid: 'commit-sha',
              committedDate: '2023-01-01T00:00:00Z',
              file_0: { oid: 'exact-file-sha' },
            },
          },
        });

      const result = await commitChanges(changes, options);
      const mutationCall = vi.mocked(fetchGraphQL).mock.calls[1];
      const query = /** @type {string} */ (mutationCall[0]);

      expect(query).toContain('file_0: file(path: "public/files/exact.bin") { oid }');
      expect(result.files).toEqual({
        'public/files/exact.bin': { sha: 'exact-file-sha' },
      });
    });
  });

  describe('reconciling a commit that landed', () => {
    const entry = '---\ntitle: A\n---\n';
    const image = new File(['image'], 'a.jpg');
    const largeImage = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'b.jpg');

    const refused = new Error('Server responded with an error', {
      cause: { status: 200, message: 'Expected branch to point to "head0"' },
    });

    /**
     * Get the branch lookup response for a commit with the given properties.
     * @param {Record<string, any>} [overrides] Properties to replace.
     * @returns {Promise<Record<string, any>>} Response.
     */
    const getLookup = async (overrides = {}) => ({
      repository: {
        ref: {
          target: {
            oid: 'c1',
            committedDate: '2026-11-01T12:00:00Z',
            message: 'Test commit message\r\n\r\nBody',
            parents: { nodes: [{ oid: 'head0' }] },
            file_0: { oid: await getGitHash(entry) },
            file_1: { oid: await getGitHash(image) },
            file_2: { name: 'b.jpg' },
            removed_0: null,
            ...overrides,
          },
        },
      },
    });

    const args = {
      owner: 'test-owner',
      repo: 'test-repo',
      branch: 'main',
      expectedHeadOid: 'head0',
      additions: [
        { index: 0, path: 'posts/a.md', data: entry, size: 0 },
        { index: 1, path: 'images/a.jpg', data: image, size: 0 },
        { index: 2, path: 'images/b.jpg', data: largeImage, size: 0 },
      ],
      deletions: [{ path: 'posts/old.md' }, { path: 'posts/a.md' }],
      message: 'Test commit message\n\nBody',
    };

    test('takes a refused repeat of a commit that landed for the commit', async () => {
      repositoryHead.current = 'head0';
      vi.mocked(fetchGraphQL)
        .mockRejectedValueOnce(refused)
        .mockResolvedValueOnce(await getLookup());

      // A file too large to resolve, which goes in a commit of its own, is covered by the tests of
      // `findLandedCommit` below
      const result = await commitChanges(
        /** @type {any} */ ([
          { action: 'create', path: 'posts/a.md', data: entry },
          { action: 'create', path: 'images/a.jpg', data: image },
          { action: 'delete', path: 'posts/old.md' },
        ]),
        /** @type {any} */ ({ commitType: 'create' }),
      );

      expect(result.sha).toBe('c1');
      expect(result.date).toEqual(new Date('2026-11-01T12:00:00Z'));
      expect(result.files['posts/a.md'].sha).toBe(await getGitHash(entry));
      expect(result.files['images/a.jpg'].sha).toBe(await getGitHash(image));

      const [query, variables] = vi.mocked(fetchGraphQL).mock.calls[1];

      expect(variables).toEqual({ owner: 'test-owner', repo: 'test-repo', branch: 'main' });
      expect(query).toContain('file_1: file(path: "images/a.jpg") { oid }');
      expect(query).toContain('removed_0: file(path: "posts/old.md") { name }');
    });

    /** GitHub’s refusal of a commit whose expected head the branch no longer points at. */
    const staleHead = new Error('Server responded with an error', {
      cause: {
        status: 200,
        message: 'Expected branch to point to "head0" but it did not.  Pull and try again.',
        errors: [{ type: 'STALE_DATA', message: 'Expected branch to point to "head0"' }],
      },
    });

    test('looks the branch up again when a replica hasn’t caught up with the commit', async () => {
      repositoryHead.current = 'head0';
      vi.mocked(fetchGraphQL)
        .mockRejectedValueOnce(staleHead)
        // The first lookup still finds the branch where the commit was to go on top of
        .mockResolvedValueOnce(await getLookup({ oid: 'head0' }))
        .mockResolvedValueOnce(await getLookup());

      const result = await commitChanges(
        /** @type {any} */ ([
          { action: 'create', path: 'posts/a.md', data: entry },
          { action: 'create', path: 'images/a.jpg', data: image },
          { action: 'delete', path: 'posts/old.md' },
        ]),
        /** @type {any} */ ({ commitType: 'create' }),
      );

      expect(result.sha).toBe('c1');
      expect(sleep).toHaveBeenCalledExactlyOnceWith(STALE_HEAD_RECHECK_INTERVAL);
    });

    test('gives up on a commit refused over a stale head after a few lookups', async () => {
      repositoryHead.current = 'head0';
      vi.mocked(fetchGraphQL)
        .mockRejectedValueOnce(staleHead)
        .mockResolvedValue(await getLookup({ oid: 'head0' }));

      await expect(
        commitChanges(
          /** @type {any} */ ([{ action: 'create', path: 'posts/a.md', data: entry }]),
          /** @type {any} */ ({ commitType: 'create' }),
        ),
      ).rejects.toBe(staleHead);
      expect(sleep).toHaveBeenCalledTimes(3);
      // The commit and four lookups, the last of which the check for a moved branch reuses
      expect(fetchGraphQL).toHaveBeenCalledTimes(5);
    });

    test('doesn’t look a branch up again after any other failure', async () => {
      repositoryHead.current = 'head0';
      vi.mocked(fetchGraphQL)
        .mockRejectedValueOnce(refused)
        .mockResolvedValue(await getLookup({ oid: 'head0' }));

      await expect(
        commitChanges(
          /** @type {any} */ ([{ action: 'create', path: 'posts/a.md', data: entry }]),
          /** @type {any} */ ({ commitType: 'create' }),
        ),
      ).rejects.toBe(refused);
      expect(sleep).not.toHaveBeenCalled();
    });

    test('reports the moved branch when the head lookup fails, as before', async () => {
      repositoryHead.current = 'head0';
      vi.mocked(fetchGraphQL)
        .mockRejectedValueOnce(refused)
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce({
          repository: {
            ref: { target: { history: { nodes: [{ oid: 'someone-elses-sha', message: '' }] } } },
          },
        });

      await expect(
        commitChanges([], /** @type {any} */ ({ commitType: 'update' })),
      ).rejects.toThrow('The branch has moved since the site data was loaded.');
    });

    test('returns the commit that landed with the intended changes', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValueOnce(await getLookup());

      const { head, commit } = await findLandedCommit(/** @type {any} */ (args));

      expect(head).toBe('c1');
      expect(commit).toEqual({
        oid: 'c1',
        committedDate: '2026-11-01T12:00:00Z',
        file_0: { oid: await getGitHash(entry) },
        file_1: { oid: await getGitHash(image) },
        file_2: { oid: await getGitHash(largeImage) },
      });

      // A path that is deleted and added again is checked as an addition
      expect(vi.mocked(fetchGraphQL).mock.calls[0][0]).not.toContain('removed_1');
    });

    test.each([
      ['the branch has not moved', { oid: 'head0' }],
      ['the commit is on top of another one', { parents: { nodes: [{ oid: 'other' }] } }],
      ['the commit is a merge', { parents: { nodes: [{ oid: 'head0' }, { oid: 'other' }] } }],
      ['the commit has no parents', { parents: undefined }],
      ['the headline differs', { message: 'Update post' }],
      ['a deleted file is still there', { removed_0: { name: 'old.md' } }],
      ['an added file is missing', { file_2: null }],
      ['an added file has other content', { file_1: { oid: 'other' } }],
    ])('returns no commit when %s', async (_label, overrides) => {
      vi.mocked(fetchGraphQL).mockResolvedValueOnce(await getLookup(overrides));

      const { head, commit } = await findLandedCommit(/** @type {any} */ (args));

      expect(head).toBe(/** @type {any} */ (overrides).oid ?? 'c1');
      expect(commit).toBeUndefined();
    });

    test('reads only a few of the added files at a time', async () => {
      const probe = createConcurrencyProbe();

      const additions = Array.from({ length: FILE_READ_CONCURRENCY * 3 }, (_, index) => ({
        index,
        path: `images/${index}.jpg`,
        data: createTrackedFile(probe, `${index}.jpg`),
        size: 1,
      }));

      vi.mocked(fetchGraphQL).mockResolvedValueOnce(
        await getLookup(
          Object.fromEntries(additions.map(({ index }) => [`file_${index}`, { oid: 'other' }])),
        ),
      );

      await findLandedCommit(/** @type {any} */ ({ ...args, additions, deletions: [] }));

      expect(probe.max).toBe(FILE_READ_CONCURRENCY);
    });

    test('returns no head when the branch is gone', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValueOnce({ repository: { ref: null } });

      expect(await findLandedCommit(/** @type {any} */ (args))).toEqual({ head: null });
    });

    test('checks a file without data against an empty one', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValueOnce({
        repository: {
          ref: {
            target: {
              oid: 'c1',
              committedDate: '2026-11-01T12:00:00Z',
              message: 'Test commit message',
              parents: { nodes: [{ oid: 'head0' }] },
              file_0: { oid: await getGitHash('') },
            },
          },
        },
      });

      const { commit } = await findLandedCommit(
        /** @type {any} */ ({
          ...args,
          additions: [{ index: 0, path: 'empty.txt', size: 0 }],
          deletions: [],
        }),
      );

      expect(commit?.oid).toBe('c1');
    });
  });

  describe('isStaleHeadError', () => {
    test('detects a commit refused over a stale head', () => {
      expect(
        isStaleHeadError(new Error('x', { cause: { errors: [{ type: 'STALE_DATA' }] } })),
      ).toBe(true);
      expect(isStaleHeadError(new Error('x', { cause: { errors: [{ type: 'NOT_FOUND' }] } }))).toBe(
        false,
      );
      expect(isStaleHeadError(new Error('x', { cause: { status: 422 } }))).toBe(false);
      expect(isStaleHeadError(undefined)).toBe(false);
    });
  });

  describe('getNextPayloadSize', () => {
    test('targets five seconds of upload at the measured speed', () => {
      // 6 MB in 12 seconds is 0.5 MB a second
      expect(getNextPayloadSize(6 * 1024 * 1024, 12000)).toBe(2.5 * 1024 * 1024);
    });

    test('stays within the limits', () => {
      expect(getNextPayloadSize(1024, 10000)).toBe(MIN_COMMIT_PAYLOAD_SIZE);
      expect(getNextPayloadSize(MAX_COMMIT_PAYLOAD_SIZE, 1000)).toBe(MAX_COMMIT_PAYLOAD_SIZE);
      expect(getNextPayloadSize(1024 * 1024, 0)).toBe(MAX_COMMIT_PAYLOAD_SIZE);
    });
  });

  describe('commitChanges with a large changeset', () => {
    const halfPayload = 'a'.repeat(MAX_COMMIT_PAYLOAD_SIZE / 2 + 1);

    /**
     * Make an image whose Base64-encoded contents, which the commits are planned with, take just
     * over half of the largest commit, so two of them don’t fit in one.
     * @param {string} name File name.
     * @returns {File} Image.
     */
    const halfImage = (name) =>
      new File([new Uint8Array((MAX_COMMIT_PAYLOAD_SIZE * 3) / 8 + 3)], name);

    const imageChanges = /** @type {any[]} */ ([
      { action: 'create', path: 'images/image1.webp', data: halfImage('image1.webp') },
      { action: 'create', path: 'images/image2.webp', data: halfImage('image2.webp') },
    ]);

    /**
     * Get a commit response.
     * @param {string} oid Commit SHA.
     * @returns {any} Response.
     */
    const committed = (oid) => ({
      createCommitOnBranch: { commit: { oid, committedDate: '2023-01-01T00:00:00Z' } },
    });

    const secondaryRateLimit = new Error('Server responded with an error', {
      cause: { status: 403, message: 'You have exceeded a secondary rate limit.' },
    });

    test('waits between split commits', async () => {
      repositoryHead.current = 'loaded-head-sha';
      vi.mocked(encodeBase64).mockResolvedValue(halfPayload);
      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce(committed('sha-1'))
        .mockResolvedValueOnce(committed('sha-2'));

      await commitChanges(imageChanges, /** @type {any} */ ({ commitType: 'uploadMedia' }));

      expect(sleep).toHaveBeenCalledExactlyOnceWith(SPLIT_COMMIT_COOLDOWN);
    });

    test('sends a commit refused by the secondary rate limit again after a long wait', async () => {
      repositoryHead.current = 'loaded-head-sha';
      vi.mocked(encodeBase64).mockResolvedValue(halfPayload);
      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce(committed('sha-1'))
        .mockRejectedValueOnce(secondaryRateLimit)
        // The branch is checked for someone else’s commit after the refusal
        .mockResolvedValueOnce({ repository: { ref: { target: { oid: 'sha-1' } } } })
        .mockResolvedValueOnce(committed('sha-2'));

      const result = await commitChanges(
        imageChanges,
        /** @type {any} */ ({ commitType: 'uploadMedia' }),
      );

      expect(result.sha).toBe('sha-2');
      expect(vi.mocked(sleep).mock.calls).toEqual([[SPLIT_COMMIT_COOLDOWN], [15_000]]);

      const inputs = vi
        .mocked(fetchGraphQL)
        .mock.calls.filter(([query]) => query.includes('createCommitOnBranch'))
        .map(([, variables]) => /** @type {any} */ (variables).input);

      // The same commit goes on top of the same head
      expect(inputs).toHaveLength(3);
      expect(inputs[2]).toEqual(inputs[1]);
      expect(inputs[2].expectedHeadOid).toBe('sha-1');
    });

    test('gives up on the secondary rate limit after three retries', async () => {
      repositoryHead.current = 'loaded-head-sha';
      vi.mocked(fetchGraphQL).mockImplementation(async (query) => {
        if (query.includes('createCommitOnBranch')) {
          throw secondaryRateLimit;
        }

        return { repository: { ref: { target: { oid: 'loaded-head-sha' } } } };
      });

      await expect(
        commitChanges(
          /** @type {any} */ ([{ action: 'create', path: 'a.md', data: 'a' }]),
          /** @type {any} */ ({ commitType: 'create' }),
        ),
      ).rejects.toThrow(secondaryRateLimit);
      expect(vi.mocked(sleep).mock.calls).toEqual([[15_000], [30_000], [60_000]]);
    });

    test('commits the changes in several commits, each on top of the previous one', async () => {
      repositoryHead.current = 'loaded-head-sha';

      const half = 'a'.repeat(MAX_COMMIT_PAYLOAD_SIZE / 2 + 1);

      vi.mocked(encodeBase64).mockImplementation(async (data) =>
        typeof data === 'string' ? 'entry' : half,
      );

      const image1 = halfImage('image1.webp');
      const image2 = halfImage('image2.webp');

      const changes = /** @type {any[]} */ ([
        { action: 'update', path: 'content/entry.json', data: '{}' },
        { action: 'create', path: 'images/image1.webp', data: image1 },
        { action: 'create', path: 'images/image2.webp', data: image2 },
        { action: 'delete', path: 'images/old.webp' },
      ]);

      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({
          createCommitOnBranch: {
            commit: { oid: 'sha-1', committedDate: '2023-01-01T00:00:00Z', file_1: { oid: 'i1' } },
          },
        })
        .mockResolvedValueOnce({
          createCommitOnBranch: {
            commit: {
              oid: 'sha-2',
              committedDate: '2023-01-02T00:00:00Z',
              file_0: { oid: 'e' },
              file_2: { oid: 'i2' },
            },
          },
        });

      const result = await commitChanges(changes, /** @type {any} */ ({ commitType: 'update' }));
      const { calls } = vi.mocked(fetchGraphQL).mock;

      expect(calls).toHaveLength(2);

      const [firstQuery, { input: firstInput }] = /** @type {any} */ (calls[0]);
      const [secondQuery, { input: secondInput }] = /** @type {any} */ (calls[1]);

      // The first image goes on its own, on top of the loaded head
      expect(firstInput.expectedHeadOid).toBe('loaded-head-sha');
      expect(firstInput.fileChanges).toEqual({
        additions: [{ path: 'images/image1.webp', contents: half }],
        deletions: [],
      });
      expect(firstQuery).toContain('file_1: file(path: "images/image1.webp") { oid }');
      expect(firstQuery).not.toContain('file_0');

      // The entry comes last along with the deletion, on top of the first commit
      expect(secondInput.expectedHeadOid).toBe('sha-1');
      expect(secondInput.fileChanges).toEqual({
        additions: [
          { path: 'images/image2.webp', contents: half },
          { path: 'content/entry.json', contents: 'entry' },
        ],
        deletions: [{ path: 'images/old.webp' }],
      });
      expect(secondQuery).toContain('file_0: file(path: "content/entry.json") { oid }');
      expect(secondQuery).toContain('file_2: file(path: "images/image2.webp") { oid }');

      expect(result).toEqual({
        sha: 'sha-2',
        date: new Date('2023-01-02T00:00:00Z'),
        files: {
          'content/entry.json': { sha: 'e' },
          'images/image1.webp': { sha: 'i1' },
          'images/image2.webp': { sha: 'i2' },
        },
      });
    });

    test('reports the commits made until the save ends', async () => {
      repositoryHead.current = 'loaded-head-sha';

      const half = 'a'.repeat(MAX_COMMIT_PAYLOAD_SIZE / 2 + 1);

      vi.mocked(encodeBase64).mockImplementation(async (data) =>
        typeof data === 'string' ? 'entry' : half,
      );

      /** @type {any[]} */
      const reported = [];
      let count = 0;

      vi.mocked(fetchGraphQL).mockImplementation(async () => {
        reported.push(saveProgress.current);
        count += 1;

        return {
          createCommitOnBranch: {
            commit: { oid: `sha-${count}`, committedDate: '2023-01-01T00:00:00Z' },
          },
        };
      });

      await commitChanges(
        /** @type {any[]} */ ([
          { action: 'update', path: 'content/entry.json', data: '{}' },
          { action: 'create', path: 'images/image1.webp', data: halfImage('image1.webp') },
          { action: 'create', path: 'images/image2.webp', data: halfImage('image2.webp') },
        ]),
        /** @type {any} */ ({ commitType: 'update' }),
      );

      expect(reported).toHaveLength(2);
      expect(reported[0]).toMatchObject({ phase: 'committing', done: 0, approximate: true });
      expect(reported[0].total).toBeGreaterThanOrEqual(2);
      expect(reported[1]).toMatchObject({ phase: 'committing', done: 1, total: 2 });
      expect(saveProgress.current).toBeUndefined();
    });

    test('clears the progress when a commit fails', async () => {
      repositoryHead.current = 'loaded-head-sha';

      const half = 'a'.repeat(MAX_COMMIT_PAYLOAD_SIZE / 2 + 1);

      vi.mocked(encodeBase64).mockResolvedValue(half);
      vi.mocked(fetchGraphQL).mockRejectedValue(new Error('Bad request'));

      await expect(
        commitChanges(
          /** @type {any[]} */ ([
            { action: 'create', path: 'images/image1.webp', data: halfImage('image1.webp') },
            { action: 'create', path: 'images/image2.webp', data: halfImage('image2.webp') },
          ]),
          /** @type {any} */ ({ commitType: 'update' }),
        ),
      ).rejects.toThrow('Bad request');

      expect(saveProgress.current).toBeUndefined();
    });

    test('stops at the first commit that fails, before the entry is committed', async () => {
      repositoryHead.current = 'loaded-head-sha';

      const half = 'a'.repeat(MAX_COMMIT_PAYLOAD_SIZE / 2 + 1);

      vi.mocked(encodeBase64).mockImplementation(async (data) =>
        typeof data === 'string' ? 'entry' : half,
      );

      const apiError = new Error('Failed to fetch');

      vi.mocked(fetchGraphQL)
        .mockRejectedValueOnce(apiError)
        // The head lookup that follows finds the head where it was expected
        .mockResolvedValueOnce({
          repository: {
            ref: { target: { history: { nodes: [{ oid: 'loaded-head-sha', message: '' }] } } },
          },
        });

      const changes = /** @type {any[]} */ ([
        { action: 'update', path: 'content/entry.json', data: '{}' },
        { action: 'create', path: 'images/image1.webp', data: halfImage('image1.webp') },
        { action: 'create', path: 'images/image2.webp', data: halfImage('image2.webp') },
      ]);

      await expect(
        commitChanges(changes, /** @type {any} */ ({ commitType: 'update' })),
      ).rejects.toBe(apiError);
      expect(
        vi
          .mocked(fetchGraphQL)
          .mock.calls.filter(([query]) => query.includes('createCommitOnBranch')),
      ).toHaveLength(1);
      // Nothing has landed, so the known head stays where it was
      expect(repositoryHead.current).toBe('loaded-head-sha');
    });

    test('takes the last commit made as the head when a later commit fails', async () => {
      repositoryHead.current = 'loaded-head-sha';

      const half = 'a'.repeat(MAX_COMMIT_PAYLOAD_SIZE / 2 + 1);

      vi.mocked(encodeBase64).mockImplementation(async (data) =>
        typeof data === 'string' ? 'entry' : half,
      );

      const apiError = new Error('Failed to fetch');

      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({
          createCommitOnBranch: {
            commit: { oid: 'sha-1', committedDate: '2023-01-01T00:00:00Z' },
          },
        })
        .mockRejectedValueOnce(apiError)
        .mockResolvedValueOnce({
          repository: {
            ref: { target: { history: { nodes: [{ oid: 'sha-1', message: '' }] } } },
          },
        });

      const changes = /** @type {any[]} */ ([
        { action: 'update', path: 'content/entry.json', data: '{}' },
        { action: 'create', path: 'images/image1.webp', data: halfImage('image1.webp') },
        { action: 'create', path: 'images/image2.webp', data: halfImage('image2.webp') },
      ]);

      await expect(
        commitChanges(changes, /** @type {any} */ ({ commitType: 'update' })),
      ).rejects.toBe(apiError);
      expect(repositoryHead.current).toBe('sha-1');
    });

    test('takes the last commit made as the head when the save started from a looked-up head', async () => {
      // No head is known, so the branch is looked up, and the commits go on top of what it found
      repositoryHead.current = '';

      const half = 'a'.repeat(MAX_COMMIT_PAYLOAD_SIZE / 2 + 1);

      vi.mocked(encodeBase64).mockImplementation(async (data) =>
        typeof data === 'string' ? 'entry' : half,
      );

      const apiError = new Error('Failed to fetch');

      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({
          repository: {
            ref: { target: { history: { nodes: [{ oid: 'fetched-head-sha', message: '' }] } } },
          },
        })
        .mockResolvedValueOnce({
          createCommitOnBranch: {
            commit: { oid: 'sha-1', committedDate: '2023-01-01T00:00:00Z' },
          },
        })
        .mockRejectedValueOnce(apiError)
        // The check for a landed commit finds the branch still at the first commit
        .mockResolvedValueOnce({ repository: { ref: { target: { oid: 'sha-1' } } } });

      const changes = /** @type {any[]} */ ([
        { action: 'update', path: 'content/entry.json', data: '{}' },
        { action: 'create', path: 'images/image1.webp', data: halfImage('image1.webp') },
        { action: 'create', path: 'images/image2.webp', data: halfImage('image2.webp') },
      ]);

      await expect(
        commitChanges(changes, /** @type {any} */ ({ commitType: 'update' })),
      ).rejects.toBe(apiError);
      expect(
        vi
          .mocked(fetchGraphQL)
          .mock.calls.filter(([query]) => query.includes('createCommitOnBranch'))
          .map(([, variables]) => /** @type {any} */ (variables).input.expectedHeadOid),
      ).toEqual(['fetched-head-sha', 'sha-1']);
      // The first commit went on top of the head the save started from, which is no one else’s
      expect(repositoryHead.current).toBe('sha-1');
    });

    test('leaves the known head alone when a later commit on a workflow branch fails', async () => {
      repositoryHead.current = 'loaded-head-sha';

      const half = 'a'.repeat(MAX_COMMIT_PAYLOAD_SIZE / 2 + 1);

      vi.mocked(encodeBase64).mockImplementation(async (data) =>
        typeof data === 'string' ? 'entry' : half,
      );

      const apiError = new Error('Failed to fetch');

      vi.mocked(fetchGraphQL)
        .mockResolvedValueOnce({
          createCommitOnBranch: {
            commit: { oid: 'sha-1', committedDate: '2023-01-01T00:00:00Z' },
          },
        })
        .mockRejectedValueOnce(apiError);

      const changes = /** @type {any[]} */ ([
        { action: 'update', path: 'content/entry.json', data: '{}' },
        { action: 'create', path: 'images/image1.webp', data: halfImage('image1.webp') },
        { action: 'create', path: 'images/image2.webp', data: halfImage('image2.webp') },
      ]);

      await expect(
        commitChanges(
          changes,
          /** @type {any} */ ({ commitType: 'update', branch: 'cms/posts/a', headOid: 'known' }),
        ),
      ).rejects.toBe(apiError);
      expect(repositoryHead.current).toBe('loaded-head-sha');
    });
  });

  describe('commitChanges on a slow connection', () => {
    const MB = 1024 * 1024;
    const uploadFailure = new Error('Failed to send the request');

    /**
     * Create changes adding images, whose encoded contents are 1 MB each, and an entry.
     * @param {number} count Number of images.
     * @returns {any[]} File changes.
     */
    const createChanges = (count) => [
      { action: 'update', path: 'content/entry.json', data: '{}' },
      ...Array.from({ length: count }, (_, index) => ({
        action: 'create',
        path: `images/${index}.webp`,
        data: new File([new Uint8Array((3 * MB) / 4)], `${index}.webp`),
      })),
    ];

    /**
     * Get the size of the encoded contents added by a commit mutation.
     * @param {any} input Mutation input.
     * @returns {number} Size.
     */
    const getInputPayloadSize = ({ fileChanges }) =>
      fileChanges.additions.reduce(
        (/** @type {number} */ total, /** @type {any} */ { contents }) => total + contents.length,
        0,
      );

    /**
     * Mock the API. Every commit uploads at the given speed, and the head lookup finds the last
     * commit made, or the loaded head before any.
     * @param {object} args Arguments.
     * @param {number} [args.speed] Upload speed, in MB per second.
     * @param {number} [args.failAbove] Payload size above which a commit times out.
     * @param {number} [args.failAt] Number of the commit that fails, counting from 1.
     * @param {Error} [args.error] Error the commit fails with.
     * @param {string} [args.head] Head the lookup finds instead.
     * @returns {any[]} Inputs of the commit mutations sent, including those that failed.
     */
    const mockAPI = ({
      speed = 1,
      failAbove = Infinity,
      failAt = 0,
      error = uploadFailure,
      head = undefined,
    } = {}) => {
      /** @type {any[]} */
      const inputs = [];
      let now = 0;
      let lastOid = 'loaded-head-sha';

      vi.spyOn(performance, 'now').mockImplementation(() => now);

      vi.mocked(fetchGraphQL).mockImplementation(async (query, variables) => {
        if (!query.includes('createCommitOnBranch')) {
          const oid = head ?? lastOid;

          // Either the check for a commit that landed, or the last commit lookup
          return {
            repository: {
              ref: { target: { oid, history: { nodes: [{ oid, message: '' }] } } },
            },
          };
        }

        const { input } = /** @type {any} */ (variables);

        inputs.push(input);
        now += (getInputPayloadSize(input) / (speed * MB)) * 1000;

        if (getInputPayloadSize(input) > failAbove || inputs.length === failAt) {
          throw error;
        }

        lastOid = `sha-${inputs.length}`;

        return { createCommitOnBranch: { commit: { oid: lastOid, committedDate: '2023-01-01' } } };
      });

      return inputs;
    };

    /**
     * Get the paths added by each commit mutation.
     * @param {any[]} inputs Inputs of the commit mutations.
     * @returns {string[][]} Paths.
     */
    const getPaths = (inputs) =>
      inputs.map(({ fileChanges }) =>
        fileChanges.additions.map((/** @type {any} */ { path }) => path),
      );

    beforeEach(() => {
      repositoryHead.current = 'loaded-head-sha';
      vi.mocked(encodeBase64).mockImplementation(async (data) =>
        typeof data === 'string' ? 'entry' : 'a'.repeat(MB),
      );
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    test('commits a changeset under the initial size at once', async () => {
      const inputs = mockAPI();

      await commitChanges(createChanges(1), /** @type {any} */ ({ commitType: 'update' }));

      expect(INITIAL_COMMIT_PAYLOAD_SIZE).toBe(2 * MB);
      expect(getPaths(inputs)).toEqual([['images/0.webp', 'content/entry.json']]);
    });

    test('sizes each commit after the speed of the previous one', async () => {
      // 2 MB in 8 seconds makes the next commit 1.25 MB, which takes a single image
      const inputs = mockAPI({ speed: 0.25 });

      const result = await commitChanges(
        createChanges(4),
        /** @type {any} */ ({ commitType: 'update' }),
      );

      expect(getPaths(inputs)).toEqual([
        ['images/0.webp', 'images/1.webp'],
        ['images/2.webp'],
        ['images/3.webp', 'content/entry.json'],
      ]);
      expect(inputs.map(({ expectedHeadOid }) => expectedHeadOid)).toEqual([
        'loaded-head-sha',
        'sha-1',
        'sha-2',
      ]);
      expect(inputs.at(-1).fileChanges.deletions).toEqual([]);
      expect(result.sha).toBe('sha-3');
    });

    test('retries a commit that has timed out with half of the files', async () => {
      const inputs = mockAPI({
        failAbove: 1.5 * MB,
      });

      const result = await commitChanges(
        createChanges(2),
        /** @type {any} */ ({
          commitType: 'update',
          branch: 'cms/posts/a',
          headOid: 'loaded-head-sha',
        }),
      );

      expect(getPaths(inputs)).toEqual([
        ['images/0.webp', 'images/1.webp'],
        ['images/0.webp'],
        ['images/1.webp', 'content/entry.json'],
      ]);
      expect(inputs.map(({ expectedHeadOid }) => expectedHeadOid)).toEqual([
        'loaded-head-sha',
        'loaded-head-sha',
        'sha-2',
      ]);
      expect(result.sha).toBe('sha-3');
      // The branch is looked up once after the failure, by the check for a commit that landed, and
      // the head it found tells the commit hasn’t landed
      expect(
        vi
          .mocked(fetchGraphQL)
          .mock.calls.filter(([query]) => !query.includes('createCommitOnBranch')),
      ).toHaveLength(1);
    });

    test('keeps the commits below the size that has timed out for the rest of the save', async () => {
      // A 1 MB commit takes a second, which suggests 5 MB, but 2 MB has timed out already
      const inputs = mockAPI({ failAbove: 1.5 * MB });

      const result = await commitChanges(
        createChanges(4),
        /** @type {any} */ ({ commitType: 'update' }),
      );

      expect(getPaths(inputs)).toEqual([
        ['images/0.webp', 'images/1.webp'],
        ['images/0.webp'],
        ['images/1.webp'],
        ['images/2.webp'],
        ['images/3.webp', 'content/entry.json'],
      ]);
      expect(result.sha).toBe('sha-5');
    });

    test('grows the commits again on a connection that has never timed out', async () => {
      // 2 MB in a second suggests 10 MB, which takes every remaining file
      const inputs = mockAPI({ speed: 2 });

      await commitChanges(createChanges(6), /** @type {any} */ ({ commitType: 'update' }));

      expect(getPaths(inputs)).toEqual([
        ['images/0.webp', 'images/1.webp'],
        ['images/2.webp', 'images/3.webp', 'images/4.webp', 'images/5.webp', 'content/entry.json'],
      ]);
    });

    test('doesn’t retry when the branch has moved after a timed-out commit', async () => {
      const inputs = mockAPI({ failAt: 1, head: 'other-sha' });

      await expect(
        commitChanges(
          createChanges(2),
          /** @type {any} */ ({
            commitType: 'update',
            branch: 'cms/posts/a',
            headOid: 'loaded-head-sha',
          }),
        ),
      ).rejects.toBe(uploadFailure);
      expect(inputs).toHaveLength(1);
    });

    test('doesn’t retry when the branch can’t be looked up after a timed-out commit', async () => {
      const inputs = mockAPI({ failAt: 1 });
      const mockCommit = vi.mocked(fetchGraphQL).getMockImplementation();

      vi.mocked(fetchGraphQL).mockImplementation(async (query, variables) => {
        if (!query.includes('createCommitOnBranch')) {
          throw new Error('Failed to send the request');
        }

        return /** @type {any} */ (mockCommit)(query, variables);
      });

      await expect(
        commitChanges(createChanges(2), /** @type {any} */ ({ commitType: 'update' })),
      ).rejects.toBe(uploadFailure);
      expect(inputs).toHaveLength(1);
    });

    test('doesn’t retry a timed-out commit of a single file', async () => {
      const inputs = mockAPI({ failAt: 1 });

      await expect(
        commitChanges(createChanges(0), /** @type {any} */ ({ commitType: 'update' })),
      ).rejects.toBe(uploadFailure);
      expect(inputs).toHaveLength(1);
    });

    test('keeps the assets committed before a later failure on the configured branch', async () => {
      const apiError = new Error('Failed to fetch');

      // The second of three commits fails
      const inputs = mockAPI({
        speed: 0.25,
        failAt: 2,
        error: apiError,
      });

      await expect(
        commitChanges(createChanges(4), /** @type {any} */ ({ commitType: 'update' })),
      ).rejects.toBe(apiError);
      expect(getPaths(inputs)).toEqual([['images/0.webp', 'images/1.webp'], ['images/2.webp']]);
      // The retry of the save goes on top of the first commit
      expect(repositoryHead.current).toBe('sha-1');
    });
  });

  describe('commitChanges with Sveltia CMS Additions', () => {
    const AUTHOR = { name: 'Ed Itor', email: 'ed@users.noreply.additions.example' };

    const CHANGES = /** @type {any[]} */ ([
      { action: 'create', path: 'content/a.md', data: 'A' },
      { action: 'delete', path: 'content/b.md' },
    ]);

    test('credits the person as co-author of a commit the app authors', async () => {
      user.account = /** @type {any} */ ({ commitAuthor: { mode: 'bot', ...AUTHOR } });
      repositoryHead.current = 'head-sha';
      vi.mocked(fetchGraphQL).mockResolvedValueOnce({
        createCommitOnBranch: {
          commit: { oid: 'new-sha', committedDate: '2026-10-13T00:00:00Z' },
        },
      });

      await commitChanges(CHANGES, /** @type {any} */ ({ commitType: 'create' }));

      expect(vi.mocked(fetchGraphQL).mock.calls[0][1]?.input.message).toEqual({
        headline: 'Test commit message',
        body: 'Co-authored-by: Ed Itor <ed@users.noreply.additions.example>',
      });
      expect(createGitDataCommit).not.toHaveBeenCalled();
    });

    test('puts the co-author after the body of a message that has one', async () => {
      user.account = /** @type {any} */ ({ commitAuthor: { mode: 'bot', ...AUTHOR } });
      repositoryHead.current = 'head-sha';
      // Signed off as well, so the co-author joins the trailer block
      vi.mocked(createCommitMessage).mockReturnValueOnce(
        'Update a\n\nFix the typo\n\nSigned-off-by: Ed Itor <ed@example.com>',
      );
      vi.mocked(fetchGraphQL).mockResolvedValueOnce({
        createCommitOnBranch: {
          commit: { oid: 'new-sha', committedDate: '2026-10-13T00:00:00Z' },
        },
      });

      await commitChanges(CHANGES, /** @type {any} */ ({ commitType: 'create' }));

      expect(vi.mocked(fetchGraphQL).mock.calls[0][1]?.input.message).toEqual({
        headline: 'Update a',
        body:
          'Fix the typo\n\nSigned-off-by: Ed Itor <ed@example.com>\n' +
          'Co-authored-by: Ed Itor <ed@users.noreply.additions.example>',
      });
    });

    test('makes the person the author through the Git Data API, in a single commit', async () => {
      user.account = /** @type {any} */ ({ commitAuthor: { mode: 'user', ...AUTHOR } });
      repositoryHead.current = 'head-sha';
      vi.mocked(createGitDataCommit).mockResolvedValue({
        oid: 'new-sha',
        committedDate: '2026-10-13T00:00:00Z',
        file_0: { oid: 'a-sha' },
        file_1: { oid: 'big-sha' },
      });

      // Over the size at which GraphQL commits are split
      const big = new Blob([new Uint8Array(MAX_COMMIT_PAYLOAD_SIZE + 1)]);

      vi.mocked(encodeBase64).mockImplementation(async (data) =>
        data === big ? 'x'.repeat(MAX_COMMIT_PAYLOAD_SIZE + 1) : 'base64content',
      );

      const result = await commitChanges(
        [
          ...CHANGES.slice(0, 1),
          { action: 'create', path: 'images/big.jpg', data: big },
          CHANGES[1],
        ],
        /** @type {any} */ ({ commitType: 'create' }),
      );

      expect(fetchGraphQL).not.toHaveBeenCalled();
      expect(createGitDataCommit).toHaveBeenCalledOnce();
      expect(createGitDataCommit).toHaveBeenCalledWith({
        owner: 'test-owner',
        repo: 'test-repo',
        branch: 'main',
        expectedHeadOid: 'head-sha',
        // Assets first, as always
        additions: [
          expect.objectContaining({ index: 1, path: 'images/big.jpg' }),
          expect.objectContaining({ index: 0, path: 'content/a.md' }),
        ],
        deletions: [{ path: 'content/b.md' }],
        message: 'Test commit message',
        author: { mode: 'user', ...AUTHOR },
      });
      expect(result.sha).toBe('new-sha');
      expect(result.files['content/a.md']).toEqual({ sha: 'a-sha' });
      expect(result.files['images/big.jpg']).toEqual({ sha: 'big-sha', file: big });
    });

    test('leaves a rate limit to the Git Data API, which waits for each request itself', async () => {
      user.account = /** @type {any} */ ({ commitAuthor: { mode: 'user', ...AUTHOR } });
      repositoryHead.current = 'head-sha';
      vi.mocked(createGitDataCommit).mockRejectedValue(
        new Error('Server responded with an error', { cause: { status: 429 } }),
      );
      // The branch is where the save expects it
      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: { ref: { target: { oid: 'head-sha' } } },
      });

      await expect(
        commitChanges(CHANGES, /** @type {any} */ ({ commitType: 'create' })),
      ).rejects.toThrow('Server responded with an error');
      expect(createGitDataCommit).toHaveBeenCalledOnce();
      expect(sleep).not.toHaveBeenCalled();
    });

    test('reports a commit refused because the branch has moved', async () => {
      user.account = /** @type {any} */ ({ commitAuthor: { mode: 'user', ...AUTHOR } });
      repositoryHead.current = 'head-sha';
      vi.mocked(createGitDataCommit).mockRejectedValue(
        new Error('Server responded with an error', {
          cause: { status: 422, message: 'Update is not a fast forward' },
        }),
      );
      vi.mocked(fetchGraphQL).mockResolvedValueOnce({
        repository: { ref: { target: { oid: 'someone-elses-sha' } } },
      });

      await expect(
        commitChanges(CHANGES, /** @type {any} */ ({ commitType: 'create' })),
      ).rejects.toThrow('The branch has moved since the site data was loaded.');
    });
  });

  describe('fetchFileCommits', () => {
    test('fetches and returns commits for a single path', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: {
          history_0: {
            target: {
              history: {
                nodes: [
                  {
                    oid: 'abc123',
                    messageHeadline: 'Update Post “hello”',
                    author: {
                      name: 'Alice',
                      email: 'alice@example.com',
                      avatarUrl: 'https://example.com/alice.png',
                      user: { login: 'alice' },
                    },
                    committedDate: '2024-06-01T12:00:00Z',
                  },
                  {
                    oid: 'def456',
                    author: {
                      name: 'Bob',
                      email: 'bob@example.com',
                      avatarUrl: 'https://example.com/bob.png',
                      user: null,
                    },
                    committedDate: '2024-05-01T10:00:00Z',
                  },
                ],
              },
            },
          },
        },
      });

      const result = await fetchFileCommits(['content/en/post.md']);

      expect(result).toHaveLength(2);
      expect(result[0]).toStrictEqual({
        sha: 'abc123',
        message: 'Update Post “hello”',
        body: undefined,
        authorName: 'Alice',
        authorEmail: 'alice@example.com',
        authorAvatarURL: 'https://example.com/alice.png',
        authorLogin: 'alice',
        date: new Date('2024-06-01T12:00:00Z'),
      });
      expect(result[1]).toStrictEqual({
        sha: 'def456',
        // The headline is missing from an incomplete response
        message: '',
        body: undefined,
        authorName: 'Bob',
        authorEmail: 'bob@example.com',
        // Not a GitHub user, so GitHub’s default avatar is left out
        authorAvatarURL: undefined,
        authorLogin: undefined,
        date: new Date('2024-05-01T10:00:00Z'),
      });
    });

    test('credits the person an app committed for, with their avatar rather than the app’s', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: {
          history_0: {
            target: {
              history: {
                nodes: [
                  {
                    oid: 'abc123',
                    messageHeadline: 'Update Post “hello”',
                    messageBody: 'Co-authored-by: Ada Lovelace <ada@example.com>',
                    author: {
                      name: 'my-app[bot]',
                      email: 'bot@example.com',
                      avatarUrl: 'https://example.com/bot.png',
                      user: null,
                    },
                    authors: {
                      nodes: [
                        { email: 'bot@example.com', avatarUrl: 'https://example.com/bot.png' },
                        {
                          email: 'Ada@Example.com',
                          avatarUrl: 'https://example.com/ada.png',
                          user: { login: 'ada' },
                        },
                      ],
                    },
                    committedDate: '2024-06-01T12:00:00Z',
                  },
                  {
                    oid: 'def456',
                    messageHeadline: 'Update Post “hello”',
                    // GitHub didn’t list the co-author
                    messageBody: 'Co-authored-by: Bea <bea@example.com>',
                    author: { name: 'my-app[bot]', email: 'bot@example.com', user: null },
                    committedDate: '2024-05-01T12:00:00Z',
                  },
                ],
              },
            },
          },
        },
      });

      expect(await fetchFileCommits(['content/en/post.md'])).toStrictEqual([
        {
          sha: 'abc123',
          message: 'Update Post “hello”',
          // The trailer is shown as the author instead
          body: undefined,
          authorName: 'Ada Lovelace',
          authorEmail: 'ada@example.com',
          authorAvatarURL: 'https://example.com/ada.png',
          authorLogin: 'ada',
          date: new Date('2024-06-01T12:00:00Z'),
        },
        {
          sha: 'def456',
          message: 'Update Post “hello”',
          body: undefined,
          authorName: 'Bea',
          authorEmail: 'bea@example.com',
          authorAvatarURL: undefined,
          authorLogin: undefined,
          date: new Date('2024-05-01T12:00:00Z'),
        },
      ]);
    });

    test('keeps the body of a commit message without its trailers', async () => {
      /**
       * Create a history node with the given message.
       * @param {string} oid Commit SHA.
       * @param {string} messageHeadline Headline.
       * @param {string} messageBody Body.
       * @param {number} day Day of the commit date.
       * @returns {any} Node.
       */
      const createNode = (oid, messageHeadline, messageBody, day) => ({
        oid,
        messageHeadline,
        messageBody,
        author: { name: 'Alice', email: 'alice@example.com', user: null },
        committedDate: `2024-06-${String(day).padStart(2, '0')}T00:00:00Z`,
      });

      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: {
          history_0: {
            target: {
              history: {
                nodes: [
                  createNode(
                    'sha1',
                    'Update Post “hello”',
                    'Fix the typos.\n\nAdd a summary.\n\nSigned-off-by: Alice <alice@example.com>',
                    5,
                  ),
                  // A headline too long for GitHub is cut short with an ellipsis, and goes on at
                  // the start of the body
                  createNode(
                    'sha2',
                    'Update the post with the title that is far too long to fit in the headl…',
                    '…ine of the commit\n\nFix the typos.',
                    4,
                  ),
                  createNode(
                    'sha3',
                    'Update the post with the title that is far too long to fit in the headl…',
                    '…ine of the commit',
                    3,
                  ),
                  // A trailer followed by a line that isn’t one is kept
                  createNode('sha4', 'Update', 'Note: see below\nthe notes', 2),
                  // A body starting with an ellipsis is kept when the headline isn’t cut short
                  createNode('sha5', 'Update', '…and more', 1),
                ],
              },
            },
          },
        },
      });

      const result = await fetchFileCommits(['file.md']);

      expect(result.map(({ sha, body }) => ({ sha, body }))).toStrictEqual([
        { sha: 'sha1', body: 'Fix the typos.\n\nAdd a summary.' },
        { sha: 'sha2', body: 'Fix the typos.' },
        { sha: 'sha3', body: undefined },
        { sha: 'sha4', body: 'Note: see below\nthe notes' },
        { sha: 'sha5', body: '…and more' },
      ]);
    });

    test('deduplicates commits across multiple paths', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: {
          history_0: {
            target: {
              history: {
                nodes: [
                  {
                    oid: 'abc123',
                    author: {
                      name: 'Alice',
                      email: 'alice@example.com',
                      avatarUrl: 'https://example.com/alice.png',
                      user: { login: 'alice' },
                    },
                    committedDate: '2024-06-01T12:00:00Z',
                  },
                ],
              },
            },
          },
          history_1: {
            target: {
              history: {
                nodes: [
                  {
                    oid: 'abc123',
                    author: {
                      name: 'Alice',
                      email: 'alice@example.com',
                      avatarUrl: 'https://example.com/alice.png',
                      user: { login: 'alice' },
                    },
                    committedDate: '2024-06-01T12:00:00Z',
                  },
                  {
                    oid: 'xyz789',
                    author: {
                      name: 'Carol',
                      email: 'carol@example.com',
                      avatarUrl: 'https://example.com/carol.png',
                      user: { login: 'carol' },
                    },
                    committedDate: '2024-04-01T08:00:00Z',
                  },
                ],
              },
            },
          },
        },
      });

      const result = await fetchFileCommits(['content/en/post.md', 'content/fr/post.md']);

      expect(result).toHaveLength(2);
      expect(result[0].sha).toBe('abc123');
      expect(result[1].sha).toBe('xyz789');
    });

    test('returns sorted commits in descending date order', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: {
          history_0: {
            target: {
              history: {
                nodes: [
                  {
                    oid: 'oldest',
                    author: {
                      name: 'A',
                      email: 'a@test.com',
                      avatarUrl: '',
                      user: null,
                    },
                    committedDate: '2024-01-01T00:00:00Z',
                  },
                  {
                    oid: 'newest',
                    author: {
                      name: 'B',
                      email: 'b@test.com',
                      avatarUrl: '',
                      user: null,
                    },
                    committedDate: '2024-12-01T00:00:00Z',
                  },
                ],
              },
            },
          },
        },
      });

      const result = await fetchFileCommits(['file.md']);

      expect(result[0].sha).toBe('newest');
      expect(result[1].sha).toBe('oldest');
    });

    test('keeps the history when a commit has no author', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: {
          history_0: {
            target: {
              history: {
                nodes: [
                  { oid: 'no-author', author: null, committedDate: '2024-01-02T00:00:00Z' },
                  {
                    oid: 'with-author',
                    author: { name: 'Alice', email: 'alice@example.com', user: null },
                    committedDate: '2024-01-01T00:00:00Z',
                  },
                ],
              },
            },
          },
        },
      });

      const result = await fetchFileCommits(['file.md']);

      expect(result).toEqual([
        {
          sha: 'no-author',
          message: '',
          body: undefined,
          authorName: '',
          authorEmail: undefined,
          authorAvatarURL: undefined,
          authorLogin: undefined,
          date: new Date('2024-01-02T00:00:00Z'),
        },
        {
          sha: 'with-author',
          message: '',
          authorName: 'Alice',
          authorEmail: 'alice@example.com',
          authorAvatarURL: undefined,
          authorLogin: undefined,
          date: new Date('2024-01-01T00:00:00Z'),
        },
      ]);
    });

    test('handles missing history nodes gracefully', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: {
          history_0: {},
        },
      });

      const result = await fetchFileCommits(['file.md']);

      expect(result).toEqual([]);
    });

    test('splits a long path list into several queries', async () => {
      vi.mocked(fetchGraphQL).mockImplementation(async (query) => ({
        repository: Object.fromEntries(
          [.../** @type {string} */ (query).matchAll(/history_(\d+):/g)].map(([, i]) => [
            `history_${i}`,
            {
              target: {
                history: {
                  nodes: [
                    {
                      oid: `sha${i}`,
                      author: { name: 'A', email: 'a@example.com', avatarUrl: '', user: null },
                      committedDate: '2023-01-01T00:00:00Z',
                    },
                  ],
                },
              },
            },
          ]),
        ),
      }));

      const result = await fetchFileCommits(Array.from({ length: 60 }, (_, i) => `file${i}.md`));

      // 60 paths / 50 per query = 2 requests
      expect(fetchGraphQL).toHaveBeenCalledTimes(2);
      expect(fetchGraphQL).toHaveBeenCalledWith(
        expect.stringContaining('query($owner: String!, $repo: String!, $branch: String!)'),
        {},
      );
      expect(result).toHaveLength(60);
    });

    test('reads the history of a workflow branch from the given commit', async () => {
      vi.mocked(getContentRepository).mockReturnValue({ owner: 'contributor', repo: 'website' });
      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: {
          history_0: {
            history: {
              nodes: [{ oid: 'abc123', committedDate: '2024-06-01T12:00:00Z' }],
            },
          },
        },
      });

      const result = await fetchFileCommits(['content/post.md'], { sha: 'head1', branch: 'cms/a' });

      expect(result.map(({ sha }) => sha)).toEqual(['abc123']);

      const [query, variables] = vi.mocked(fetchGraphQL).mock.calls[0];

      expect(query).toContain('object(oid: "head1")');
      expect(query).not.toContain('$branch');
      expect(variables).toEqual({ owner: 'contributor', repo: 'website' });
    });
  });
  describe('pull request from a fork', () => {
    beforeEach(() => {
      vi.mocked(getBranchRepository).mockReturnValue({
        owner: 'contributor',
        repo: 'website',
        branch: 'cms/posts/hello',
      });
    });

    test('commits to the contributor’s branch in their fork', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        createCommitOnBranch: { commit: { oid: 'sha', committedDate: '2026-01-01T00:00:00Z' } },
      });

      await commitChanges([{ action: 'update', path: 'content/posts/hello.md', data: 'x' }], {
        commitType: 'update',
        branch: 'contributor/website:cms/posts/hello',
        headOid: 'abc',
      });

      expect(getBranchRepository).toHaveBeenCalledWith('contributor/website:cms/posts/hello');
      expect(fetchGraphQL).toHaveBeenCalledWith(
        expect.stringContaining('createCommitOnBranch'),
        expect.objectContaining({
          input: expect.objectContaining({
            branch: {
              repositoryNameWithOwner: 'contributor/website',
              branchName: 'cms/posts/hello',
            },
            expectedHeadOid: 'abc',
          }),
        }),
        { retryable: true },
      );
    });

    test('looks up the last commit on the contributor’s branch in their fork', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: {
          ref: { target: { history: { nodes: [{ oid: 'abc', message: 'm' }] } } },
        },
      });

      await fetchLastCommit('contributor/website:cms/posts/hello');

      expect(fetchGraphQL).toHaveBeenCalledWith(expect.stringContaining('query'), {
        owner: 'contributor',
        repo: 'website',
        branch: 'cms/posts/hello',
      });
    });
  });

  describe('Open Authoring', () => {
    beforeEach(() => {
      forkedRepository.current = { owner: 'contributor', repo: 'test-repo' };
      vi.mocked(getWorkflowRepository).mockReturnValue({
        owner: 'contributor',
        repo: 'test-repo',
      });
    });

    test('looks up the last commit on a workflow branch in the fork', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        repository: {
          ref: { target: { history: { nodes: [{ oid: 'abc', message: 'm' }] } } },
        },
      });

      await fetchLastCommit('cms/contributor/test-repo/posts/hello');

      expect(fetchGraphQL).toHaveBeenCalledWith(expect.stringContaining('query'), {
        owner: 'contributor',
        repo: 'test-repo',
        branch: 'cms/contributor/test-repo/posts/hello',
      });
    });

    test('commits to the fork on a workflow branch', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        createCommitOnBranch: { commit: { oid: 'sha', committedDate: '2026-01-01T00:00:00Z' } },
      });

      await commitChanges([{ action: 'create', path: 'content/posts/hello.md', data: 'x' }], {
        commitType: 'create',
        branch: 'cms/contributor/test-repo/posts/hello',
        headOid: 'abc',
      });

      expect(fetchGraphQL).toHaveBeenCalledWith(
        expect.stringContaining('createCommitOnBranch'),
        expect.objectContaining({
          input: expect.objectContaining({
            branch: {
              repositoryNameWithOwner: 'contributor/test-repo',
              branchName: 'cms/contributor/test-repo/posts/hello',
            },
          }),
        }),
        { retryable: true },
      );
    });

    test('refuses a change that would bypass review', async () => {
      await expect(
        commitChanges([{ action: 'create', path: 'static/image.png', data: 'x' }], {
          commitType: 'uploadMedia',
        }),
      ).rejects.toThrow('Cannot commit directly to the configured repository');

      expect(fetchGraphQL).not.toHaveBeenCalled();
    });
  });
});
