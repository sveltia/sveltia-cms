import { sleep } from '@sveltia/utils/misc';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { getWorkflowRepository } from '$lib/services/backends/git/gitea/fork';
import { repository } from '$lib/services/backends/git/gitea/repository';
import { SPLIT_COMMIT_COOLDOWN } from '$lib/services/backends/git/shared/commit-split';
import { repositoryHead } from '$lib/services/backends/git/shared/head';
import { getGitHashLike } from '$lib/services/utils/file';
import { FILE_READ_CONCURRENCY, MAX_CONCURRENT_REQUESTS } from '$lib/services/utils/scheduling';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { createConcurrencyProbe } from '$lib/test/concurrency';
import { answerTreeRequest } from '$lib/test/gitea-trees';

import {
  _resetLandedFiles,
  buildCommitFiles,
  commitChanges,
  fetchFileCommits,
  findLandedCommit,
} from './commits.js';

/**
 * @import { CommitAction, CommitOptions, CommitType, FileChange } from '$lib/types/private';
 */

// Mock dependencies with vi.hoisted to ensure proper hoisting
const getMock = vi.hoisted(() => vi.fn());
const fetchAPIMock = vi.hoisted(() => vi.fn());
const encodeBase64Mock = vi.hoisted(() => vi.fn());
const createCommitMessageMock = vi.hoisted(() => vi.fn());
const signOffCommitMessageMock = vi.hoisted(() => vi.fn((message) => message));

vi.mock('@sveltia/i18n', async () => (await import('$lib/test/i18n')).createI18nMock());

vi.mock('$lib/services/backends/git/shared/api', () => ({
  fetchAPI: fetchAPIMock,
}));

vi.mock('$lib/services/utils/file', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  getGitHashLike: vi.fn(),
}));
vi.mock('@sveltia/utils/file', () => ({
  encodeBase64: encodeBase64Mock,
}));
vi.mock('@sveltia/utils/misc', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  sleep: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('$lib/services/backends/git/shared/commits', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  createCommitMessage: createCommitMessageMock,
  signOffCommitMessage: signOffCommitMessageMock,
}));

vi.mock('$lib/services/backends/git/gitea/repository', async (importOriginal) => {
  // The real module, so the last commit is fetched with its `fetchBranch()`
  const actual = /** @type {any} */ (await importOriginal());

  Object.assign(actual.repository, { owner: 'test-owner', repo: 'test-repo', branch: 'main' });

  return actual;
});

vi.mock('$lib/services/backends/git/shared/head', () => ({
  repositoryHead: { current: '' },
}));

vi.mock('$lib/services/backends/git/gitea/fork', async () => {
  const getRepository = vi.fn(() => ({ owner: 'test-owner', repo: 'test-repo' }));

  return {
    getWorkflowRepository: getRepository,
  };
});

vi.mock('$lib/services/user/account.svelte', () => ({
  user: { account: { name: 'John Doe', email: 'john.doe@example.com' } },
}));

/**
 * Make the files of a commit, all with the given blob SHA.
 * @param {string} sha Blob SHA.
 * @returns {Record<string, string>} Blob SHAs, keyed by path.
 */
const getFiles = (sha) =>
  Object.fromEntries(
    ['a b.md', 'a.md', 'dir/c#.md', 'old.md', 'file1.md'].map((path) => [path, sha]),
  );

describe('Gitea Commits Service', () => {
  const mockOwner = 'test-owner';
  const mockRepo = 'test-repo';
  const mockBranch = 'main';

  beforeEach(() => {
    vi.clearAllMocks();

    // Mock _ to return a translation function
    // @ts-ignore
    getMock.mockReturnValue((key, options) => {
      switch (key) {
        case 'branch_not_found':
          return `Branch ${options?.values?.branch || 'unknown'} not found in repository ${options?.values?.repo || 'unknown'}`;
        default:
          return key;
      }
    });
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  describe('commitChanges', () => {
    beforeEach(() => {
      encodeBase64Mock.mockResolvedValue('base64encodedcontent');
      createCommitMessageMock.mockReturnValue('Add new file');
    });

    test('should commit changes successfully', async () => {
      /** @type {FileChange[]} */
      const mockChanges = [
        {
          action: /** @type {'create'} */ ('create'),
          path: 'content/posts/new-post.md',
          data: '# New Post\n\nContent here',
        },
        {
          action: /** @type {'update'} */ ('update'),
          path: 'content/posts/existing-post.md',
          previousSha: 'old-sha-123',
          data: '# Updated Post\n\nUpdated content',
        },
      ];

      /** @type {CommitOptions} */
      const mockOptions = {
        commitType: 'create',
      };

      const mockCommitResponse = {
        commit: {
          sha: 'new-commit-sha-456',
          created: '2023-01-15T10:30:00Z',
        },
        files: [
          { path: 'content/posts/new-post.md', sha: 'file-sha-789' },
          { path: 'content/posts/existing-post.md', sha: 'file-sha-abc' },
        ],
      };

      fetchAPIMock.mockResolvedValue(mockCommitResponse);

      const result = await commitChanges(mockChanges, mockOptions);

      expect(result).toEqual({
        sha: 'new-commit-sha-456',
        date: new Date('2023-01-15T10:30:00Z'),
        files: {
          'content/posts/new-post.md': { sha: 'file-sha-789' },
          'content/posts/existing-post.md': { sha: 'file-sha-abc' },
        },
      });

      expect(fetchAPIMock).toHaveBeenCalledWith(`/repos/${mockOwner}/${mockRepo}/contents`, {
        method: 'POST',
        body: {
          branch: mockBranch,
          author: { name: 'John Doe', email: 'john.doe@example.com' },
          committer: { name: 'John Doe', email: 'john.doe@example.com' },
          dates: { author: expect.any(String), committer: expect.any(String) },
          message: 'Add new file',
          files: [
            {
              operation: 'create',
              path: 'content/posts/new-post.md',
              content: 'base64encodedcontent',
              from_path: undefined,
              sha: undefined,
            },
            {
              operation: 'update',
              path: 'content/posts/existing-post.md',
              content: 'base64encodedcontent',
              from_path: undefined,
              sha: 'old-sha-123',
            },
          ],
        },
        retryable: true,
      });

      expect(createCommitMessageMock).toHaveBeenCalledWith(mockChanges, mockOptions);
      expect(encodeBase64Mock).toHaveBeenCalledTimes(2);
    });

    test('should name the person as the author with Sveltia CMS Additions', async () => {
      const {
        user: { account },
      } = /** @type {any} */ (await import('$lib/services/user/account.svelte'));

      // The token belongs to a bot account, and the service says how to name the person
      account.commitAuthor = { mode: 'user', name: 'Ada', email: 'ada@users.noreply.example' };
      fetchAPIMock.mockResolvedValue({
        commit: { sha: 'new-commit-sha', created: '2023-01-15T10:30:00Z' },
        files: [],
      });

      try {
        await commitChanges([], { commitType: 'update' });
      } finally {
        delete account.commitAuthor;
      }

      const author = { name: 'Ada', email: 'ada@users.noreply.example' };

      expect(fetchAPIMock).toHaveBeenCalledWith(
        `/repos/${mockOwner}/${mockRepo}/contents`,
        expect.objectContaining({ body: expect.objectContaining({ author, committer: author }) }),
      );
    });

    test('should send the signed-off commit message', async () => {
      const signedOff = 'Add new file\n\nSigned-off-by: John Doe <john.doe@example.com>';

      signOffCommitMessageMock.mockReturnValueOnce(signedOff);
      fetchAPIMock.mockResolvedValue({
        commit: { sha: 'new-commit-sha', created: '2023-01-15T10:30:00Z' },
        files: [],
      });

      await commitChanges([], { commitType: 'update' });

      expect(signOffCommitMessageMock).toHaveBeenCalledWith('Add new file');
      expect(fetchAPIMock).toHaveBeenCalledWith(
        `/repos/${mockOwner}/${mockRepo}/contents`,
        expect.objectContaining({ body: expect.objectContaining({ message: signedOff }) }),
      );
    });

    test('should handle move operation correctly', async () => {
      const mockChanges = [
        {
          action: /** @type {CommitAction} */ ('move'),
          path: 'content/posts/renamed-post.md',
          previousPath: 'content/posts/old-post.md',
          previousSha: 'move-sha-123',
          data: '# Renamed Post\n\nMoved content',
        },
      ];

      const mockOptions = {
        summary: 'Rename post',
        commitType: /** @type {CommitType} */ ('update'),
      };

      const mockCommitResponse = {
        commit: {
          sha: 'move-commit-sha',
          created: '2023-01-15T11:00:00Z',
        },
        files: [{ path: 'content/posts/renamed-post.md', sha: 'moved-file-sha' }],
      };

      fetchAPIMock.mockResolvedValue(mockCommitResponse);

      const result = await commitChanges(mockChanges, mockOptions);

      expect(result).toEqual({
        sha: 'move-commit-sha',
        date: new Date('2023-01-15T11:00:00Z'),
        files: {
          'content/posts/renamed-post.md': { sha: 'moved-file-sha' },
        },
      });

      expect(fetchAPIMock).toHaveBeenCalledWith(`/repos/${mockOwner}/${mockRepo}/contents`, {
        method: 'POST',
        body: {
          branch: mockBranch,
          author: { name: 'John Doe', email: 'john.doe@example.com' },
          committer: { name: 'John Doe', email: 'john.doe@example.com' },
          dates: { author: expect.any(String), committer: expect.any(String) },
          message: 'Add new file',
          files: [
            {
              operation: 'update', // move becomes update
              path: 'content/posts/renamed-post.md',
              content: 'base64encodedcontent',
              from_path: 'content/posts/old-post.md',
              sha: 'move-sha-123',
            },
          ],
        },
        retryable: true,
      });
    });

    test('should handle delete operation', async () => {
      const mockChanges = [
        {
          action: /** @type {CommitAction} */ ('delete'),
          path: 'content/posts/deleted-post.md',
          previousSha: 'delete-sha-123',
        },
      ];

      const mockOptions = {
        summary: 'Delete post',
        commitType: /** @type {CommitType} */ ('delete'),
      };

      const mockCommitResponse = {
        commit: {
          sha: 'delete-commit-sha',
          created: '2023-01-15T12:00:00Z',
        },
        files: [],
      };

      fetchAPIMock.mockResolvedValue(mockCommitResponse);

      const result = await commitChanges(mockChanges, mockOptions);

      // A deleted file has no SHA left
      expect(result).toEqual({
        sha: 'delete-commit-sha',
        date: new Date('2023-01-15T12:00:00Z'),
        files: { 'content/posts/deleted-post.md': { sha: '' } },
      });

      expect(fetchAPIMock).toHaveBeenCalledWith(`/repos/${mockOwner}/${mockRepo}/contents`, {
        method: 'POST',
        body: {
          branch: mockBranch,
          author: { name: 'John Doe', email: 'john.doe@example.com' },
          committer: { name: 'John Doe', email: 'john.doe@example.com' },
          dates: { author: expect.any(String), committer: expect.any(String) },
          message: 'Add new file',
          files: [
            {
              operation: 'delete',
              path: 'content/posts/deleted-post.md',
              content: 'base64encodedcontent',
              from_path: undefined,
              sha: 'delete-sha-123',
            },
          ],
        },
        retryable: true,
      });
    });

    test('should handle empty data gracefully', async () => {
      const mockChanges = [
        {
          action: /** @type {CommitAction} */ ('create'),
          path: 'content/posts/empty-post.md',
          // data is undefined, should default to ''
        },
      ];

      const mockOptions = {
        summary: 'Create empty file',
        commitType: /** @type {CommitType} */ ('create'),
      };

      const mockCommitResponse = {
        commit: {
          sha: 'empty-commit-sha',
          created: '2023-01-15T13:00:00Z',
        },
        files: [{ path: 'content/posts/empty-post.md', sha: 'empty-file-sha' }],
      };

      fetchAPIMock.mockResolvedValue(mockCommitResponse);

      await commitChanges(mockChanges, mockOptions);

      expect(encodeBase64Mock).toHaveBeenCalledWith('');
    });

    test('should handle API error during commit', async () => {
      const mockChanges = [
        {
          action: /** @type {CommitAction} */ ('create'),
          path: 'content/posts/new-post.md',
          data: 'content',
        },
      ];

      const mockOptions = {
        summary: 'Add new file',
        commitType: /** @type {CommitType} */ ('create'),
      };

      fetchAPIMock.mockRejectedValue(new Error('Commit failed'));

      await expect(commitChanges(mockChanges, mockOptions)).rejects.toThrow('Commit failed');
    });

    describe('guard against a concurrent push', () => {
      /** @type {FileChange[]} */
      const changes = [
        { action: 'update', slug: 'a', path: 'a.md', previousSha: 'known-blob-sha', data: 'x' },
      ];

      const options = { commitType: /** @type {CommitType} */ ('update') };

      beforeEach(() => {
        repositoryHead.current = 'loaded-head-sha';
      });

      afterEach(() => {
        repositoryHead.current = '';
      });

      test('sends the blob SHA of the file as the user knows it', async () => {
        fetchAPIMock.mockResolvedValue({
          commit: { sha: 'c1', created: '2023-01-01T00:00:00Z' },
          files: [{ path: 'a.md', sha: 'new-blob-sha' }],
        });

        await commitChanges(changes, options);

        expect(fetchAPIMock).toHaveBeenCalledTimes(1);
        expect(fetchAPIMock.mock.calls[0][1].body.files[0].sha).toBe('known-blob-sha');
      });

      test.each([
        { action: 'update', path: 'a b.md', previousPath: undefined },
        { action: 'update', path: 'a.md', previousSha: '' },
        { action: 'delete', path: 'dir/c#.md', previousPath: undefined, trees: ['tree%3Adir'] },
        { action: 'move', path: 'new.md', previousPath: 'old.md' },
      ])(
        'looks up a missing blob SHA for $action as of the loaded commit, not the branch head',
        async ({ trees = [], ...change }) => {
          fetchAPIMock.mockImplementation(
            async (path) =>
              answerTreeRequest(path, getFiles('known-at-head-sha')) ?? {
                commit: { sha: 'c1', created: '2023-01-01T00:00:00Z' },
                files: [],
              },
          );

          await commitChanges(
            [/** @type {FileChange} */ ({ slug: 'a', data: 'x', ...change })],
            options,
          );

          // By object ID: a tag named like the commit can’t stand in for it
          expect(fetchAPIMock.mock.calls.slice(0, -1)).toEqual(
            ['loaded-head-sha', ...trees].map((sha) => [
              `/repos/test-owner/test-repo/git/trees/${sha}?page=1`,
            ]),
          );
          expect(fetchAPIMock.mock.lastCall?.[1].body.files[0].sha).toBe('known-at-head-sha');
        },
      );

      test('doesn’t commit a change to a file that isn’t in the loaded commit', async () => {
        fetchAPIMock.mockImplementation(async (path) => answerTreeRequest(path, getFiles('sha')));

        await expect(
          commitChanges([{ action: 'update', slug: 'b', path: 'b.md', data: 'x' }], options),
        ).rejects.toThrow('The last known version of b.md could not be determined.');
        expect(fetchAPIMock).toHaveBeenCalledOnce();
      });

      test('reports the parent the commit has been made on top of', async () => {
        fetchAPIMock.mockResolvedValue({
          commit: {
            sha: 'c1',
            created: '2023-01-01T00:00:00Z',
            parents: [{ sha: 'colleague-sha', url: 'https://example.com/colleague-sha' }],
          },
          files: [{ path: 'a.md', sha: 'new-blob-sha' }],
        });

        const result = await commitChanges(changes, options);

        // Someone else’s commit to another file doesn’t stop this one, which lands on top of it
        expect(result.parentSha).toBe('colleague-sha');
      });

      test('doesn’t look up a SHA for a new file', async () => {
        fetchAPIMock.mockResolvedValueOnce({
          commit: { sha: 'c1', created: '2023-01-01T00:00:00Z' },
          files: [{ path: 'n.md', sha: 'new-blob-sha' }],
        });

        await commitChanges([{ action: 'create', slug: 'n', path: 'n.md', data: 'x' }], options);

        expect(fetchAPIMock).toHaveBeenCalledTimes(1);
        expect(fetchAPIMock.mock.calls[0][1].body.files[0].sha).toBeUndefined();
      });

      test('doesn’t commit a change without a SHA if the lookup fails', async () => {
        const lookupError = new Error('Server responded with an error', { cause: { status: 404 } });

        fetchAPIMock.mockRejectedValueOnce(lookupError);

        await expect(
          commitChanges([{ action: 'update', slug: 'a', path: 'a.md', data: 'x' }], options),
        ).rejects.toBe(lookupError);
        expect(fetchAPIMock).toHaveBeenCalledTimes(1);
      });

      test('doesn’t commit a change without a SHA before the site data is loaded', async () => {
        repositoryHead.current = '';

        await expect(
          commitChanges([{ action: 'delete', slug: 'a', path: 'a.md' }], options),
        ).rejects.toThrow('The last known version of a.md could not be determined.');
        expect(fetchAPIMock).not.toHaveBeenCalled();
      });

      test.each([409, 422])(
        'reports a commit refused with %i because the branch has moved',
        async (status) => {
          fetchAPIMock
            .mockRejectedValueOnce(
              new Error('Server responded with an error', { cause: { status } }),
            )
            .mockResolvedValueOnce({ commit: { id: 'someone-elses-sha', message: '' } })
            // The commit the branch points at isn’t the one the request was to make
            .mockResolvedValueOnce({ parents: [{ sha: 'another-sha' }] });

          await expect(commitChanges(changes, options)).rejects.toThrow(
            'The branch has moved since the site data was loaded.',
          );
          // The head isn’t looked up again
          expect(fetchAPIMock).toHaveBeenCalledTimes(3);
          expect(fetchAPIMock.mock.calls[1][0]).toBe('/repos/test-owner/test-repo/branches/main');
        },
      );

      test('passes the failure on when the head is where it was expected', async () => {
        const apiError = new Error('Server responded with an error', { cause: { status: 422 } });

        fetchAPIMock
          .mockRejectedValueOnce(apiError)
          .mockResolvedValueOnce({ commit: { id: 'loaded-head-sha', message: '' } });

        await expect(commitChanges(changes, options)).rejects.toBe(apiError);
      });

      test('passes the failure on when the head can’t be looked up afterwards', async () => {
        const apiError = new Error('Server responded with an error', { cause: { status: 409 } });

        fetchAPIMock
          .mockRejectedValueOnce(apiError)
          .mockRejectedValueOnce(new Error('Failed to send the request'));

        await expect(commitChanges(changes, options)).rejects.toBe(apiError);
      });

      test('passes any other failure on without checking for a moved branch', async () => {
        const apiError = new Error('Server responded with an error', { cause: { status: 500 } });

        fetchAPIMock
          .mockRejectedValueOnce(apiError)
          .mockResolvedValueOnce({ commit: { id: 'loaded-head-sha', message: '' } });

        await expect(commitChanges(changes, options)).rejects.toBe(apiError);
        expect(fetchAPIMock).toHaveBeenCalledTimes(2);
      });

      test('passes a refused request on without a head lookup', async () => {
        const apiError = new Error('Server responded with an error', { cause: { status: 403 } });

        fetchAPIMock.mockRejectedValueOnce(apiError);

        await expect(commitChanges(changes, options)).rejects.toBe(apiError);
        expect(fetchAPIMock).toHaveBeenCalledTimes(1);
      });

      describe('a commit that landed', () => {
        /** @type {FileChange[]} */
        const landedChanges = [
          { action: 'create', slug: 'a', path: 'posts/a.md', data: 'new' },
          { action: 'update', slug: 'b', path: 'posts/b.md', previousSha: 'b-sha', data: 'b' },
          { action: 'delete', slug: 'c', path: 'posts/c.md', previousSha: 'c-sha' },
          {
            action: 'move',
            slug: 'd',
            path: 'posts/e.md',
            previousPath: 'posts/d.md',
            previousSha: 'd-sha',
          },
        ];

        /**
         * Get the commit lookup response for a commit with the given properties.
         * @param {Record<string, any>} [overrides] Properties to replace.
         * @returns {Record<string, any>} Response.
         */
        const getCommit = (overrides = {}) => ({
          sha: 'c1',
          created: '2026-11-01T12:00:00Z',
          parents: [{ sha: 'loaded-head-sha' }],
          commit: { message: 'Update posts\n' },
          files: [
            { filename: 'posts/a.md' },
            { filename: 'posts/b.md' },
            { filename: 'posts/c.md' },
            { filename: 'posts/e.md' },
          ],
          ...overrides,
        });

        const savedFiles = {
          'posts/a.md': 'a-new-sha',
          'posts/b.md': 'b-new-sha',
          'posts/e.md': 'e-sha',
          'posts/f.md': 'f-sha',
        };

        /**
         * Mock the API, with a commit request that fails, although the commit has been made.
         * @param {object} args Arguments.
         * @param {Error} args.error Error the commit request fails with.
         * @param {Record<string, any>} [args.commit] Commit at the head of the branch.
         * @param {Record<string, string>} [args.files] Blob SHAs at the commit, keyed by path.
         */
        const mockLandedCommit = ({ error, commit = getCommit(), files = savedFiles }) => {
          fetchAPIMock.mockImplementation(async (path, init) => {
            if (init?.method === 'POST') {
              throw error;
            }

            if (path.includes('/branches/')) {
              return { commit: { id: 'c1', message: '' } };
            }

            return answerTreeRequest(path, files) ?? commit;
          });
        };

        beforeEach(() => {
          createCommitMessageMock.mockReturnValue('Update posts');
        });

        test('reads the blob SHA of a file at the root from the root folder', async () => {
          mockLandedCommit({
            error: new Error('Failed to send the request'),
            commit: getCommit({ files: [{ filename: 'README.md' }] }),
            files: { 'README.md': 'readme-sha' },
          });

          const result = await commitChanges(
            [{ action: 'create', slug: 'r', path: 'README.md', data: 'x' }],
            options,
          );

          expect(fetchAPIMock.mock.calls.slice(3)).toEqual([
            ['/repos/test-owner/test-repo/git/trees/c1?page=1'],
          ]);
          expect(result.files).toEqual({ 'README.md': { sha: 'readme-sha' } });
        });

        test('passes the failure on when a saved file is missing', async () => {
          const apiError = new Error('Failed to send the request');

          mockLandedCommit({
            error: apiError,
            files: { 'posts/a.md': 'a-new-sha', 'posts/b.md': 'b-new-sha' },
          });

          await expect(commitChanges(landedChanges, options)).rejects.toBe(apiError);
        });

        test('doesn’t look up a branch that is gone again', async () => {
          const apiError = new Error('Server responded with an error', { cause: { status: 422 } });

          fetchAPIMock
            .mockRejectedValueOnce(apiError)
            .mockRejectedValueOnce(
              new Error('Server responded with an error', { cause: { status: 404 } }),
            );

          await expect(commitChanges(landedChanges, options)).rejects.toBe(apiError);
          expect(fetchAPIMock).toHaveBeenCalledTimes(2);
        });

        test('takes a refused repeat of a commit that landed for the commit', async () => {
          mockLandedCommit({
            error: new Error('Server responded with an error', { cause: { status: 422 } }),
          });

          const result = await commitChanges(landedChanges, options);

          expect(fetchAPIMock.mock.calls[2][0]).toBe(
            '/repos/test-owner/test-repo/git/commits/c1?stat=false&verification=false',
          );
          // The blob SHAs are looked up rather than computed, as a file tracked with Git LFS is
          // stored as a pointer, and by object ID, as a tag can be named like the commit
          expect(fetchAPIMock.mock.calls.slice(3)).toEqual([
            ['/repos/test-owner/test-repo/git/trees/c1?page=1'],
            ['/repos/test-owner/test-repo/git/trees/tree%3Aposts?page=1'],
          ]);
          expect(result).toEqual({
            sha: 'c1',
            date: new Date('2026-11-01T12:00:00Z'),
            parentSha: 'loaded-head-sha',
            files: {
              'posts/a.md': { sha: 'a-new-sha' },
              'posts/b.md': { sha: 'b-new-sha' },
              'posts/c.md': { sha: '' },
              'posts/e.md': { sha: 'e-sha' },
            },
          });
        });

        test('takes a commit on a workflow branch for the commit after a network error', async () => {
          vi.mocked(getWorkflowRepository).mockReturnValue({ owner: 'fork', repo: 'repo' });
          mockLandedCommit({
            error: new Error('Failed to send the request'),
            commit: getCommit({ parents: [{ sha: 'branch-head' }] }),
          });

          const result = await commitChanges(landedChanges, {
            ...options,
            branch: 'cms/posts/a',
            headOid: 'branch-head',
          });

          expect(result.sha).toBe('c1');
        });

        test.each([
          ['the commit is on top of another one', { parents: [{ sha: 'other' }] }],
          ['the commit has no parents', { parents: undefined }],
          ['the message differs', { commit: { message: 'Update post “x”' } }],
          ['the commit has no message', { commit: undefined }],
          ['the files aren’t listed', { files: undefined }],
          ['no file has changed', { files: [] }],
          ['another file has changed', { files: [{ filename: 'other.md' }] }],
          ['a created file is missing', { files: [{ filename: 'posts/b.md' }] }],
        ])('passes the failure on when %s', async (_label, overrides) => {
          const apiError = new Error('Server responded with an error', { cause: { status: 500 } });

          fetchAPIMock
            .mockRejectedValueOnce(apiError)
            .mockResolvedValueOnce({ commit: { id: 'c1', message: '' } })
            .mockResolvedValueOnce(getCommit(overrides));

          await expect(commitChanges(landedChanges, options)).rejects.toBe(apiError);
        });

        test('doesn’t look for a landed commit on a branch the commit was to create', async () => {
          const apiError = new Error('Failed to send the request');

          fetchAPIMock.mockRejectedValueOnce(apiError);

          await expect(
            commitChanges([landedChanges[0]], {
              ...options,
              branch: 'cms/posts/a',
              startBranch: 'main',
              headOid: 'branch-head',
            }),
          ).rejects.toBe(apiError);
          expect(fetchAPIMock).toHaveBeenCalledOnce();
        });

        test('returns no head when the branch is gone', async () => {
          fetchAPIMock.mockRejectedValueOnce(
            new Error('Server responded with an error', { cause: { status: 404 } }),
          );

          expect(
            await findLandedCommit({
              ex: new Error('Failed to send the request'),
              repoPath: { owner: 'test-owner', repo: 'test-repo' },
              branch: 'main',
              baseHead: 'loaded-head-sha',
              message: 'Update posts',
              changes: landedChanges,
            }),
          ).toEqual({ head: null });
        });
      });

      test('passes a failure on without a head lookup before the site data is loaded', async () => {
        const apiError = new Error('Server responded with an error', { cause: { status: 422 } });

        repositoryHead.current = '';
        fetchAPIMock.mockRejectedValueOnce(apiError);

        await expect(commitChanges(changes, options)).rejects.toBe(apiError);
        expect(fetchAPIMock).toHaveBeenCalledTimes(1);
      });
    });

    test('should handle multiple file changes in single commit', async () => {
      const mockChanges = [
        {
          action: /** @type {CommitAction} */ ('create'),
          path: 'file1.md',
          data: 'content1',
        },
        {
          action: /** @type {CommitAction} */ ('update'),
          path: 'file2.md',
          previousSha: 'sha2',
          data: 'content2',
        },
        {
          action: /** @type {CommitAction} */ ('delete'),
          path: 'file3.md',
          previousSha: 'sha3',
        },
        {
          action: /** @type {CommitAction} */ ('move'),
          path: 'new-file4.md',
          previousPath: 'old-file4.md',
          previousSha: 'sha4',
          data: 'content4',
        },
      ];

      const mockOptions = {
        summary: 'Multiple changes',
        commitType: /** @type {CommitType} */ ('update'),
      };

      const mockCommitResponse = {
        commit: {
          sha: 'multi-commit-sha',
          created: '2023-01-15T14:00:00Z',
        },
        files: [
          { path: 'file1.md', sha: 'new-sha1' },
          { path: 'file2.md', sha: 'new-sha2' },
          { path: 'new-file4.md', sha: 'new-sha4' },
        ],
      };

      fetchAPIMock.mockResolvedValue(mockCommitResponse);

      const result = await commitChanges(mockChanges, mockOptions);

      expect(result).toEqual({
        sha: 'multi-commit-sha',
        date: new Date('2023-01-15T14:00:00Z'),
        files: {
          'file1.md': { sha: 'new-sha1' },
          'file2.md': { sha: 'new-sha2' },
          'file3.md': { sha: '' },
          'new-file4.md': { sha: 'new-sha4' },
        },
      });

      expect(encodeBase64Mock).toHaveBeenCalledTimes(4);
      expect(fetchAPIMock).toHaveBeenCalledWith(`/repos/${mockOwner}/${mockRepo}/contents`, {
        method: 'POST',
        body: {
          branch: mockBranch,
          author: { name: 'John Doe', email: 'john.doe@example.com' },
          committer: { name: 'John Doe', email: 'john.doe@example.com' },
          dates: { author: expect.any(String), committer: expect.any(String) },
          message: 'Add new file',
          files: [
            {
              operation: 'create',
              path: 'file1.md',
              content: 'base64encodedcontent',
              from_path: undefined,
              sha: undefined,
            },
            {
              operation: 'update',
              path: 'file2.md',
              content: 'base64encodedcontent',
              from_path: undefined,
              sha: 'sha2',
            },
            {
              operation: 'delete',
              path: 'file3.md',
              content: 'base64encodedcontent',
              from_path: undefined,
              sha: 'sha3',
            },
            {
              operation: 'update',
              path: 'new-file4.md',
              content: 'base64encodedcontent',
              from_path: 'old-file4.md',
              sha: 'sha4',
            },
          ],
        },
        retryable: true,
      });
    });

    test('should handle null values in savedFiles', async () => {
      const mockChanges = [
        {
          action: /** @type {CommitAction} */ ('create'),
          path: 'file1.md',
          data: 'content1',
        },
        {
          action: /** @type {CommitAction} */ ('delete'),
          path: 'file2.md',
          previousSha: 'sha2',
        },
        {
          action: /** @type {CommitAction} */ ('update'),
          path: 'file3.md',
          previousSha: 'sha3',
          data: 'content3',
        },
      ];

      const mockOptions = {
        summary: 'Mixed operations',
        commitType: /** @type {CommitType} */ ('update'),
      };

      const mockCommitResponse = {
        commit: {
          sha: 'null-file-commit-sha',
          created: '2023-01-15T15:00:00Z',
        },
        files: [
          { path: 'file1.md', sha: 'new-sha1' },
          null, // Deleted file returns null
          { path: 'file3.md', sha: 'new-sha3' },
        ],
      };

      fetchAPIMock.mockResolvedValue(mockCommitResponse);

      const result = await commitChanges(mockChanges, mockOptions);

      expect(result).toEqual({
        sha: 'null-file-commit-sha',
        date: new Date('2023-01-15T15:00:00Z'),
        files: {
          'file1.md': { sha: 'new-sha1' },
          'file2.md': { sha: '' }, // null file uses fallback path and empty sha
          'file3.md': { sha: 'new-sha3' },
        },
      });
    });

    test('should handle all null savedFiles entries', async () => {
      const mockChanges = [
        {
          action: /** @type {CommitAction} */ ('delete'),
          path: 'file1.md',
          previousSha: 'sha1',
        },
        {
          action: /** @type {CommitAction} */ ('delete'),
          path: 'file2.md',
          previousSha: 'sha2',
        },
      ];

      const mockOptions = {
        summary: 'Delete multiple files',
        commitType: /** @type {CommitType} */ ('delete'),
      };

      const mockCommitResponse = {
        commit: {
          sha: 'delete-all-sha',
          created: '2023-01-15T16:00:00Z',
        },
        files: [null, null], // All deleted files return null
      };

      fetchAPIMock.mockResolvedValue(mockCommitResponse);

      const result = await commitChanges(mockChanges, mockOptions);

      expect(result).toEqual({
        sha: 'delete-all-sha',
        date: new Date('2023-01-15T16:00:00Z'),
        files: {
          'file1.md': { sha: '' },
          'file2.md': { sha: '' },
        },
      });
    });

    test('should commit a workflow branch to the contributor’s fork', async () => {
      forkedRepository.current = { owner: 'me', repo: 'fork' };
      vi.mocked(getWorkflowRepository).mockReturnValue({ owner: 'me', repo: 'fork' });
      fetchAPIMock.mockResolvedValue({
        commit: { sha: 'workflow-sha', created: '2023-01-15T16:00:00Z' },
        files: [{ path: 'file1.md', sha: 'sha1' }],
      });

      await commitChanges(
        [{ action: /** @type {CommitAction} */ ('create'), path: 'file1.md', data: 'a' }],
        { commitType: /** @type {CommitType} */ ('create'), branch: 'cms/me/fork/posts/hello' },
      );

      expect(fetchAPIMock).toHaveBeenCalledWith('/repos/me/fork/contents', expect.anything());
      forkedRepository.current = undefined;
    });

    test('should commit to a contributor’s branch in their fork, for a maintainer', async () => {
      fetchAPIMock.mockImplementation(
        async (path) =>
          answerTreeRequest(path, getFiles('fork-sha')) ?? {
            commit: { sha: 'workflow-sha', created: '2023-01-15T16:00:00Z' },
            files: [{ path: 'file1.md', sha: 'sha1' }],
          },
      );

      await commitChanges(
        [{ action: /** @type {CommitAction} */ ('update'), path: 'file1.md', data: 'a' }],
        {
          commitType: /** @type {CommitType} */ ('update'),
          branch: 'alice/website:cms/alice/website/posts/hello',
        },
      );

      // A missing SHA is looked up on the branch in the fork, where the commit lands too
      expect(fetchAPIMock).toHaveBeenNthCalledWith(
        1,
        '/repos/alice/website/branches/cms/alice/website/posts/hello',
      );
      expect(fetchAPIMock).toHaveBeenNthCalledWith(
        2,
        '/repos/alice/website/git/trees/branch-head?page=1',
      );
      expect(fetchAPIMock).toHaveBeenNthCalledWith(
        3,
        '/repos/alice/website/contents',
        expect.objectContaining({
          body: expect.objectContaining({ branch: 'cms/alice/website/posts/hello' }),
        }),
      );
    });

    test('should look a missing SHA up on the workflow branch in the fork', async () => {
      forkedRepository.current = { owner: 'me', repo: 'fork' };
      vi.mocked(getWorkflowRepository).mockReturnValue({ owner: 'me', repo: 'fork' });
      fetchAPIMock.mockImplementation(
        async (path) =>
          answerTreeRequest(path, getFiles('fork-sha')) ?? {
            commit: { sha: 'workflow-sha', created: '2023-01-15T16:00:00Z' },
            files: [{ path: 'file1.md', sha: 'sha1' }],
          },
      );

      await commitChanges(
        [{ action: /** @type {CommitAction} */ ('update'), path: 'file1.md', data: 'a' }],
        { commitType: /** @type {CommitType} */ ('update'), branch: 'cms/me/fork/posts/hello' },
      );

      expect(fetchAPIMock).toHaveBeenNthCalledWith(
        1,
        '/repos/me/fork/branches/cms/me/fork/posts/hello',
      );
      expect(fetchAPIMock).toHaveBeenNthCalledWith(
        2,
        '/repos/me/fork/git/trees/branch-head?page=1',
      );
      expect(fetchAPIMock.mock.calls[2][1].body.files[0].sha).toBe('fork-sha');
      forkedRepository.current = undefined;
    });

    test('should refuse a direct commit from an Open Authoring contributor', async () => {
      forkedRepository.current = { owner: 'me', repo: 'fork' };

      await expect(
        commitChanges(
          [{ action: /** @type {CommitAction} */ ('create'), path: 'file1.md', data: 'a' }],
          { commitType: /** @type {CommitType} */ ('create') },
        ),
      ).rejects.toThrow('Cannot commit directly to the configured repository');

      expect(fetchAPIMock).not.toHaveBeenCalled();
      forkedRepository.current = undefined;
    });

    test('should create the workflow branch as part of the first commit', async () => {
      fetchAPIMock.mockResolvedValue({
        commit: { sha: 'workflow-sha', created: '2023-01-15T16:00:00Z' },
        files: [{ path: 'file1.md', sha: 'sha1' }],
      });

      await commitChanges(
        [{ action: /** @type {CommitAction} */ ('create'), path: 'file1.md', data: 'a' }],
        {
          commitType: /** @type {CommitType} */ ('create'),
          branch: 'cms/posts/hello',
          startBranch: mockBranch,
        },
      );

      expect(fetchAPIMock).toHaveBeenCalledTimes(1);

      expect(fetchAPIMock).toHaveBeenCalledWith(
        `/repos/${mockOwner}/${mockRepo}/contents`,
        expect.objectContaining({
          body: expect.objectContaining({ branch: mockBranch, new_branch: 'cms/posts/hello' }),
        }),
      );
    });
  });

  describe('commitChanges with a large changeset', () => {
    const MB = 1024 * 1024;
    const uploadFailure = new Error('Failed to send the request');
    const options = { commitType: /** @type {CommitType} */ ('update') };
    /**
     * Make an image change whose Base64-encoded contents are of the given size, which the commits
     * are planned with.
     * @param {string} path File path.
     * @param {number} size Encoded size in bytes.
     * @returns {any} Change.
     */
    const image = (path, size) => ({ action: 'create', path, data: { size: (size * 3) / 4 } });

    /**
     * Get the request bodies of the commits sent.
     * @returns {any[]} Request bodies.
     */
    const getCommitBodies = () =>
      fetchAPIMock.mock.calls
        .filter(([path, init]) => path.endsWith('/contents') && init?.method === 'POST')
        .map(([, init]) => init.body);

    /**
     * Get the paths each commit sent saves.
     * @returns {string[][]} Paths.
     */
    const getPaths = () =>
      getCommitBodies().map(({ files }) => files.map((/** @type {any} */ { path }) => path));

    /**
     * Mock the API: each commit lands on top of the previous one, and the branch is looked up at
     * the given head.
     * @param {object} [args] Arguments.
     * @param {Record<number, string>} [args.parents] Parent of the commit at the given index, if
     * it’s not the previous commit.
     * @param {(index: number) => Error | undefined} [args.fail] Error the commit at the given index
     * fails with, if any.
     * @param {string} [args.head] Commit the branch is looked up at.
     */
    const mockAPI = ({ parents = {}, fail = () => undefined, head = 'loaded-head-sha' } = {}) => {
      let index = 0;

      fetchAPIMock.mockImplementation(async (path, init) => {
        if (init?.method !== 'POST') {
          return path.includes('/branches/') ? { commit: { id: head } } : {};
        }

        index += 1;

        const error = fail(index);

        if (error) {
          throw error;
        }

        return {
          commit: {
            sha: `c${index}`,
            created: '2026-11-01T12:00:00Z',
            parents: [
              { sha: parents[index] ?? (index === 1 ? 'loaded-head-sha' : `c${index - 1}`) },
            ],
          },
          files: init.body.files.map((/** @type {any} */ file) =>
            file.operation === 'delete' ? null : { path: file.path, sha: `sha-${file.path}` },
          ),
        };
      });
    };

    /**
     * Fail the first commit as too large.
     * @param {number} index Number of the commit, counting from 1.
     * @returns {Error | undefined} Error.
     */
    const failFirst = (index) => (index === 1 ? uploadFailure : undefined);

    /**
     * Refuse the second commit.
     * @param {number} index Number of the commit, counting from 1.
     * @returns {Error | undefined} Error.
     */
    const refuseSecond = (index) =>
      index === 2
        ? new Error('Server responded with an error', { cause: { status: 422 } })
        : undefined;

    beforeEach(() => {
      repositoryHead.current = 'loaded-head-sha';
      createCommitMessageMock.mockReturnValue('Update gallery');
      // The encoded size follows the file size, so the commits can be sized
      encodeBase64Mock.mockImplementation(async (data) =>
        typeof data === 'string' ? data : 'x'.repeat(data.size),
      );
    });

    afterEach(() => {
      repositoryHead.current = '';
    });

    test('splits the changes into several commits, with the entry and deletions last', async () => {
      mockAPI();

      const result = await commitChanges(
        /** @type {any} */ ([
          { action: 'update', path: 'gallery/x/index.md', data: '+++', previousSha: 'entry-sha' },
          image('gallery/x/001.jpg', 20 * MB),
          image('gallery/x/002.jpg', 20 * MB),
          { action: 'delete', path: 'gallery/x/old.jpg', previousSha: 'old-sha' },
        ]),
        options,
      );

      // Two images don’t fit in a single commit
      expect(getPaths()).toEqual([
        ['gallery/x/001.jpg'],
        ['gallery/x/002.jpg', 'gallery/x/index.md', 'gallery/x/old.jpg'],
      ]);
      expect(result).toEqual({
        sha: 'c2',
        date: new Date('2026-11-01T12:00:00Z'),
        parentSha: 'loaded-head-sha',
        files: {
          'gallery/x/index.md': { sha: 'sha-gallery/x/index.md' },
          'gallery/x/001.jpg': { sha: 'sha-gallery/x/001.jpg' },
          'gallery/x/002.jpg': { sha: 'sha-gallery/x/002.jpg' },
          'gallery/x/old.jpg': { sha: '' },
        },
      });
    });

    test('encodes the files of each commit only when the commit is made', async () => {
      mockAPI();

      /** @type {string[]} */
      const events = [];

      const respond = /** @type {(...args: any[]) => Promise<any>} */ (
        fetchAPIMock.getMockImplementation()
      );

      encodeBase64Mock.mockImplementation(async (data) => {
        events.push(`encode ${typeof data === 'string' ? data : data.name}`);

        return 'x';
      });
      fetchAPIMock.mockImplementation(async (path, init) => {
        if (init?.method === 'POST') {
          events.push(`commit ${init.body.files.map((/** @type {any} */ f) => f.path)}`);
        }

        return respond(path, init);
      });

      await commitChanges(
        /** @type {any} */ ([
          { action: 'update', path: 'a.md', data: 'entry', previousSha: 'a-sha' },
          { action: 'create', path: 'a.jpg', data: { name: 'a.jpg', size: 15 * MB } },
          { action: 'create', path: 'b.jpg', data: { name: 'b.jpg', size: 15 * MB } },
          { action: 'delete', path: 'old.jpg', previousSha: 'old-sha' },
        ]),
        options,
      );

      expect(events).toEqual([
        'encode a.jpg',
        'commit a.jpg',
        'encode b.jpg',
        'encode entry',
        'encode ',
        'commit b.jpg,a.md,old.jpg',
      ]);
    });

    test('looks up a few missing blob SHAs at a time', async () => {
      repositoryHead.current = 'loaded-head-sha';

      let pending = 0;
      let maxPending = 0;

      fetchAPIMock.mockImplementation(async (_path, init) => {
        if (init?.method === 'POST') {
          return {
            commit: { sha: 'c1', created: '2026-11-01T12:00:00Z' },
            files: init.body.files.map((/** @type {any} */ { path: p }) => ({ path: p, sha: p })),
          };
        }

        pending += 1;
        maxPending = Math.max(maxPending, pending);
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
        pending -= 1;

        return {
          tree: Array.from({ length: 25 }, (_, index) => ({
            path: `${index}.md`,
            type: 'blob',
            mode: '100644',
            sha: `known-${index}`,
          })),
        };
      });

      await commitChanges(
        /** @type {any} */ (
          Array.from({ length: 25 }, (_, index) => ({
            action: 'update',
            path: `${index}.md`,
            data: 'x',
          }))
        ),
        options,
      );

      expect(maxPending).toBe(MAX_CONCURRENT_REQUESTS);
    });

    test('only creates the branch with the first commit', async () => {
      mockAPI();

      await commitChanges(/** @type {any} */ ([image('a.jpg', 20 * MB), image('b.jpg', 20 * MB)]), {
        ...options,
        branch: 'cms/posts/a',
        startBranch: 'main',
      });

      expect(
        getCommitBodies().map(({ branch, new_branch: newBranch }) => [branch, newBranch]),
      ).toEqual([
        ['main', 'cms/posts/a'],
        ['cms/posts/a', undefined],
      ]);
    });

    test('moves a file in the last commit, before a file created at the path it frees', async () => {
      mockAPI();

      await commitChanges(
        /** @type {any} */ ([
          {
            action: 'move',
            path: 'b.jpg',
            previousPath: 'a.jpg',
            previousSha: 'a-sha',
            data: { size: 20 * MB },
          },
          image('c.jpg', 20 * MB),
          image('d.jpg', 20 * MB),
          image('a.jpg', 1),
        ]),
        options,
      );

      expect(getPaths()).toEqual([['c.jpg'], ['d.jpg', 'b.jpg', 'a.jpg']]);
    });

    test('waits between split commits', async () => {
      mockAPI();

      await commitChanges(
        /** @type {any} */ ([image('a.jpg', 20 * MB), image('b.jpg', 20 * MB)]),
        options,
      );

      expect(sleep).toHaveBeenCalledExactlyOnceWith(SPLIT_COMMIT_COOLDOWN);
    });

    test('sends a commit refused with 429 again after a wait', async () => {
      const rateLimited = new Error('Server responded with an error', { cause: { status: 429 } });

      mockAPI({ fail: vi.fn((index) => (index === 2 ? rateLimited : undefined)) });

      const result = await commitChanges(
        /** @type {any} */ ([image('a.jpg', 20 * MB), image('b.jpg', 20 * MB)]),
        options,
      );

      // The same commit goes again, without the branch being checked for it
      expect(getPaths()).toEqual([['a.jpg'], ['b.jpg'], ['b.jpg']]);
      expect(fetchAPIMock.mock.calls.filter(([path]) => path.includes('/branches/'))).toHaveLength(
        0,
      );
      expect(vi.mocked(sleep).mock.calls).toEqual([[SPLIT_COMMIT_COOLDOWN], [2000]]);
      expect(result.sha).toBe('c3');
    });

    test('gives up on a commit refused with 429 three times in a row', async () => {
      const rateLimited = new Error('Server responded with an error', { cause: { status: 429 } });

      mockAPI({ fail: vi.fn(() => rateLimited) });

      await expect(
        commitChanges(/** @type {any} */ ([image('a.jpg', MB)]), options),
      ).rejects.toThrow(rateLimited);
      expect(getPaths()).toHaveLength(3);
      expect(vi.mocked(sleep).mock.calls).toEqual([[2000], [4000]]);
    });

    test('reports a colleague’s commit that came in between two commits', async () => {
      mockAPI({ parents: { 2: 'colleague' } });

      const result = await commitChanges(
        /** @type {any} */ ([image('a.jpg', 20 * MB), image('b.jpg', 20 * MB)]),
        options,
      );

      expect(result.parentSha).toBe('colleague');
    });

    test('retries a commit that is too large with half of the files, and stays at that size', async () => {
      // The instance takes 15 MB at most
      mockAPI({ fail: failFirst });

      const result = await commitChanges(
        /** @type {any} */ ([
          image('a.jpg', 10 * MB),
          image('b.jpg', 10 * MB),
          image('c.jpg', 10 * MB),
        ]),
        options,
      );

      expect(getPaths()).toEqual([['a.jpg', 'b.jpg', 'c.jpg'], ['a.jpg'], ['b.jpg'], ['c.jpg']]);
      expect(result.sha).toBe('c4');
      // The branch is looked up once, by the check for a commit that landed
      expect(fetchAPIMock.mock.calls.filter(([path]) => path.includes('/branches/'))).toHaveLength(
        1,
      );
    });

    test('retries the first commit on a branch it was to create', async () => {
      let index = 0;

      fetchAPIMock.mockImplementation(async (path, init) => {
        if (init?.method !== 'POST') {
          // The branch doesn’t exist yet, so the commit hasn’t landed
          throw new Error('Server responded with an error', { cause: { status: 404 } });
        }

        index += 1;

        if (index === 1) {
          throw uploadFailure;
        }

        return {
          commit: { sha: `c${index}`, created: '2026-11-01T12:00:00Z', parents: [] },
          files: [],
        };
      });

      await commitChanges(/** @type {any} */ ([image('a.jpg', MB), image('b.jpg', MB)]), {
        ...options,
        branch: 'cms/posts/a',
        startBranch: 'main',
      });

      expect(getPaths()).toEqual([['a.jpg', 'b.jpg'], ['a.jpg'], ['b.jpg']]);
      expect(getCommitBodies().map(({ new_branch: newBranch }) => newBranch)).toEqual([
        'cms/posts/a',
        'cms/posts/a',
        undefined,
      ]);
    });

    test('gives up on the first commit on a new branch when the branch can’t be looked up', async () => {
      fetchAPIMock.mockImplementation(async (path, init) => {
        if (init?.method !== 'POST') {
          throw new Error('Server responded with an error', { cause: { status: 500 } });
        }

        throw uploadFailure;
      });

      await expect(
        commitChanges(/** @type {any} */ ([image('a.jpg', MB), image('b.jpg', MB)]), {
          ...options,
          branch: 'cms/posts/a',
          startBranch: 'main',
        }),
      ).rejects.toBe(uploadFailure);
      expect(getCommitBodies()).toHaveLength(1);
    });

    test('stops at a refused commit, checking the branch against the last commit made', async () => {
      mockAPI({ fail: refuseSecond, head: 'c1' });

      await expect(
        commitChanges(
          /** @type {any} */ ([
            { action: 'update', path: 'gallery/x/index.md', data: '+++', previousSha: 'e' },
            image('gallery/x/001.jpg', 20 * MB),
            image('gallery/x/002.jpg', 20 * MB),
          ]),
          options,
        ),
      ).rejects.toThrow('Server responded with an error');
      // The branch is where the first commit left it, which isn’t a colleague’s change. The known
      // head moves on to that commit, so the retry isn’t taken for a remote change, which would
      // save the image again under a new name
      expect(repositoryHead.current).toBe('c1');
    });

    describe('a retry after a save that failed partway', () => {
      const entry = { action: 'create', path: 'gallery/x/index.md', data: '+++' };
      const image1 = image('gallery/x/001.jpg', 20 * MB);
      const image2 = image('gallery/x/002.jpg', 20 * MB);

      /**
       * Fail the second commit with a server error.
       * @param {number} index Number of the commit, counting from 1.
       * @returns {Error | undefined} Error.
       */
      const failSecondWithServerError = (index) =>
        index === 2 ? new Error('Server error', { cause: { status: 500 } }) : undefined;

      /**
       * Make a split save whose first commit lands and whose second fails.
       * @param {any[]} changes Changes.
       */
      const failPartway = async (changes) => {
        mockAPI({ fail: failSecondWithServerError });
        await expect(commitChanges(changes, options)).rejects.toThrow('Server error');
        expect(repositoryHead.current).toBe('c1');
        fetchAPIMock.mockReset();
      };

      beforeEach(() => {
        _resetLandedFiles();
      });

      test('leaves out a file that landed with the same content', async () => {
        await failPartway([entry, image1, image2]);
        vi.mocked(getGitHashLike).mockImplementation(async (data) =>
          data === image1.data ? 'sha-gallery/x/001.jpg' : 'other',
        );
        mockAPI({ parents: { 1: 'c1' } });

        const result = await commitChanges(/** @type {any} */ ([entry, image1, image2]), options);

        // Saving it again would only make a commit with no changes
        expect(getPaths()).toEqual([['gallery/x/002.jpg', 'gallery/x/index.md']]);
        expect(result.files['gallery/x/001.jpg']).toEqual({ sha: 'sha-gallery/x/001.jpg' });
      });

      test('updates a file that landed against its blob when it has changed since', async () => {
        await failPartway([entry, image1, image2]);
        vi.mocked(getGitHashLike).mockResolvedValue('changed');
        mockAPI({ parents: { 1: 'c1' } });

        await commitChanges(/** @type {any} */ ([entry, image1, image2]), options);

        // The instance refuses to create a file that exists
        expect(getCommitBodies()[0].files[0]).toEqual(
          expect.objectContaining({
            operation: 'update',
            path: 'gallery/x/001.jpg',
            sha: 'sha-gallery/x/001.jpg',
          }),
        );
      });

      test('makes no commit when every file has landed already', async () => {
        await failPartway([image1, image2]);
        vi.mocked(getGitHashLike).mockResolvedValue('sha-gallery/x/001.jpg');
        fetchAPIMock.mockResolvedValue({ created: '2026-11-01T12:00:00Z' });

        // The image that failed has been removed before the retry
        const result = await commitChanges(/** @type {any} */ ([image1]), options);

        expect(fetchAPIMock).toHaveBeenCalledExactlyOnceWith(
          `/repos/${mockOwner}/${mockRepo}/git/commits/c1` +
            '?stat=false&verification=false&files=false',
        );
        expect(result).toEqual({
          sha: 'c1',
          date: new Date('2026-11-01T12:00:00Z'),
          parentSha: undefined,
          files: { 'gallery/x/001.jpg': { sha: 'sha-gallery/x/001.jpg' } },
        });
      });

      test('deletes a file that landed when the retry deletes it', async () => {
        await failPartway([entry, image1, image2]);
        mockAPI({ parents: { 1: 'c1' } });

        await commitChanges(
          /** @type {any} */ ([
            entry,
            { action: 'delete', path: 'gallery/x/001.jpg', previousSha: 'sha-gallery/x/001.jpg' },
          ]),
          options,
        );

        expect(
          getCommitBodies()[0].files.map((/** @type {any} */ { operation }) => operation),
        ).toEqual(['create', 'delete']);
        expect(getGitHashLike).not.toHaveBeenCalled();
      });

      test('doesn’t keep track of the files that landed on a workflow branch', async () => {
        const workflowOptions = { ...options, branch: 'cms/posts/a', headOid: 'branch-head' };

        mockAPI({ fail: failSecondWithServerError, head: 'c1' });
        await expect(commitChanges([image1, image2], workflowOptions)).rejects.toThrow(
          'Server error',
        );
        expect(repositoryHead.current).toBe('loaded-head-sha');
        fetchAPIMock.mockReset();
        mockAPI();
        await commitChanges(/** @type {any} */ ([image1]), options);

        expect(getCommitBodies()[0].files[0].operation).toBe('create');
        expect(getGitHashLike).not.toHaveBeenCalled();
      });
    });
  });

  describe('buildCommitFiles', () => {
    beforeEach(() => {
      encodeBase64Mock.mockImplementation(async (data) => `base64:${data}`);
    });

    test('maps the changes to file operations and splits them into the commits', async () => {
      const asset = new File(['img'], 'a.png');

      /** @type {FileChange[]} */
      const changes = [
        { action: 'create', slug: 'a', path: 'a.md', data: 'new' },
        { action: 'create', path: 'a.png', data: asset },
        { action: 'update', slug: 'b', path: 'b.md', previousSha: 'b-sha', data: 'changed' },
        {
          action: 'move',
          slug: 'c',
          path: 'c2.md',
          previousPath: 'c.md',
          previousSha: 'c-sha',
          data: 'moved',
        },
        { action: 'delete', slug: 'd', path: 'd.md', previousSha: 'd-sha' },
      ];

      const { files, queue, addedAgain, lastIndexes, savedShas } = await buildCommitFiles({
        changes,
        landed: new Map(),
      });

      expect(files).toEqual([
        {
          operation: 'create',
          path: 'a.md',
          from_path: undefined,
          sha: undefined,
        },
        {
          operation: 'create',
          path: 'a.png',
          from_path: undefined,
          sha: undefined,
        },
        {
          operation: 'update',
          path: 'b.md',
          from_path: undefined,
          sha: 'b-sha',
        },
        {
          operation: 'update',
          path: 'c2.md',
          from_path: 'c.md',
          sha: 'c-sha',
        },
        {
          operation: 'delete',
          path: 'd.md',
          from_path: undefined,
          sha: 'd-sha',
        },
      ]);
      // The asset comes first, before the entries
      expect(queue.map(({ index }) => index)).toEqual([1, 0, 2]);
      // The contents are only encoded for the commit that sends them, which is planned by size
      expect(queue[0]).toEqual({ index: 1, path: 'a.png', size: 4, data: asset });
      expect(encodeBase64Mock).not.toHaveBeenCalled();
      expect(addedAgain).toEqual([]);
      expect(lastIndexes).toEqual([3, 4]);
      expect(savedShas.size).toBe(0);
      expect(fetchAPIMock).not.toHaveBeenCalled();
    });

    test('hashes only a few of the files a failed save has left behind at a time', async () => {
      const probe = createConcurrencyProbe();
      const paths = Array.from({ length: FILE_READ_CONCURRENCY * 3 }, (_, index) => `${index}.md`);

      vi.mocked(getGitHashLike).mockImplementation(probe.track(async () => 'landed'));

      const { savedShas } = await buildCommitFiles({
        changes: paths.map((path) => ({ action: 'create', slug: path, path, data: 'a' })),
        landed: new Map(paths.map((path) => [path, 'landed'])),
      });

      expect(savedShas.size).toBe(paths.length);
      expect(probe.max).toBe(FILE_READ_CONCURRENCY);
    });

    test('sets aside a file created at a path a deletion or a move frees', async () => {
      /** @type {FileChange[]} */
      const changes = [
        { action: 'delete', slug: 'a', path: 'a.md', previousSha: 'a-sha' },
        { action: 'move', slug: 'b', path: 'b2.md', previousPath: 'b.md', previousSha: 'b-sha' },
        { action: 'create', slug: 'a', path: 'a.md', data: 'new a' },
        { action: 'create', slug: 'b', path: 'b.md', data: 'new b' },
        { action: 'create', slug: 'c', path: 'c.md', data: 'new c' },
      ];

      const { queue, addedAgain, lastIndexes } = await buildCommitFiles({
        changes,
        landed: new Map(),
      });

      expect(queue.map(({ index }) => index)).toEqual([4]);
      expect(addedAgain.map(({ index }) => index)).toEqual([2, 3]);
      expect(lastIndexes).toEqual([0, 1]);
    });

    test('accounts for the files a failed save has left behind', async () => {
      vi.mocked(getGitHashLike).mockImplementation(async (data) =>
        data === 'same' ? 'landed-same' : 'other',
      );

      /** @type {FileChange[]} */
      const changes = [
        { action: 'create', path: 'same.png', data: 'same' },
        { action: 'create', path: 'changed.png', data: 'changed' },
        { action: 'delete', slug: 'd', path: 'd.md', previousSha: 'd-sha' },
        { action: 'create', slug: 'e', path: 'e.md', data: 'entry' },
      ];

      const { files, queue, lastIndexes, savedShas } = await buildCommitFiles({
        changes,
        landed: new Map([
          ['same.png', 'landed-same'],
          ['changed.png', 'landed-changed'],
          // A deletion is left as is
          ['d.md', 'landed-d'],
        ]),
      });

      // The file with the same content is left out, and the changed one is updated against the blob
      // that landed
      expect(savedShas).toEqual(new Map([['same.png', 'landed-same']]));
      expect(files[0]).toMatchObject({ operation: 'create', sha: undefined });
      expect(files[1]).toMatchObject({ operation: 'update', sha: 'landed-changed' });
      expect(files[2]).toMatchObject({ operation: 'delete', sha: 'd-sha' });
      expect(files[3]).toMatchObject({ operation: 'create', sha: undefined });
      expect(queue.map(({ index }) => index)).toEqual([1, 3]);
      expect(lastIndexes).toEqual([2]);
      // In the object format of the blob that landed, as the repository may use SHA-256
      expect(vi.mocked(getGitHashLike).mock.calls).toEqual([
        ['same', 'landed-same'],
        ['changed', 'landed-changed'],
      ]);
    });

    test('looks up a missing blob SHA on the workflow branch', async () => {
      fetchAPIMock.mockImplementation(async (path) =>
        answerTreeRequest(path, getFiles('branch-blob-sha')),
      );

      /** @type {FileChange[]} */
      const changes = [{ action: 'update', slug: 'a', path: 'a.md', data: 'x' }];

      const { files } = await buildCommitFiles({
        changes,
        workflowBranch: 'cms/posts/a',
        landed: new Map(),
      });

      expect(fetchAPIMock.mock.calls).toEqual([
        [`/repos/${mockOwner}/${mockRepo}/branches/cms/posts/a`],
        [`/repos/${mockOwner}/${mockRepo}/git/trees/branch-head?page=1`],
      ]);
      expect(files[0].sha).toBe('branch-blob-sha');
    });
  });

  describe('fetchFileCommits', () => {
    /**
     * Create a response holding the given commits, the way the commit list comes back.
     * @param {any[]} commits Raw commits.
     * @param {boolean} [hasMore] Value of the `X-HasMore` header.
     * @returns {Response} Response.
     */
    const toResponse = (commits, hasMore = false) =>
      new Response(JSON.stringify(commits), { headers: { 'X-HasMore': String(hasMore) } });

    test('fetches and returns commits for a single path', async () => {
      fetchAPIMock.mockResolvedValueOnce(
        toResponse([
          {
            sha: 'abc123',
            commit: {
              message: 'Update Post “hello”\r\n\r\nWith a body\r\n',
              // A rebased or amended commit keeps its author date, but gets a new committer date,
              // which is what GitHub and GitLab date the history with
              author: { name: 'Alice', email: 'alice@example.com', date: '2024-05-20T09:00:00Z' },
              committer: {
                name: 'Alice',
                email: 'alice@example.com',
                date: '2024-06-01T12:00:00Z',
              },
            },
            author: { avatar_url: 'https://example.com/alice.png', login: 'alice' },
          },
          {
            sha: 'def456',
            commit: {
              author: { name: 'Bob', email: 'bob@example.com', date: '2024-05-01T10:00:00Z' },
              committer: { date: '2024-05-01T10:00:00Z' },
            },
            author: { avatar_url: 'https://example.com/bob.png', login: 'bob' },
          },
        ]),
      );

      const result = await fetchFileCommits(['content/en/post.md']);

      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({
        sha: 'abc123',
        message: 'Update Post “hello”',
        // The CRLF line breaks are normalized
        body: 'With a body',
        authorName: 'Alice',
        authorEmail: 'alice@example.com',
        authorAvatarURL: 'https://example.com/alice.png',
        authorLogin: 'alice',
        date: new Date('2024-06-01T12:00:00Z'),
      });
      expect(result[1]).toStrictEqual({
        sha: 'def456',
        message: '',
        // No message at all
        body: undefined,
        authorName: 'Bob',
        authorEmail: 'bob@example.com',
        authorAvatarURL: 'https://example.com/bob.png',
        authorLogin: 'bob',
        date: new Date('2024-05-01T10:00:00Z'),
      });
      expect(fetchAPIMock).toHaveBeenCalledWith(
        '/repos/test-owner/test-repo/commits?sha=refs%2Fheads%2Fmain&path=content%2Fen%2Fpost.md&limit=100&page=1',
        { responseType: 'raw' },
      );
    });

    /**
     * Create a page of commits.
     * @param {number} start Index of the first commit.
     * @param {number} count Number of commits.
     * @returns {any[]} Raw commits.
     */
    const createPage = (start, count) =>
      Array.from({ length: count }, (_, index) => ({
        sha: `sha-${start + index}`,
        commit: {
          author: { name: 'A', email: 'a@t.com' },
          committer: {
            date: new Date(Date.UTC(2024, 0, 1) - (start + index) * 60_000).toISOString(),
          },
        },
        author: { avatar_url: '', login: 'a' },
      }));

    test('reads further pages of a file’s history, as the page size ignores `limit`', async () => {
      fetchAPIMock
        .mockResolvedValueOnce(toResponse(createPage(0, 50), true))
        .mockResolvedValueOnce(toResponse(createPage(50, 12)));

      const result = await fetchFileCommits(['file.md']);

      expect(result).toHaveLength(62);
      expect(fetchAPIMock).toHaveBeenCalledTimes(2);
      expect(fetchAPIMock).toHaveBeenLastCalledWith(
        '/repos/test-owner/test-repo/commits?sha=refs%2Fheads%2Fmain&path=file.md&limit=100&page=2',
        { responseType: 'raw' },
      );
    });

    test('stops reading a file’s history at 100 commits', async () => {
      fetchAPIMock.mockImplementation(async (path) => {
        const page = Number(new URL(path, 'https://x').searchParams.get('page'));

        return toResponse(createPage((page - 1) * 50, 50), true);
      });

      const result = await fetchFileCommits(['file.md']);

      expect(result).toHaveLength(100);
      expect(fetchAPIMock).toHaveBeenCalledTimes(2);
    });

    test('takes no more than 100 commits from a single page', async () => {
      fetchAPIMock.mockResolvedValueOnce(toResponse(createPage(0, 120), true));

      const result = await fetchFileCommits(['file.md']);

      expect(result).toHaveLength(100);
      expect(fetchAPIMock).toHaveBeenCalledOnce();
    });

    test('stops reading a file’s history after 10 pages', async () => {
      fetchAPIMock.mockImplementation(async (path) => {
        const page = Number(new URL(path, 'https://x').searchParams.get('page'));

        return toResponse(createPage(page, 1), true);
      });

      const result = await fetchFileCommits(['file.md']);

      expect(result).toHaveLength(10);
      expect(fetchAPIMock).toHaveBeenCalledTimes(10);
    });

    test('throws when the instance responds with an error', async () => {
      fetchAPIMock.mockResolvedValueOnce(new Response(null, { status: 500 }));

      await expect(fetchFileCommits(['file.md'])).rejects.toThrow('Server responded with an error');
    });

    test('deduplicates commits across multiple paths', async () => {
      fetchAPIMock
        .mockResolvedValueOnce(
          toResponse([
            {
              sha: 'abc123',
              commit: {
                author: { name: 'Alice', email: 'a@t.com' },
                committer: { date: '2024-06-01T12:00:00Z' },
              },
              author: { avatar_url: '', login: 'alice' },
            },
          ]),
        )
        .mockResolvedValueOnce(
          toResponse([
            {
              sha: 'abc123',
              commit: {
                author: { name: 'Alice', email: 'a@t.com' },
                committer: { date: '2024-06-01T12:00:00Z' },
              },
              author: { avatar_url: '', login: 'alice' },
            },
            {
              sha: 'xyz789',
              commit: {
                author: { name: 'Carol', email: 'c@t.com' },
                committer: { date: '2024-04-01T08:00:00Z' },
              },
              author: { avatar_url: '', login: 'carol' },
            },
          ]),
        );

      const result = await fetchFileCommits(['content/en/post.md', 'content/fr/post.md']);

      expect(result).toHaveLength(2);
      expect(result[0].sha).toBe('abc123');
      expect(result[1].sha).toBe('xyz789');
    });

    test('returns sorted commits in descending date order', async () => {
      fetchAPIMock.mockResolvedValueOnce(
        toResponse([
          {
            sha: 'oldest',
            commit: {
              author: { name: 'A', email: 'a@t.com' },
              committer: { date: '2024-01-01T00:00:00Z' },
            },
            author: { avatar_url: '', login: 'a' },
          },
          {
            sha: 'newest',
            commit: {
              author: { name: 'B', email: 'b@t.com' },
              committer: { date: '2024-12-01T00:00:00Z' },
            },
            author: { avatar_url: '', login: 'b' },
          },
        ]),
      );

      const result = await fetchFileCommits(['file.md']);

      expect(result[0].sha).toBe('newest');
      expect(result[1].sha).toBe('oldest');
    });

    test('keeps the body of a commit message without its trailers', async () => {
      fetchAPIMock.mockResolvedValueOnce(
        toResponse([
          {
            sha: 'abc123',
            commit: {
              message:
                'Update Post “hello”\n\nFix the typos.\n\nAdd a summary.\n\n' +
                'Co-authored-by: Ada <ada@example.com>\nSigned-off-by: Bea <bea@example.com>\n',
              author: { name: 'Alice', email: 'alice@example.com' },
              committer: { date: '2024-06-01T12:00:00Z' },
            },
            author: { avatar_url: '', login: 'alice' },
          },
          {
            sha: 'def456',
            commit: {
              // Nothing but the headline
              message: 'Update Post “hello”\n',
              author: { name: 'Alice', email: 'alice@example.com' },
              committer: { date: '2024-05-01T12:00:00Z' },
            },
            author: { avatar_url: '', login: 'alice' },
          },
        ]),
      );

      const result = await fetchFileCommits(['file.md']);

      expect(result.map(({ message, body }) => ({ message, body }))).toStrictEqual([
        { message: 'Update Post “hello”', body: 'Fix the typos.\n\nAdd a summary.' },
        { message: 'Update Post “hello”', body: undefined },
      ]);
    });

    test('handles missing commit author fields gracefully', async () => {
      fetchAPIMock.mockResolvedValueOnce(
        toResponse([
          {
            sha: 'no-author',
            commit: { author: null },
            author: null,
            created: '2024-03-01T00:00:00Z',
          },
        ]),
      );

      const result = await fetchFileCommits(['file.md']);

      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({
        sha: 'no-author',
        message: '',
        body: undefined,
        authorName: '',
        authorEmail: undefined,
        authorAvatarURL: undefined,
        authorLogin: undefined,
        date: new Date('2024-03-01T00:00:00Z'),
      });
    });

    test('handles empty response', async () => {
      fetchAPIMock.mockImplementation(async () => toResponse([]));

      const result = await fetchFileCommits(['file.md']);

      expect(result).toEqual([]);
    });

    test('handles undefined branch (uses empty string fallback)', async () => {
      repository.branch = undefined;
      fetchAPIMock.mockImplementation(async () => toResponse([]));

      await fetchFileCommits(['file.md']);

      expect(fetchAPIMock).toHaveBeenCalledWith(
        '/repos/test-owner/test-repo/commits?sha=&path=file.md&limit=100&page=1',
        { responseType: 'raw' },
      );

      repository.branch = 'main';
    });

    test('reads the history of a workflow branch from the given commit', async () => {
      fetchAPIMock.mockResolvedValueOnce(toResponse([]));

      await fetchFileCommits(['content/post.md'], { sha: 'head1', branch: 'cms/a' });

      expect(fetchAPIMock.mock.calls[0][0]).toContain('/commits?sha=head1&');
    });
  });
});
