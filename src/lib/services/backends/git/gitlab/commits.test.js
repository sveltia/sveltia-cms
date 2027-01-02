import { encodeBase64 } from '@sveltia/utils/file';
import { sleep } from '@sveltia/utils/misc';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { changeSet } from '$lib/services/backends/branch-selection';
import { saveProgress } from '$lib/services/backends/commit-progress';
import {
  _resetAvatarURLCache,
  _resetLandedPaths,
  buildCommitActions,
  commitChanges,
  fetchFileCommits,
  fetchMatchingFiles,
  findLandedCommit,
  LANDED_COMMIT_RECHECK_INTERVAL,
} from '$lib/services/backends/git/gitlab/commits';
import { repository } from '$lib/services/backends/git/gitlab/repository';
import { fetchAPI, fetchGraphQL } from '$lib/services/backends/git/shared/api';
import { fetchAPIOrUndefined } from '$lib/services/backends/git/shared/api-optional';
import {
  encodeAdditions,
  SPLIT_COMMIT_COOLDOWN,
} from '$lib/services/backends/git/shared/commit-split';
import {
  createCommitMessage,
  signOffCommitMessage,
} from '$lib/services/backends/git/shared/commits';
import { repositoryHead } from '$lib/services/backends/git/shared/head';
import { unbornSetBranch } from '$lib/services/backends/git/shared/working-repository';
import { getGitHash } from '$lib/services/utils/file';
import { FILE_READ_CONCURRENCY } from '$lib/services/utils/scheduling';
import { getChangeSetBranchName } from '$lib/services/workflow/branch';
import { parseForkBranchName } from '$lib/services/workflow/forks';
import { forkedRepository, openAuthoring } from '$lib/services/workflow/open-authoring';
import { createConcurrencyProbe } from '$lib/test/concurrency';

// Mock dependencies
vi.mock('@sveltia/i18n', async () =>
  (await import('$lib/test/i18n')).createI18nMock({ locale: 'en', exports: { dictionary: {} } }),
);
vi.mock('$lib/services/backends/git/gitlab/fork', () => ({
  /**
   * Resolve the project a workflow branch lives in, as the real module does.
   * @param {string} branch Branch name.
   * @returns {any} Project and branch.
   */
  getBranchRepository: (branch) =>
    parseForkBranchName(branch) ?? {
      ...(forkedRepository.current ?? { owner: 'test-owner', repo: 'test-repo' }),
      branch,
    },
  projectIds: { base: 42 },
}));
vi.mock('$lib/services/backends/git/gitlab/repository', async (importOriginal) => {
  const mockRepository = { repo: 'test-repo', branch: 'main', owner: 'test-owner' };

  return {
    // The real module, so the last commit is fetched with its `fetchLastCommit()`
    .../** @type {any} */ (await importOriginal()),
    repository: mockRepository,
    /**
     * Get the project ID the same way the real module does.
     * @param {any} [repoPath] Project to address. Default: the configured project.
     * @returns {string} URL-encoded project path.
     */
    getProjectId: ({ owner, repo } = mockRepository) => encodeURIComponent(`${owner}/${repo}`),
    /**
     * Get the branch path the same way the real module does.
     * @param {string} branch Branch name.
     * @param {any} [repoPath] Project holding the branch. Default: the configured project.
     * @returns {string} Path.
     */
    getBranchPath: (branch, { owner, repo } = mockRepository) =>
      `/projects/${encodeURIComponent(`${owner}/${repo}`)}/repository/branches/${branch}`,
    /**
     * Fetch the branch’s commit the same way the real module does.
     * @param {string} branch Branch name.
     * @param {any} [repoPath] Project holding the branch. Default: the configured project.
     * @returns {Promise<any>} Commit.
     */
    fetchProjectBranchCommit: async (branch, { owner, repo } = mockRepository) => {
      const { fetchAPIOrUndefined: fetchOptional } =
        await import('$lib/services/backends/git/shared/api-optional');

      return /** @type {any} */ (
        await fetchOptional(
          `/projects/${encodeURIComponent(`${owner}/${repo}`)}/repository/branches/${branch}`,
        )
      )?.commit;
    },
    /**
     * Fetch the branch head the same way the real module does.
     * @param {string} branch Branch name.
     * @param {any} [repoPath] Project holding the branch. Default: the configured project.
     * @returns {Promise<string | undefined>} Commit SHA.
     */
    fetchProjectBranchHead: async (branch, repoPath) => {
      const { fetchProjectBranchCommit } =
        await import('$lib/services/backends/git/gitlab/repository');

      return (await fetchProjectBranchCommit(branch, repoPath))?.id;
    },
  };
});
vi.mock('$lib/services/workflow/open-authoring', () => ({
  forkedRepository: { current: undefined },
  openAuthoring: { current: false },
  getForkURL: vi.fn(() => ''),
}));
vi.mock('$lib/services/backends/git/shared/api');
vi.mock('$lib/services/backends/git/shared/api-optional');
vi.mock('$lib/services/backends/git/shared/commits', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  createCommitMessage: vi.fn(),
  signOffCommitMessage: vi.fn((message) => message),
}));
vi.mock('$lib/services/backends/git/shared/head', () => ({
  repositoryHead: { current: '' },
}));
vi.mock('$lib/services/utils/file', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  getGitHash: vi.fn(),
}));
vi.mock('@sveltia/utils/file', () => ({
  encodeBase64: vi.fn().mockResolvedValue('base64encodedcontent=='),
}));
vi.mock('@sveltia/utils/misc', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  sleep: vi.fn().mockResolvedValue(undefined),
}));

describe('GitLab commits service', () => {
  beforeEach(() => {
    forkedRepository.current = undefined;
    /** @type {any} */ (openAuthoring).current = false;
    vi.clearAllMocks();
    _resetAvatarURLCache();
    repositoryHead.current = '';
  });

  describe('commitChanges', () => {
    /**
     * Create minimal change and option objects for the `start_branch` tests.
     * @returns {any[]} Changes and options.
     */
    const createStartBranchArgs = () => [
      /** @type {any} */ ([{ action: 'create', path: 'test.md', data: 'x' }]),
      /** @type {any} */ ({ commitType: 'create', branch: 'cms/posts/hello', startBranch: 'main' }),
    ];

    describe('Open Authoring', () => {
      /**
       * Pretend the signed-in user is contributing through the given fork.
       * @param {any} fork Fork, or `undefined` to sign in as a maintainer.
       */
      const signInAs = (fork) => {
        forkedRepository.current = fork;
        /** @type {any} */ (openAuthoring).current = !!fork;
      };

      test('refuses to commit straight to the configured branch', async () => {
        signInAs({ owner: 'contributor', repo: 'test-repo' });

        const changes = /** @type {any} */ ([{ action: 'create', path: 'test.md', data: 'x' }]);

        await expect(
          commitChanges(changes, /** @type {any} */ ({ commitType: 'create' })),
        ).rejects.toThrow('Cannot commit directly to the configured repository');

        expect(fetchAPI).not.toHaveBeenCalled();
      });

      test('commits to the fork, branching off the configured project', async () => {
        signInAs({ owner: 'contributor', repo: 'test-repo' });

        const [changes, options] = createStartBranchArgs();

        vi.mocked(createCommitMessage).mockReturnValue('Create new post');
        vi.mocked(fetchAPI).mockResolvedValue({ id: 'c1', committed_date: '2023-01-01T12:00:00Z' });
        vi.mocked(getGitHash).mockResolvedValue('file123');

        await commitChanges(changes, options);

        expect(fetchAPI).toHaveBeenCalledWith(
          '/projects/contributor%2Ftest-repo/repository/commits',
          expect.objectContaining({
            body: expect.objectContaining({
              branch: 'cms/posts/hello',
              start_branch: 'main',
              // The branch starts from the configured project rather than the fork’s copy of it,
              // named by its ID: an encoded path in the body would name no project
              start_project: 42,
            }),
          }),
        );
      });

      test('leaves the start project out for a maintainer', async () => {
        signInAs(undefined);

        const [changes, options] = createStartBranchArgs();

        vi.mocked(createCommitMessage).mockReturnValue('Create new post');
        vi.mocked(fetchAPI).mockResolvedValue({ id: 'c1', committed_date: '2023-01-01T12:00:00Z' });
        vi.mocked(getGitHash).mockResolvedValue('file123');

        await commitChanges(changes, options);

        expect(fetchAPI).toHaveBeenCalledWith(
          '/projects/test-owner%2Ftest-repo/repository/commits',
          expect.objectContaining({
            body: expect.not.objectContaining({ start_project: expect.anything() }),
          }),
        );
      });

      test('commits to a contributor’s branch in their fork, for a maintainer', async () => {
        signInAs(undefined);
        vi.mocked(createCommitMessage).mockReturnValue('Update post');
        vi.mocked(fetchAPI).mockResolvedValue({ id: 'c1', committed_date: '2023-01-01T12:00:00Z' });
        vi.mocked(getGitHash).mockResolvedValue('file123');

        await commitChanges(
          /** @type {any} */ ([{ action: 'update', path: 'test.md', data: 'x' }]),
          /** @type {any} */ ({
            commitType: 'update',
            branch: 'acme/docs/website:cms/acme/docs/website/posts/hello',
            headOid: 'head1',
          }),
        );

        expect(fetchAPI).toHaveBeenCalledWith(
          '/projects/acme%2Fdocs%2Fwebsite/repository/commits',
          expect.objectContaining({
            body: expect.objectContaining({ branch: 'cms/acme/docs/website/posts/hello' }),
          }),
        );
      });

      test('sends the signed-off commit message', async () => {
        signInAs(undefined);

        const [changes, options] = createStartBranchArgs();
        const signedOff = 'Create new post\n\nSigned-off-by: Test User <test@example.com>';

        vi.mocked(createCommitMessage).mockReturnValue('Create new post');
        vi.mocked(signOffCommitMessage).mockReturnValueOnce(signedOff);
        vi.mocked(fetchAPI).mockResolvedValue({ id: 'c1', committed_date: '2023-01-01T12:00:00Z' });
        vi.mocked(getGitHash).mockResolvedValue('file123');

        await commitChanges(changes, options);

        expect(signOffCommitMessage).toHaveBeenCalledWith('Create new post');
        expect(fetchAPI).toHaveBeenCalledWith(
          '/projects/test-owner%2Ftest-repo/repository/commits',
          expect.objectContaining({
            body: expect.objectContaining({ commit_message: signedOff }),
          }),
        );
      });
    });

    test('names the person as the author with Sveltia CMS Additions', async () => {
      const { user } = await import('$lib/services/user/account.svelte');

      user.account = /** @type {any} */ ({
        commitAuthor: { mode: 'user', name: 'Ada', email: 'ada@users.noreply.example' },
      });
      vi.mocked(createCommitMessage).mockReturnValue('Create new post');
      vi.mocked(fetchAPI).mockResolvedValue({ id: 'c1', committed_date: '2023-01-01T12:00:00Z' });
      vi.mocked(getGitHash).mockResolvedValue('file123');

      try {
        await commitChanges(
          /** @type {any} */ ([{ action: 'create', path: 'a.md', data: 'A' }]),
          /** @type {any} */ ({ commitType: 'create', collection: { name: 'posts' } }),
        );
      } finally {
        user.account = undefined;
      }

      expect(fetchAPI).toHaveBeenCalledWith(
        '/projects/test-owner%2Ftest-repo/repository/commits',
        expect.objectContaining({
          body: expect.objectContaining({
            author_name: 'Ada',
            author_email: 'ada@users.noreply.example',
          }),
        }),
      );
    });

    test('creates the branch along with the commit when a start branch is given', async () => {
      const [changes, options] = createStartBranchArgs();

      vi.mocked(createCommitMessage).mockReturnValue('Create new post');
      vi.mocked(fetchAPI).mockResolvedValue({ id: 'c1', committed_date: '2023-01-01T12:00:00Z' });
      vi.mocked(getGitHash).mockResolvedValue('file123');

      const result = await commitChanges(changes, options);

      expect(fetchAPI).toHaveBeenCalledTimes(1);

      expect(fetchAPI).toHaveBeenCalledWith(
        '/projects/test-owner%2Ftest-repo/repository/commits',
        expect.objectContaining({
          body: expect.objectContaining({ branch: 'cms/posts/hello', start_branch: 'main' }),
        }),
      );

      expect(result.sha).toBe('c1');
    });

    test('rethrows a rejected start branch, which is the caller’s to sort out', async () => {
      const [changes, options] = createStartBranchArgs();

      vi.mocked(createCommitMessage).mockReturnValue('Create new post');
      // GitLab rejects `start_branch` outright once the branch is there. Only the Editorial
      // Workflow service can tell whether the branch is a leftover or someone’s work in progress
      vi.mocked(fetchAPI).mockRejectedValue(
        new Error('A branch called “cms/posts/hello” already exists', { cause: { status: 400 } }),
      );

      await expect(commitChanges(changes, options)).rejects.toThrow('already exists');
      expect(fetchAPI).toHaveBeenCalledTimes(1);
    });

    test('rethrows a failure when no start branch was requested', async () => {
      const changes = /** @type {any} */ ([{ action: 'create', path: 'test.md', data: 'x' }]);
      const options = /** @type {any} */ ({ commitType: 'create', branch: 'cms/posts/hello' });

      vi.mocked(createCommitMessage).mockReturnValue('Create new post');
      vi.mocked(fetchAPI).mockRejectedValue(new Error('Bad Request', { cause: { status: 400 } }));

      await expect(commitChanges(changes, options)).rejects.toThrow('Bad Request');
      expect(fetchAPI).toHaveBeenCalledTimes(1);
    });

    test('commits text files successfully', async () => {
      const changes = /** @type {any} */ ([
        {
          action: 'create',
          path: 'test.md',
          data: 'Test content',
        },
      ]);

      const options = /** @type {any} */ ({
        commitType: 'create',
        collection: { name: 'posts' },
      });

      const mockCommitResponse = {
        id: 'commit123',
        committed_date: '2023-01-01T12:00:00Z',
      };

      vi.mocked(createCommitMessage).mockReturnValue('Create new post');
      vi.mocked(fetchAPI).mockResolvedValue(mockCommitResponse);
      vi.mocked(getGitHash).mockResolvedValue('file123');

      const result = await commitChanges(changes, options);

      expect(fetchAPI).toHaveBeenCalledWith('/projects/test-owner%2Ftest-repo/repository/commits', {
        method: 'POST',
        body: {
          branch: 'main',
          commit_message: 'Create new post',
          actions: [
            {
              action: 'create',
              content: 'Test content',
              encoding: 'text',
              file_path: 'test.md',
              previous_path: undefined,
            },
          ],
        },
        retryable: true,
      });

      expect(result).toEqual({
        sha: 'commit123',
        date: new Date('2023-01-01T12:00:00Z'),
        files: {
          'test.md': { sha: 'file123' },
        },
      });
    });

    test('commits binary files successfully', async () => {
      const mockBinaryData = new Uint8Array([1, 2, 3, 4]);

      const changes = /** @type {any} */ ([
        {
          action: 'create',
          path: 'image.png',
          data: mockBinaryData,
        },
      ]);

      const options = /** @type {any} */ ({
        commitType: 'uploadMedia',
        collection: { name: 'uploads' },
      });

      const mockCommitResponse = {
        id: 'commit456',
        committed_date: '2023-01-01T13:00:00Z',
      };

      vi.mocked(createCommitMessage).mockReturnValue('Upload image');
      vi.mocked(fetchAPI).mockResolvedValue(mockCommitResponse);
      vi.mocked(getGitHash).mockResolvedValue('image456');

      // Mock base64 encoding
      const mockEncodeBase64 = vi.fn().mockResolvedValue('AQIDBA==');

      vi.doMock('@sveltia/utils/file', () => ({
        encodeBase64: mockEncodeBase64,
      }));

      const result = await commitChanges(changes, options);

      expect(result).toEqual({
        sha: 'commit456',
        date: new Date('2023-01-01T13:00:00Z'),
        files: {
          'image.png': { sha: 'image456' },
        },
      });
    });

    test('handles update actions with previous_path', async () => {
      const changes = /** @type {any} */ ([
        {
          action: 'move',
          path: 'new-file.md',
          previousPath: 'old-file.md',
          data: 'Updated content',
        },
      ]);

      const options = /** @type {any} */ ({
        commitType: 'update',
        collection: { name: 'posts' },
      });

      const mockCommitResponse = {
        id: 'commit789',
        committed_date: '2023-01-01T14:00:00Z',
      };

      vi.mocked(createCommitMessage).mockReturnValue('Move file');
      vi.mocked(fetchAPI).mockResolvedValue(mockCommitResponse);
      vi.mocked(getGitHash).mockResolvedValue('moved123');

      const result = await commitChanges(changes, options);

      expect(fetchAPI).toHaveBeenCalledWith(
        '/projects/test-owner%2Ftest-repo/repository/commits',
        expect.objectContaining({
          body: expect.objectContaining({
            actions: [
              expect.objectContaining({
                action: 'move',
                previous_path: 'old-file.md',
                file_path: 'new-file.md',
              }),
            ],
          }),
        }),
      );

      expect(result.files).toEqual({
        'new-file.md': { sha: 'moved123' },
      });
    });

    test('deletes and creates a replaced binary file, and moves one without content, to keep it in LFS', async () => {
      repositoryHead.current = 'loaded-head-sha';

      const changes = /** @type {any} */ ([
        { action: 'update', path: 'images/a.jpg', data: new Blob(['a']) },
        {
          action: 'move',
          path: 'images/c.jpg',
          previousPath: 'images/b.jpg',
          data: new Blob(['b']),
        },
        { action: 'update', path: 'posts/d.md', data: 'text' },
      ]);

      vi.mocked(createCommitMessage).mockReturnValue('Update');
      vi.mocked(fetchAPI).mockResolvedValue({ id: 'c1', committed_date: '2023-01-01' });
      vi.mocked(getGitHash).mockResolvedValue('file123');

      const result = await commitChanges(changes, /** @type {any} */ ({ commitType: 'update' }));
      const { body } = /** @type {any} */ (vi.mocked(fetchAPI).mock.calls[0][1]);

      // The moved image keeps its content, which GitLab takes from the existing blob, so the
      // move has none, and it goes last, after the entries
      expect(body.actions).toEqual([
        { action: 'delete', file_path: 'images/a.jpg', last_commit_id: 'loaded-head-sha' },
        {
          action: 'create',
          content: 'base64encodedcontent==',
          encoding: 'base64',
          file_path: 'images/a.jpg',
        },
        {
          action: 'update',
          content: 'text',
          encoding: 'text',
          file_path: 'posts/d.md',
          last_commit_id: 'loaded-head-sha',
        },
        {
          action: 'move',
          file_path: 'images/c.jpg',
          previous_path: 'images/b.jpg',
          last_commit_id: 'loaded-head-sha',
        },
      ]);
      expect(Object.keys(result.files)).toEqual(['images/a.jpg', 'images/c.jpg', 'posts/d.md']);
    });

    test('moves a binary file given without data, which keeps its blob SHA', async () => {
      repositoryHead.current = 'loaded-head-sha';
      vi.mocked(createCommitMessage).mockReturnValue('Move');
      vi.mocked(fetchAPI).mockResolvedValue({ id: 'c1', committed_date: '2023-01-01' });

      const result = await commitChanges(
        /** @type {any} */ ([
          {
            action: 'move',
            path: 'images/c.jpg',
            previousPath: 'images/b.jpg',
            previousSha: 'b-sha',
          },
          // A move without a known SHA has nothing to report
          { action: 'move', path: 'images/e.jpg', previousPath: 'images/d.jpg' },
        ]),
        /** @type {any} */ ({ commitType: 'uploadMedia' }),
      );

      const { body } = /** @type {any} */ (vi.mocked(fetchAPI).mock.calls[0][1]);

      expect(body.actions).toEqual([
        {
          action: 'move',
          file_path: 'images/c.jpg',
          previous_path: 'images/b.jpg',
          last_commit_id: 'loaded-head-sha',
        },
        {
          action: 'move',
          file_path: 'images/e.jpg',
          previous_path: 'images/d.jpg',
          last_commit_id: 'loaded-head-sha',
        },
      ]);
      // Nothing is read or hashed
      expect(encodeBase64).not.toHaveBeenCalled();
      expect(getGitHash).not.toHaveBeenCalled();
      expect(result.files).toEqual({ 'images/c.jpg': { sha: 'b-sha' } });
    });

    test('handles delete actions without data', async () => {
      const changes = /** @type {any} */ ([
        {
          action: 'delete',
          path: 'to-delete.md',
        },
      ]);

      const options = /** @type {any} */ ({
        commitType: 'delete',
        collection: { name: 'posts' },
      });

      const mockCommitResponse = {
        id: 'commit999',
        committed_date: '2023-01-01T15:00:00Z',
      };

      vi.mocked(createCommitMessage).mockReturnValue('Delete file');
      vi.mocked(fetchAPI).mockResolvedValue(mockCommitResponse);

      const result = await commitChanges(changes, options);

      expect(fetchAPI).toHaveBeenCalledWith(
        '/projects/test-owner%2Ftest-repo/repository/commits',
        expect.objectContaining({
          body: expect.objectContaining({
            actions: [{ action: 'delete', file_path: 'to-delete.md' }],
          }),
        }),
      );

      expect(result.files).toEqual({});
    });

    test('moves a file without content when the change carries none', async () => {
      // A nested collection moves an entry’s files without rewriting them
      vi.mocked(createCommitMessage).mockReturnValue('Move');
      vi.mocked(fetchAPI).mockResolvedValue({ id: 'c1', committed_date: '2023-01-01' });

      await commitChanges(
        /** @type {any} */ ([{ action: 'move', path: 'b/index.md', previousPath: 'a/index.md' }]),
        /** @type {any} */ ({ commitType: 'update' }),
      );

      const { body } = /** @type {any} */ (vi.mocked(fetchAPI).mock.calls[0][1]);

      expect(body.actions).toEqual([
        { action: 'move', file_path: 'b/index.md', previous_path: 'a/index.md' },
      ]);
    });

    describe('guard against a concurrent push', () => {
      const changes = /** @type {any} */ ([
        { action: 'create', path: 'new.md', data: 'x' },
        { action: 'update', path: 'updated.md', data: 'x' },
        { action: 'move', path: 'moved.md', previousPath: 'old.md', data: 'x' },
        { action: 'delete', path: 'deleted.md' },
      ]);

      /**
       * Mock the response of the last commit lookup.
       * @param {string} sha Commit SHA.
       * @returns {any} Response.
       */
      const lastCommitResponse = (sha) => ({
        project: { repository: { tree: { lastCommit: { sha, message: '' } } } },
      });

      const changedFileError = new Error('Server responded with an error', {
        cause: { status: 400, message: 'The file has changed since you started editing it' },
      });

      beforeEach(() => {
        repositoryHead.current = 'loaded-head-sha';
        vi.mocked(createCommitMessage).mockReturnValue('Update');
        vi.mocked(getGitHash).mockResolvedValue('file123');
      });

      test('sends the loaded head as the last commit of each existing file', async () => {
        vi.mocked(fetchAPI).mockResolvedValue({ id: 'c1', committed_date: '2023-01-01' });

        await commitChanges(changes, /** @type {any} */ ({ commitType: 'update' }));

        const { body } = /** @type {any} */ (vi.mocked(fetchAPI).mock.calls[0][1]);

        expect(body.actions.map((/** @type {any} */ a) => a.last_commit_id)).toEqual([
          undefined,
          'loaded-head-sha',
          'loaded-head-sha',
          'loaded-head-sha',
        ]);
        expect(body.actions[0]).not.toHaveProperty('last_commit_id');
      });

      test('reports the parent the commit has been made on top of', async () => {
        vi.mocked(fetchAPI).mockResolvedValue({
          id: 'c1',
          committed_date: '2023-01-01',
          parent_ids: ['colleague-sha'],
        });

        const result = await commitChanges(changes, /** @type {any} */ ({ commitType: 'update' }));

        // Someone else’s commit to another file doesn’t stop this one, which lands on top of it
        expect(result.parentSha).toBe('colleague-sha');
      });

      test('sends no last commit to a workflow branch', async () => {
        vi.mocked(fetchAPI).mockResolvedValue({ id: 'c1', committed_date: '2023-01-01' });

        await commitChanges(
          changes,
          /** @type {any} */ ({ commitType: 'update', branch: 'cms/posts/a' }),
        );

        const { body } = /** @type {any} */ (vi.mocked(fetchAPI).mock.calls[0][1]);

        body.actions.forEach((/** @type {any} */ a) => {
          expect(a).not.toHaveProperty('last_commit_id');
        });
      });

      test('sends the merge request head as the last commit to a workflow branch', async () => {
        vi.mocked(fetchAPI).mockResolvedValue({ id: 'c1', committed_date: '2023-01-01' });

        await commitChanges(
          changes,
          /** @type {any} */ ({ commitType: 'update', branch: 'cms/posts/a', headOid: 'mr-head' }),
        );

        const { body } = /** @type {any} */ (vi.mocked(fetchAPI).mock.calls[0][1]);

        expect(body.branch).toBe('cms/posts/a');
        expect(body.actions.map((/** @type {any} */ a) => a.last_commit_id)).toEqual([
          undefined,
          'mr-head',
          'mr-head',
          'mr-head',
        ]);
      });

      test('leaves a refused workflow commit to the workflow service', async () => {
        vi.mocked(fetchAPI).mockRejectedValue(changedFileError);

        await expect(
          commitChanges(
            changes,
            /** @type {any} */ ({
              commitType: 'update',
              branch: 'cms/posts/a',
              headOid: 'mr-head',
            }),
          ),
        ).rejects.toBe(changedFileError);
        expect(fetchGraphQL).not.toHaveBeenCalled();
      });

      test('sends no last commit before the site data is loaded', async () => {
        repositoryHead.current = '';
        vi.mocked(fetchAPI).mockResolvedValue({ id: 'c1', committed_date: '2023-01-01' });

        await commitChanges(changes, /** @type {any} */ ({ commitType: 'update' }));

        const { body } = /** @type {any} */ (vi.mocked(fetchAPI).mock.calls[0][1]);

        body.actions.forEach((/** @type {any} */ a) => {
          expect(a).not.toHaveProperty('last_commit_id');
        });
      });

      test('reports a commit refused because the branch has moved', async () => {
        vi.mocked(fetchAPI).mockRejectedValue(changedFileError);
        // The check for a commit that landed finds the branch on a colleague’s commit, which
        // doesn’t have the files, and the head isn’t looked up again
        vi.mocked(fetchAPIOrUndefined).mockResolvedValue({ commit: { id: 'someone-elses-sha' } });
        vi.mocked(fetchGraphQL).mockResolvedValue({
          project: { repository: { blobs: { nodes: [] } } },
        });

        await expect(
          commitChanges(changes, /** @type {any} */ ({ commitType: 'update' })),
        ).rejects.toThrow('The branch has moved since the site data was loaded.');
        expect(fetchAPIOrUndefined).toHaveBeenCalledOnce();
        expect(vi.mocked(fetchGraphQL).mock.calls[0][0]).toContain('blobs(');
        expect(fetchGraphQL).toHaveBeenCalledOnce();
      });

      test('passes the failure on when the head is where it was expected', async () => {
        vi.mocked(fetchAPI).mockRejectedValue(changedFileError);
        vi.mocked(fetchAPIOrUndefined).mockResolvedValue({ commit: { id: 'loaded-head-sha' } });

        await expect(
          commitChanges(changes, /** @type {any} */ ({ commitType: 'update' })),
        ).rejects.toBe(changedFileError);
      });

      test('passes the failure on when the branch is gone', async () => {
        vi.mocked(fetchAPI).mockRejectedValue(changedFileError);
        vi.mocked(fetchAPIOrUndefined).mockResolvedValue(undefined);

        await expect(
          commitChanges(changes, /** @type {any} */ ({ commitType: 'update' })),
        ).rejects.toBe(changedFileError);
        expect(fetchGraphQL).not.toHaveBeenCalled();
      });

      test('passes the failure on when the head can’t be looked up afterwards', async () => {
        vi.mocked(fetchAPI).mockRejectedValue(changedFileError);
        vi.mocked(fetchAPIOrUndefined).mockRejectedValue(new Error('Failed to send the request'));
        vi.mocked(fetchGraphQL).mockRejectedValue(new Error('Failed to send the request'));

        await expect(
          commitChanges(changes, /** @type {any} */ ({ commitType: 'update' })),
        ).rejects.toBe(changedFileError);
      });

      test('looks the head up once more when the check for a landed commit couldn’t', async () => {
        vi.mocked(fetchAPI).mockRejectedValue(changedFileError);
        vi.mocked(fetchAPIOrUndefined).mockRejectedValue(new Error('Failed to send the request'));
        vi.mocked(fetchGraphQL).mockResolvedValue(lastCommitResponse('someone-elses-sha'));

        await expect(
          commitChanges(changes, /** @type {any} */ ({ commitType: 'update' })),
        ).rejects.toThrow('The branch has moved since the site data was loaded.');
      });

      test('passes any other failure on without a head lookup', async () => {
        const serverError = new Error('Server responded with an error', { cause: { status: 500 } });

        vi.mocked(fetchAPI).mockRejectedValue(serverError);

        await expect(
          commitChanges(changes, /** @type {any} */ ({ commitType: 'update' })),
        ).rejects.toBe(serverError);
        expect(fetchGraphQL).not.toHaveBeenCalled();
      });
    });
  });

  describe('commitChanges with a large changeset', () => {
    const MB = 1024 * 1024;
    /**
     * Make an image change whose Base64-encoded contents are of the given size, which the commits
     * are planned with.
     * @param {string} path File path.
     * @param {number} size Encoded size in bytes.
     * @returns {any} Change.
     */
    const image = (path, size) => ({ action: 'create', path, data: { size: (size * 3) / 4 } });

    /**
     * Get the bodies of the commit requests made.
     * @returns {any[]} Request bodies.
     */
    const getBodies = () =>
      vi.mocked(fetchAPI).mock.calls.map(([, init]) => /** @type {any} */ (init).body);

    /**
     * Get the actions of each commit request made, as action and path pairs.
     * @returns {string[][][]} Actions.
     */
    const getActions = () =>
      getBodies().map(({ actions }) =>
        actions.map((/** @type {any} */ { action, file_path: path }) => [action, path]),
      );

    /**
     * Answer each commit request with a new commit on top of the previous one.
     * @param {Record<number, string>} [parents] Parent of the commit at the given index, if it’s
     * not the previous commit.
     */
    const mockCommits = (parents = {}) => {
      let index = 0;

      vi.mocked(fetchAPI).mockImplementation(async () => {
        index += 1;

        return {
          id: `c${index}`,
          committed_date: '2026-11-01T12:00:00Z',
          parent_ids: [parents[index] ?? (index === 1 ? 'head0' : `c${index - 1}`)],
        };
      });
    };

    const uploadFailure = new Error('Failed to send the request');

    const deadlineExceeded = new Error('Server responded with an error', {
      cause: { status: 400, message: '4:Deadline Exceeded.' },
    });

    const rateLimited = new Error('Server responded with an error', {
      cause: { status: 429, message: 'Too Many Requests' },
    });

    /**
     * Answer the GraphQL queries: the blobs on a commit with the given ones, and the last commit
     * with the given branch head.
     * @param {object} args Arguments.
     * @param {Record<string, any>[]} [args.blobs] Blobs.
     * @param {string} [args.head] Branch head.
     */
    const mockGraphQL = ({ blobs = [], head = 'head0' }) => {
      vi.mocked(fetchGraphQL).mockImplementation(async (query) =>
        query.includes('blobs(')
          ? { project: { repository: { blobs: { nodes: blobs } } } }
          : { project: { repository: { tree: { lastCommit: { sha: head, message: '' } } } } },
      );
    };

    beforeEach(() => {
      // The encoded size follows the file size, so the commits can be sized
      vi.mocked(encodeBase64).mockImplementation(async (blob) =>
        'x'.repeat(/** @type {any} */ (blob).size),
      );
      vi.mocked(createCommitMessage).mockReturnValue('Create gallery');
      vi.mocked(getGitHash).mockResolvedValue('hash');
      repositoryHead.current = 'head0';
      _resetLandedPaths();
    });

    test('splits the changes into several commits, with the entry and deletions last', async () => {
      mockCommits();

      const result = await commitChanges(
        /** @type {any} */ ([
          { action: 'update', path: 'gallery/x/index.md', data: '+++\n+++' },
          image('gallery/x/001.jpg', 40 * MB),
          image('gallery/x/002.jpg', 40 * MB),
          { action: 'delete', path: 'gallery/x/old.jpg' },
        ]),
        /** @type {any} */ ({ commitType: 'update' }),
      );

      // Two images don’t fit in a single commit
      expect(getActions()).toEqual([
        [['create', 'gallery/x/001.jpg']],
        [
          ['create', 'gallery/x/002.jpg'],
          ['update', 'gallery/x/index.md'],
          ['delete', 'gallery/x/old.jpg'],
        ],
      ]);
      // The files are checked against the head the site data was loaded at, not the previous
      // commit, which would be on top of a colleague’s change made in the meantime
      expect(getBodies()[1].actions[1].last_commit_id).toBe('head0');
      expect(getBodies()[1].actions[2].last_commit_id).toBe('head0');
      expect(result.sha).toBe('c2');
      expect(result.parentSha).toBe('head0');
      expect(Object.keys(result.files)).toHaveLength(3);
      expect(saveProgress.current).toBeUndefined();
    });

    test('reports a colleague’s commit that came in between two commits', async () => {
      mockCommits({ 2: 'colleague' });

      const result = await commitChanges(
        /** @type {any} */ ([image('a.jpg', 40 * MB), image('b.jpg', 40 * MB)]),
        /** @type {any} */ ({ commitType: 'uploadMedia' }),
      );

      expect(result.parentSha).toBe('colleague');
    });

    test('only creates the branch with the first commit', async () => {
      mockCommits();

      await commitChanges(
        /** @type {any} */ ([image('a.jpg', 40 * MB), image('b.jpg', 40 * MB)]),
        /** @type {any} */ ({ commitType: 'create', branch: 'cms/x', startBranch: 'main' }),
      );

      expect(getBodies().map(({ start_branch: startBranch }) => startBranch)).toEqual([
        'main',
        undefined,
      ]);
    });

    test('moves an image in the last commit, before a file created at the path it frees', async () => {
      mockCommits();

      await commitChanges(
        /** @type {any} */ ([
          { ...image('b.jpg', 40 * MB), action: 'move', previousPath: 'a.jpg' },
          image('c.jpg', 40 * MB),
          image('d.jpg', 40 * MB),
          image('a.jpg', 1),
        ]),
        /** @type {any} */ ({ commitType: 'update' }),
      );

      // The move takes no room, as the content isn’t sent again
      expect(getActions()).toEqual([
        [['create', 'c.jpg']],
        [
          ['create', 'd.jpg'],
          ['move', 'b.jpg'],
          ['create', 'a.jpg'],
        ],
      ]);
      expect(getBodies()[1].actions[1]).not.toHaveProperty('content');
    });

    test('encodes the files of each commit only when the commit is made', async () => {
      mockCommits();

      /** @type {string[]} */
      const events = [];

      vi.mocked(encodeBase64).mockImplementation(async (blob) => {
        events.push(`encode ${/** @type {any} */ (blob).name}`);

        return 'x';
      });
      vi.mocked(fetchAPI).mockImplementation(async (_path, init) => {
        events.push(`commit ${/** @type {any} */ (init).body.actions.length}`);

        return { id: `c${events.length}`, committed_date: '2026-11-01T12:00:00Z' };
      });

      await commitChanges(
        /** @type {any} */ ([
          { action: 'create', path: 'a.jpg', data: { name: 'a', size: 30 * MB } },
          { action: 'create', path: 'b.jpg', data: { name: 'b', size: 30 * MB } },
        ]),
        /** @type {any} */ ({ commitType: 'uploadMedia' }),
      );

      expect(events).toEqual(['encode a', 'commit 1', 'encode b', 'commit 1']);
    });

    test('commits a changeset of a usual size at once', async () => {
      mockCommits();

      await commitChanges(
        /** @type {any} */ ([
          { action: 'create', path: 'gallery/x/index.md', data: '+++\n+++' },
          image('gallery/x/001.jpg', 30 * MB),
          image('gallery/x/002.jpg', 30 * MB),
        ]),
        /** @type {any} */ ({ commitType: 'create' }),
      );

      expect(fetchAPI).toHaveBeenCalledOnce();
    });

    test('retries a commit that is too large with half of the files, and stays at that size', async () => {
      vi.mocked(fetchAPI)
        .mockRejectedValueOnce(uploadFailure)
        .mockResolvedValueOnce({ id: 'c1', committed_date: '2026-11-01T12:00:00Z' })
        .mockResolvedValueOnce({ id: 'c2', committed_date: '2026-11-01T12:00:00Z' })
        .mockResolvedValueOnce({ id: 'c3', committed_date: '2026-11-01T12:00:00Z' });
      // The failed commit hasn’t landed
      vi.mocked(fetchAPIOrUndefined).mockResolvedValue({ commit: { id: 'head0' } });

      const result = await commitChanges(
        /** @type {any} */ ([
          image('a.jpg', 20 * MB),
          image('b.jpg', 20 * MB),
          image('c.jpg', 20 * MB),
        ]),
        /** @type {any} */ ({ commitType: 'uploadMedia' }),
      );

      // The branch is looked up once, by the check for a commit that landed, and the head it found
      // tells the commit hasn’t landed
      expect(fetchAPIOrUndefined).toHaveBeenCalledExactlyOnceWith(
        '/projects/test-owner%2Ftest-repo/repository/branches/main',
      );
      // The instance takes 30 MB at most, so the following commits aren’t made any larger
      expect(getActions()).toEqual([
        [
          ['create', 'a.jpg'],
          ['create', 'b.jpg'],
          ['create', 'c.jpg'],
        ],
        [['create', 'a.jpg']],
        [['create', 'b.jpg']],
        [['create', 'c.jpg']],
      ]);
      expect(result.sha).toBe('c3');
    });

    test('retries the first commit on a workflow branch it was to create', async () => {
      vi.mocked(fetchAPI)
        .mockRejectedValueOnce(uploadFailure)
        .mockResolvedValue({ id: 'c1', committed_date: '2026-11-01T12:00:00Z' });
      // The branch doesn’t exist yet, so the commit hasn’t landed
      vi.mocked(fetchAPIOrUndefined).mockResolvedValue(undefined);

      await commitChanges(
        /** @type {any} */ ([image('a.jpg', 0.5 * MB), image('b.jpg', 0.5 * MB)]),
        /** @type {any} */ ({ commitType: 'create', branch: 'cms/x', startBranch: 'main' }),
      );

      expect(getActions()).toEqual([
        [
          ['create', 'a.jpg'],
          ['create', 'b.jpg'],
        ],
        [['create', 'a.jpg']],
        [['create', 'b.jpg']],
      ]);
      expect(getBodies().map(({ start_branch: startBranch }) => startBranch)).toEqual([
        'main',
        'main',
        undefined,
      ]);
    });

    test('gives up on a failed commit when the branch has moved or can’t be looked up', async () => {
      vi.mocked(fetchAPI).mockRejectedValue(uploadFailure);
      vi.mocked(fetchAPIOrUndefined).mockResolvedValue({ commit: { id: 'colleague' } });
      // The colleague’s commit doesn’t have the files
      mockGraphQL({});

      const changes = /** @type {any} */ ([image('a.jpg', 0.5 * MB), image('b.jpg', 0.5 * MB)]);
      const options = /** @type {any} */ ({ commitType: 'uploadMedia' });

      await expect(commitChanges(changes, options)).rejects.toThrow(uploadFailure);
      vi.mocked(fetchAPIOrUndefined).mockRejectedValue(new Error('offline'));
      await expect(commitChanges(changes, options)).rejects.toThrow(uploadFailure);
      expect(fetchAPI).toHaveBeenCalledTimes(2);
    });

    test('replaces the files that landed when a split save is retried', async () => {
      const changes = /** @type {any} */ ([
        { action: 'create', path: 'gallery/x/index.md', data: '+++\n+++' },
        image('gallery/x/001.jpg', 40 * MB),
        image('gallery/x/002.jpg', 40 * MB),
      ]);

      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({
          id: 'c1',
          committed_date: '2026-11-01T12:00:00Z',
          parent_ids: ['head0'],
        })
        .mockRejectedValueOnce(new Error('Server error', { cause: { status: 500 } }));

      await expect(
        commitChanges(changes, /** @type {any} */ ({ commitType: 'create' })),
      ).rejects.toThrow('Server error');
      // The known head moves on to the commit that landed, so the retry isn’t taken for a remote
      // change, which would save the images again under new names
      expect(repositoryHead.current).toBe('c1');

      vi.mocked(fetchAPI).mockReset();
      mockCommits();
      // The image has been edited since, so it has to be saved again
      mockGraphQL({ blobs: [{ path: 'gallery/x/001.jpg', oid: 'other' }] });
      await commitChanges(changes, /** @type {any} */ ({ commitType: 'create' }));

      expect(fetchGraphQL).toHaveBeenCalledWith(expect.stringContaining('lfsOid'), {
        fullPath: 'test-owner/test-repo',
        branch: 'c1',
        paths: ['gallery/x/001.jpg'],
      });
      // GitLab refuses to create a file that exists, and the file didn’t exist as of the head
      expect(getBodies()[0].actions.slice(0, 2)).toEqual([
        { action: 'delete', file_path: 'gallery/x/001.jpg' },
        expect.objectContaining({ action: 'create', file_path: 'gallery/x/001.jpg' }),
      ]);

      // Once the save has gone through, the files are created as usual
      vi.mocked(fetchAPI).mockReset();
      mockCommits();
      await commitChanges(changes, /** @type {any} */ ({ commitType: 'create' }));
      expect(getActions()[0]).toEqual([['create', 'gallery/x/001.jpg']]);
    });

    test('does not re-create a file already left by a failed save', async () => {
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({
          id: 'c1',
          committed_date: '2026-11-01T12:00:00Z',
          parent_ids: ['head0'],
        })
        .mockRejectedValueOnce(uploadFailure);
      // The first commit landed, so the branch has moved to it
      vi.mocked(fetchAPIOrUndefined).mockResolvedValue({ commit: { id: 'c1' } });
      mockGraphQL({ blobs: [{ path: 'gallery/x/001.jpg', oid: 'hash' }] });

      const changes = /** @type {any} */ ([
        image('gallery/x/001.jpg', 40 * MB),
        image('gallery/x/002.jpg', 40 * MB),
      ]);

      await expect(
        commitChanges(changes, /** @type {any} */ ({ commitType: 'uploadMedia' })),
      ).rejects.toThrow('Failed to send the request');
      expect(repositoryHead.current).toBe('c1');

      vi.mocked(fetchAPI).mockReset();
      mockCommits({ 1: 'c1' });

      const result = await commitChanges(
        changes,
        /** @type {any} */ ({ commitType: 'uploadMedia' }),
      );

      // Re-creating 001.jpg with the same content produces a commit with no tree diff. The file is
      // already present, so only 002.jpg still needs to be saved
      expect(getActions()).toEqual([[['create', 'gallery/x/002.jpg']]]);
      expect(Object.keys(result.files)).toEqual(['gallery/x/001.jpg', 'gallery/x/002.jpg']);
    });

    test('doesn’t make an empty commit when every file has landed already', async () => {
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({
          id: 'c1',
          committed_date: '2026-11-01T12:00:00Z',
          parent_ids: ['head0'],
        })
        .mockRejectedValueOnce(new Error('Server error', { cause: { status: 500 } }));

      await expect(
        commitChanges(
          /** @type {any} */ ([image('a.jpg', 40 * MB), image('b.jpg', 40 * MB)]),
          /** @type {any} */ ({ commitType: 'uploadMedia' }),
        ),
      ).rejects.toThrow('Server error');

      vi.mocked(fetchAPI)
        .mockReset()
        .mockResolvedValue({ id: 'c1', committed_date: '2026-11-01T12:00:00Z', parent_ids: ['x'] });
      mockGraphQL({ blobs: [{ path: 'a.jpg', oid: 'hash' }] });

      // The user has removed the image that failed before retrying
      const result = await commitChanges(
        /** @type {any} */ ([image('a.jpg', 40 * MB)]),
        /** @type {any} */ ({ commitType: 'uploadMedia' }),
      );

      expect(fetchAPI).toHaveBeenCalledExactlyOnceWith(
        '/projects/test-owner%2Ftest-repo/repository/commits/c1',
      );
      expect(result.sha).toBe('c1');
      expect(result.date).toEqual(new Date('2026-11-01T12:00:00Z'));
      expect(result.parentSha).toBeUndefined();
    });

    test('still creates a branch with a commit that has no changes', async () => {
      mockCommits();

      const result = await commitChanges(
        [],
        /** @type {any} */ ({ commitType: 'create', branch: 'cms/x', startBranch: 'main' }),
      );

      expect(getBodies()).toEqual([expect.objectContaining({ actions: [], start_branch: 'main' })]);
      expect(result.sha).toBe('c1');
    });

    test('saves the files that landed again when they can’t be checked', async () => {
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({
          id: 'c1',
          committed_date: '2026-11-01T12:00:00Z',
          parent_ids: ['head0'],
        })
        .mockRejectedValueOnce(new Error('Server error', { cause: { status: 500 } }));

      const changes = /** @type {any} */ ([image('a.jpg', 40 * MB), image('b.jpg', 40 * MB)]);

      await expect(
        commitChanges(changes, /** @type {any} */ ({ commitType: 'uploadMedia' })),
      ).rejects.toThrow('Server error');

      vi.mocked(fetchAPI).mockReset();
      mockCommits({ 1: 'c1' });
      vi.mocked(fetchGraphQL).mockRejectedValue(new Error('offline'));
      await commitChanges(changes, /** @type {any} */ ({ commitType: 'uploadMedia' }));

      expect(getActions()[0]).toEqual([
        ['delete', 'a.jpg'],
        ['create', 'a.jpg'],
      ]);
    });

    test('keeps the head when a commit landed on top of a colleague’s before a failure', async () => {
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({
          id: 'c1',
          committed_date: '2026-11-01T12:00:00Z',
          parent_ids: ['colleague'],
        })
        .mockRejectedValueOnce(new Error('Server error', { cause: { status: 400 } }));
      // The branch points at the commit that landed, which isn’t where the save started from
      vi.mocked(fetchGraphQL).mockResolvedValue({
        project: { repository: { tree: { lastCommit: { sha: 'c1', message: '' } } } },
      });

      await expect(
        commitChanges(
          /** @type {any} */ ([
            { action: 'update', path: 'gallery/x/index.md', data: '+++\n+++' },
            image('gallery/x/001.jpg', 40 * MB),
            image('gallery/x/002.jpg', 40 * MB),
          ]),
          /** @type {any} */ ({ commitType: 'update' }),
        ),
      ).rejects.toThrow('The branch has moved since the site data was loaded.');
      // Taking the commit as the head would mean the colleague’s commit is never fetched
      expect(repositoryHead.current).toBe('head0');
    });

    test('reconciles a deadline-exceeded commit that landed', async () => {
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({
          id: 'c1',
          committed_date: '2026-11-01T12:00:00Z',
          parent_ids: ['head0'],
        })
        .mockRejectedValueOnce(deadlineExceeded);
      // Gitaly is still making the commit when the branch is first looked up
      vi.mocked(fetchAPIOrUndefined)
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce({ commit: { id: 'c1' } })
        .mockResolvedValue({
          commit: { id: 'c2', committed_date: '2026-11-01T12:01:00Z', parent_ids: ['c1'] },
        });
      mockGraphQL({ blobs: [{ path: 'gallery/x/002.jpg', oid: 'hash', lfsOid: null }] });

      const result = await commitChanges(
        /** @type {any} */ ([
          image('gallery/x/001.jpg', 40 * MB),
          image('gallery/x/002.jpg', 40 * MB),
        ]),
        /** @type {any} */ ({ commitType: 'uploadMedia' }),
      );

      // The ambiguous outcome is reconciled, not reported as a colleague’s commit, and the landed
      // file is not sent again
      expect(result.sha).toBe('c2');
      expect(result.date).toEqual(new Date('2026-11-01T12:01:00Z'));
      expect(result.parentSha).toBe('head0');
      expect(getActions()).toEqual([
        [['create', 'gallery/x/001.jpg']],
        [['create', 'gallery/x/002.jpg']],
      ]);
      expect(fetchAPI).toHaveBeenCalledTimes(2);
      // A break after the first commit, then two more lookups of the branch
      expect(vi.mocked(sleep).mock.calls).toEqual([
        [SPLIT_COMMIT_COOLDOWN],
        [LANDED_COMMIT_RECHECK_INTERVAL],
        [LANDED_COMMIT_RECHECK_INTERVAL],
      ]);
      expect(fetchGraphQL).toHaveBeenCalledWith(expect.stringContaining('lfsOid'), {
        fullPath: 'test-owner/test-repo',
        branch: 'c2',
        paths: ['gallery/x/002.jpg'],
      });
    });

    test('goes on with the next commit after a deadline-exceeded commit that landed', async () => {
      vi.mocked(fetchAPI)
        .mockRejectedValueOnce(deadlineExceeded)
        .mockResolvedValueOnce({
          id: 'c2',
          committed_date: '2026-11-01T12:02:00Z',
          parent_ids: ['c1'],
        });
      vi.mocked(fetchAPIOrUndefined).mockResolvedValue({
        commit: { id: 'c1', committed_date: '2026-11-01T12:01:00Z', parent_ids: ['head0'] },
      });
      mockGraphQL({ blobs: [{ path: 'gallery/x/001.jpg', oid: 'hash' }] });

      const result = await commitChanges(
        /** @type {any} */ ([
          { action: 'update', path: 'gallery/x/index.md', data: '+++\n+++' },
          image('gallery/x/001.jpg', 40 * MB),
          image('gallery/x/002.jpg', 40 * MB),
        ]),
        /** @type {any} */ ({ commitType: 'update' }),
      );

      expect(getActions()).toEqual([
        [['create', 'gallery/x/001.jpg']],
        [
          ['create', 'gallery/x/002.jpg'],
          ['update', 'gallery/x/index.md'],
        ],
      ]);
      expect(result.sha).toBe('c2');
      expect(result.parentSha).toBe('head0');
      expect(sleep).toHaveBeenCalledExactlyOnceWith(SPLIT_COMMIT_COOLDOWN);
    });

    test('retries a deadline-exceeded commit that hasn’t landed three times before failing', async () => {
      vi.mocked(fetchAPI).mockRejectedValue(deadlineExceeded);
      vi.mocked(fetchAPIOrUndefined).mockResolvedValue({ commit: { id: 'head0' } });
      // Gitaly makes the commit after all once the branch has been checked for it
      mockGraphQL({ head: 'late' });

      await expect(
        commitChanges(
          /** @type {any} */ ([image('a.jpg', 0.5 * MB), image('b.jpg', 0.5 * MB)]),
          /** @type {any} */ ({ commitType: 'uploadMedia' }),
        ),
      ).rejects.toThrow(deadlineExceeded);
      // The commit isn’t halved, as the deadline isn’t about its size, but sent again as is
      expect(getActions()).toEqual([
        [
          ['create', 'a.jpg'],
          ['create', 'b.jpg'],
        ],
        [
          ['create', 'a.jpg'],
          ['create', 'b.jpg'],
        ],
        [
          ['create', 'a.jpg'],
          ['create', 'b.jpg'],
        ],
      ]);
      // The branch is checked four times after each failure, and once more before each retry
      expect(fetchAPIOrUndefined).toHaveBeenCalledTimes(14);
      expect(sleep).toHaveBeenCalledWith(2000);
      expect(sleep).toHaveBeenCalledWith(4000);
      expect(sleep).toHaveBeenCalledTimes(11);
      // The late commit isn’t taken for a colleague’s change
      expect(fetchGraphQL).not.toHaveBeenCalled();
      expect(repositoryHead.current).toBe('head0');
      expect(saveProgress.current).toBeUndefined();
    });

    test('takes a deadline-exceeded commit that landed during the wait before a retry', async () => {
      vi.mocked(fetchAPI).mockRejectedValueOnce(deadlineExceeded);
      // The branch hasn’t moved after the failure, but has by the time of the retry
      vi.mocked(fetchAPIOrUndefined)
        .mockResolvedValueOnce({ commit: { id: 'head0' } })
        .mockResolvedValueOnce({ commit: { id: 'head0' } })
        .mockResolvedValueOnce({ commit: { id: 'head0' } })
        .mockResolvedValueOnce({ commit: { id: 'head0' } })
        .mockResolvedValue({
          commit: { id: 'c1', committed_date: '2026-11-01T12:00:00Z', parent_ids: ['head0'] },
        });
      mockGraphQL({ blobs: [{ path: 'a.jpg', oid: 'hash' }] });

      const result = await commitChanges(
        /** @type {any} */ ([image('a.jpg', MB)]),
        /** @type {any} */ ({ commitType: 'uploadMedia' }),
      );

      // The commit isn’t sent again
      expect(fetchAPI).toHaveBeenCalledOnce();
      expect(fetchAPIOrUndefined).toHaveBeenCalledTimes(5);
      expect(result.sha).toBe('c1');
      expect(result.parentSha).toBe('head0');
    });

    test('checks for a deadline-exceeded commit before a retry that follows a 429', async () => {
      vi.mocked(fetchAPI)
        .mockRejectedValueOnce(deadlineExceeded)
        .mockRejectedValueOnce(rateLimited);
      // The branch hasn’t moved after the deadline, nor before the first retry, but has by the time
      // of the second one
      vi.mocked(fetchAPIOrUndefined)
        .mockResolvedValueOnce({ commit: { id: 'head0' } })
        .mockResolvedValueOnce({ commit: { id: 'head0' } })
        .mockResolvedValueOnce({ commit: { id: 'head0' } })
        .mockResolvedValueOnce({ commit: { id: 'head0' } })
        .mockResolvedValueOnce({ commit: { id: 'head0' } })
        .mockResolvedValue({
          commit: { id: 'c1', committed_date: '2026-11-01T12:00:00Z', parent_ids: ['head0'] },
        });
      mockGraphQL({ blobs: [{ path: 'a.jpg', oid: 'hash' }] });

      const result = await commitChanges(
        /** @type {any} */ ([image('a.jpg', MB)]),
        /** @type {any} */ ({ commitType: 'uploadMedia' }),
      );

      // The commit isn’t sent a third time
      expect(fetchAPI).toHaveBeenCalledTimes(2);
      expect(fetchAPIOrUndefined).toHaveBeenCalledTimes(6);
      expect(result.sha).toBe('c1');
    });

    test('waits between split commits', async () => {
      mockCommits();

      await commitChanges(
        /** @type {any} */ ([image('a.jpg', 40 * MB), image('b.jpg', 40 * MB)]),
        /** @type {any} */ ({ commitType: 'uploadMedia' }),
      );

      expect(sleep).toHaveBeenCalledExactlyOnceWith(SPLIT_COMMIT_COOLDOWN);
    });

    test('retries a 429 on the second commit without looking for a landed commit', async () => {
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({ id: 'c1', committed_date: '2026-11-01T12:00:00Z' })
        .mockRejectedValueOnce(rateLimited)
        .mockResolvedValueOnce({ id: 'c2', committed_date: '2026-11-01T12:00:00Z' });

      const result = await commitChanges(
        /** @type {any} */ ([image('a.jpg', 40 * MB), image('b.jpg', 40 * MB)]),
        /** @type {any} */ ({ commitType: 'uploadMedia' }),
      );

      expect(result.sha).toBe('c2');
      expect(vi.mocked(sleep).mock.calls).toEqual([[SPLIT_COMMIT_COOLDOWN], [2000]]);
      expect(getActions()).toEqual([
        [['create', 'a.jpg']],
        [['create', 'b.jpg']],
        [['create', 'b.jpg']],
      ]);
      // A 429 is refused before the commit, so the branch isn’t checked for it
      expect(fetchAPIOrUndefined).not.toHaveBeenCalled();
    });

    test('waits as long as GitLab asks before retrying a 429', async () => {
      vi.mocked(fetchAPI)
        .mockRejectedValueOnce(
          new Error('Server responded with an error', {
            cause: { status: 429, retryAfter: 7000 },
          }),
        )
        .mockResolvedValueOnce({ id: 'c1', committed_date: '2026-11-01T12:00:00Z' });

      await commitChanges(
        /** @type {any} */ ([image('a.jpg', MB)]),
        /** @type {any} */ ({ commitType: 'uploadMedia' }),
      );

      expect(sleep).toHaveBeenCalledExactlyOnceWith(7000);
    });

    test('resets the retry counter after a successful commit', async () => {
      vi.mocked(fetchAPI)
        .mockRejectedValueOnce(rateLimited)
        .mockRejectedValueOnce(rateLimited)
        .mockResolvedValueOnce({ id: 'c1', committed_date: '2026-11-01T12:00:00Z' })
        .mockRejectedValueOnce(rateLimited)
        .mockRejectedValueOnce(rateLimited)
        .mockResolvedValueOnce({ id: 'c2', committed_date: '2026-11-01T12:00:00Z' });

      const result = await commitChanges(
        /** @type {any} */ ([image('a.jpg', 40 * MB), image('b.jpg', 40 * MB)]),
        /** @type {any} */ ({ commitType: 'uploadMedia' }),
      );

      expect(result.sha).toBe('c2');
      expect(vi.mocked(sleep).mock.calls).toEqual([
        [2000],
        [4000],
        [SPLIT_COMMIT_COOLDOWN],
        [2000],
        [4000],
      ]);
    });

    test('reports the last 429 after three attempts in a row', async () => {
      vi.mocked(fetchAPI).mockRejectedValue(rateLimited);

      await expect(
        commitChanges(
          /** @type {any} */ ([image('a.jpg', MB)]),
          /** @type {any} */ ({ commitType: 'uploadMedia' }),
        ),
      ).rejects.toThrow(rateLimited);
      expect(fetchAPI).toHaveBeenCalledTimes(3);
    });

    test('gives up on a deadline-exceeded commit when the branch can’t be looked up', async () => {
      vi.mocked(fetchAPI).mockRejectedValue(deadlineExceeded);
      vi.mocked(fetchAPIOrUndefined).mockRejectedValue(new Error('offline'));
      mockGraphQL({});

      await expect(
        commitChanges(
          /** @type {any} */ ([image('a.jpg', MB)]),
          /** @type {any} */ ({ commitType: 'uploadMedia' }),
        ),
      ).rejects.toThrow(deadlineExceeded);
      expect(fetchAPI).toHaveBeenCalledTimes(3);
      expect(fetchAPIOrUndefined).toHaveBeenCalledTimes(14);
      expect(sleep).toHaveBeenCalledTimes(11);
    });

    test('takes a refused repeat of a commit that landed for the commit', async () => {
      // The first request lands, but its response is lost, and the repeat after a 502 is refused
      vi.mocked(fetchAPI).mockRejectedValue(
        new Error('Server responded with an error', {
          cause: { status: 400, message: 'A file with this name already exists' },
        }),
      );
      vi.mocked(fetchAPIOrUndefined).mockResolvedValue({
        commit: { id: 'c1', committed_date: '2026-11-01T12:00:00Z', parent_ids: ['head0'] },
      });
      mockGraphQL({
        blobs: [
          { path: 'gallery/x/index.md', oid: 'hash' },
          { path: 'gallery/x/001.jpg', oid: 'hash' },
          { path: 'gallery/x/new.jpg', oid: 'other' },
          { path: 'gallery/x/updated.jpg', oid: 'hash' },
        ],
      });

      const result = await commitChanges(
        /** @type {any} */ ([
          { action: 'update', path: 'gallery/x/index.md', data: '+++\n+++' },
          image('gallery/x/001.jpg', MB),
          { action: 'update', path: 'gallery/x/updated.jpg', data: { size: MB } },
          { action: 'delete', path: 'gallery/x/old.jpg' },
          { ...image('gallery/x/new.jpg', MB), action: 'move', previousPath: 'gallery/x/a.jpg' },
        ]),
        /** @type {any} */ ({ commitType: 'update' }),
      );

      expect(result.sha).toBe('c1');
      expect(result.parentSha).toBe('head0');
      expect(sleep).not.toHaveBeenCalled();
    });

    test('takes a commit whose response can’t be read for the commit', async () => {
      vi.mocked(fetchAPI).mockRejectedValue(new Error('Failed to parse the response'));
      vi.mocked(fetchAPIOrUndefined).mockResolvedValue({
        commit: { id: 'c1', committed_date: '2026-11-01T12:00:00Z', parent_ids: ['head0'] },
      });
      mockGraphQL({ blobs: [{ path: 'a.jpg', oid: 'hash' }] });

      const result = await commitChanges(
        /** @type {any} */ ([image('a.jpg', MB)]),
        /** @type {any} */ ({ commitType: 'uploadMedia' }),
      );

      expect(result.sha).toBe('c1');
    });

    test('doesn’t take a colleague’s commit with other content for the failed commit', async () => {
      vi.mocked(fetchAPI).mockRejectedValue(
        new Error('Server responded with an error', { cause: { status: 400 } }),
      );
      vi.mocked(fetchAPIOrUndefined).mockResolvedValue({ commit: { id: 'colleague' } });
      mockGraphQL({
        blobs: [
          { path: 'gallery/x/index.md', oid: 'other' },
          { path: 'gallery/x/a.jpg', oid: 'hash' },
        ],
        head: 'colleague',
      });

      await expect(
        commitChanges(
          /** @type {any} */ ([
            { action: 'update', path: 'gallery/x/index.md', data: '+++\n+++' },
            { action: 'move', path: 'gallery/x/b.jpg', previousPath: 'gallery/x/a.jpg' },
          ]),
          /** @type {any} */ ({ commitType: 'update' }),
        ),
      ).rejects.toThrow('The branch has moved since the site data was loaded.');
    });

    test('doesn’t look for a landed commit after an error that refuses it', async () => {
      const forbidden = new Error('Server responded with an error', { cause: { status: 403 } });

      vi.mocked(fetchAPI).mockRejectedValue(forbidden);

      await expect(
        commitChanges(
          /** @type {any} */ ([image('a.jpg', MB)]),
          /** @type {any} */ ({ commitType: 'uploadMedia' }),
        ),
      ).rejects.toThrow(forbidden);
      expect(fetchAPIOrUndefined).not.toHaveBeenCalled();
    });

    test('doesn’t look for a landed commit on a branch the commit was to create', async () => {
      vi.mocked(fetchAPI).mockRejectedValue(deadlineExceeded);

      await expect(
        commitChanges(
          /** @type {any} */ ([image('a.jpg', MB)]),
          /** @type {any} */ ({ commitType: 'create', branch: 'cms/x', startBranch: 'main' }),
        ),
      ).rejects.toThrow(deadlineExceeded);
      expect(fetchAPIOrUndefined).not.toHaveBeenCalled();
      // Nor is the commit sent again, as it can’t be told whether the first attempt has landed
      expect(fetchAPI).toHaveBeenCalledOnce();
    });

    test('keeps the original error when the landed commit can’t be checked', async () => {
      vi.mocked(fetchAPI).mockRejectedValue(uploadFailure);
      vi.mocked(fetchAPIOrUndefined).mockResolvedValue({ commit: { id: 'c1' } });
      vi.mocked(fetchGraphQL).mockRejectedValue(new Error('offline'));

      await expect(
        commitChanges(
          /** @type {any} */ ([image('a.jpg', MB)]),
          /** @type {any} */ ({ commitType: 'uploadMedia' }),
        ),
      ).rejects.toThrow(uploadFailure);
    });

    test('doesn’t keep track of the files that landed on a workflow branch', async () => {
      const changes = /** @type {any} */ ([image('a.jpg', 40 * MB), image('b.jpg', 40 * MB)]);
      const options = /** @type {any} */ ({ commitType: 'create', branch: 'cms/x' });

      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({ id: 'c1', committed_date: '2026-11-01T12:00:00Z' })
        .mockRejectedValueOnce(new Error('Server error', { cause: { status: 500 } }));

      await expect(commitChanges(changes, options)).rejects.toThrow('Server error');
      expect(repositoryHead.current).toBe('head0');

      vi.mocked(fetchAPI).mockReset();
      mockCommits();
      await commitChanges(/** @type {any} */ ([changes[0]]), /** @type {any} */ ({}));
      expect(getActions()).toEqual([[['create', 'a.jpg']]]);
    });
  });

  describe('buildCommitActions', () => {
    const image = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    const lastCommit = { last_commit_id: 'head' };

    beforeEach(() => {
      vi.mocked(encodeBase64).mockResolvedValue('base64encodedcontent==');
    });

    test('plans the writes in order, with moves and deletions for the last commit', async () => {
      const { queue, addedAgain, getWriteActions, lastActions } = await buildCommitActions({
        changes: /** @type {any[]} */ ([
          { action: 'create', path: 'content/post.md', data: 'text' },
          { action: 'update', path: 'static/a.jpg', data: image },
          { action: 'delete', path: 'static/old.jpg' },
          { action: 'move', path: 'static/new.jpg', previousPath: 'static/moved.jpg' },
          { action: 'move', path: 'content/b.md', previousPath: 'content/c.md', data: 'b' },
          { action: 'create', path: 'static/old.jpg', data: image },
        ]),
        landed: new Set(),
        lastCommit,
      });

      // Binary files come first, and a file created at a freed path goes last
      expect(queue.map(({ path }) => path)).toEqual(['static/a.jpg', 'content/post.md']);
      expect(addedAgain.map(({ path }) => path)).toEqual(['static/old.jpg']);
      // The contents are only encoded for the commit that sends them
      expect(queue).not.toHaveProperty([0, 'contents']);
      expect(encodeBase64).not.toHaveBeenCalled();
      expect(
        (await encodeAdditions(queue, { encodeText: false })).flatMap(getWriteActions),
      ).toEqual([
        // A replaced binary file is deleted and created again, for Git LFS to handle it
        { action: 'delete', file_path: 'static/a.jpg', ...lastCommit },
        {
          action: 'create',
          content: 'base64encodedcontent==',
          encoding: 'base64',
          file_path: 'static/a.jpg',
        },
        { action: 'create', content: 'text', encoding: 'text', file_path: 'content/post.md' },
      ]);
      expect(lastActions).toEqual([
        { action: 'delete', file_path: 'static/old.jpg', ...lastCommit },
        {
          action: 'move',
          file_path: 'static/new.jpg',
          previous_path: 'static/moved.jpg',
          ...lastCommit,
        },
        {
          action: 'move',
          content: 'b',
          encoding: 'text',
          file_path: 'content/b.md',
          previous_path: 'content/c.md',
          ...lastCommit,
        },
      ]);
    });

    test('updates a text file, and re-creates a file a failed save has left behind', async () => {
      const { queue, getWriteActions } = await buildCommitActions({
        changes: /** @type {any[]} */ ([
          { action: 'update', path: 'content/a.md', data: 'a' },
          { action: 'create', path: 'content/b.md', data: 'b' },
        ]),
        landed: new Set(['content/b.md']),
        lastCommit: {},
      });

      expect(
        (await encodeAdditions(queue, { encodeText: false })).flatMap(getWriteActions),
      ).toEqual([
        { action: 'update', content: 'a', encoding: 'text', file_path: 'content/a.md' },
        { action: 'delete', file_path: 'content/b.md' },
        { action: 'create', content: 'b', encoding: 'text', file_path: 'content/b.md' },
      ]);
    });
  });

  describe('findLandedCommit', () => {
    test('returns nothing for a commit without actions', async () => {
      expect(
        await findLandedCommit({
          ex: new Error('Failed to send the request'),
          branch: 'main',
          previousHead: 'head0',
          actions: [],
          additions: [],
        }),
      ).toEqual({});
      expect(fetchAPIOrUndefined).not.toHaveBeenCalled();
    });

    test('returns nothing when the branch is gone', async () => {
      vi.mocked(fetchAPIOrUndefined).mockResolvedValue(undefined);

      expect(
        await findLandedCommit({
          ex: new Error('Failed to send the request'),
          branch: 'main',
          previousHead: 'head0',
          actions: [{ action: 'delete', file_path: 'a.jpg' }],
          additions: [],
        }),
      ).toEqual({ head: null });
    });
  });

  describe('fetchMatchingFiles', () => {
    beforeEach(() => {
      vi.mocked(getGitHash).mockResolvedValue('githash');
    });

    test('matches files by their Git object ID, or by their LFS object ID', async () => {
      const file = new File(['image'], 'a.jpg');
      const bytes = new TextEncoder().encode('image');
      const lfsOid = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).toHex();

      vi.mocked(fetchGraphQL).mockResolvedValue({
        project: {
          repository: {
            blobs: {
              nodes: [
                { path: 'a.md', oid: 'githash' },
                { path: 'b.md', oid: 'other' },
                { path: 'c.jpg', oid: 'pointer', lfsOid },
                { path: 'd.jpg', oid: 'pointer', lfsOid: 'other' },
                { path: 'e.jpg', oid: 'pointer', lfsOid: null },
                { path: 'f.jpg', oid: 'pointer' },
              ],
            },
          },
        },
      });

      const { matched, existing } = await fetchMatchingFiles(
        [
          { path: 'a.md', data: 'a' },
          { path: 'b.md', data: 'b' },
          { path: 'c.jpg', data: file },
          { path: 'd.jpg', data: file },
          { path: 'e.jpg', data: file },
          { path: 'f.jpg' },
          { path: 'g.jpg', data: file },
        ],
        { ref: 'c1', repoPath: { owner: 'fork-owner', repo: 'fork-repo' } },
      );

      expect([...matched]).toEqual(['a.md', 'c.jpg']);
      expect([...existing]).toEqual(['a.md', 'b.md', 'c.jpg', 'd.jpg', 'e.jpg', 'f.jpg']);
      expect(fetchGraphQL).toHaveBeenCalledWith(expect.any(String), {
        fullPath: 'fork-owner/fork-repo',
        branch: 'c1',
        paths: ['a.md', 'b.md', 'c.jpg', 'd.jpg', 'e.jpg', 'f.jpg', 'g.jpg'],
      });
    });
  });

  describe('fetchMatchingFiles concurrency', () => {
    test('hashes only a few files at a time', async () => {
      const probe = createConcurrencyProbe();
      const paths = Array.from({ length: FILE_READ_CONCURRENCY * 3 }, (_, index) => `${index}.md`);

      vi.mocked(getGitHash).mockImplementation(probe.track(async () => 'githash'));
      vi.mocked(fetchGraphQL).mockResolvedValue({
        project: {
          repository: { blobs: { nodes: paths.map((path) => ({ path, oid: 'githash' })) } },
        },
      });

      const { matched } = await fetchMatchingFiles(
        paths.map((path) => ({ path, data: 'a' })),
        { ref: 'c1' },
      );

      expect(matched.size).toBe(paths.length);
      expect(probe.max).toBe(FILE_READ_CONCURRENCY);
    });
  });

  describe('fetchFileCommits', () => {
    test('fetches and returns commits with resolved avatars', async () => {
      vi.mocked(fetchAPI)
        // Commit list request
        .mockResolvedValueOnce([
          {
            id: 'abc123',
            title: 'Update Post “hello”',
            message: 'Update Post “hello”\n\nWith a body',
            author_name: 'Alice',
            author_email: 'alice@example.com',
            committed_date: '2024-06-01T12:00:00Z',
          },
          {
            id: 'def456',
            author_name: 'Bob',
            author_email: 'bob@example.com',
            committed_date: '2024-05-01T10:00:00Z',
          },
        ])
        // Avatar requests (one per unique email)
        .mockResolvedValueOnce({ avatar_url: 'https://example.com/alice.png' })
        .mockResolvedValueOnce({ avatar_url: 'https://example.com/bob.png' });

      const result = await fetchFileCommits(['content/en/post.md']);

      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({
        sha: 'abc123',
        message: 'Update Post “hello”',
        body: 'With a body',
        authorName: 'Alice',
        authorEmail: 'alice@example.com',
        authorAvatarURL: 'https://example.com/alice.png',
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
        date: new Date('2024-05-01T10:00:00Z'),
      });
      expect(fetchAPI).toHaveBeenCalledWith(
        '/projects/test-owner%2Ftest-repo/repository/commits' +
          '?ref_name=refs%2Fheads%2Fmain&path=content%2Fen%2Fpost.md&per_page=100',
      );
      expect(fetchAPI).toHaveBeenCalledWith('/avatar?email=alice%40example.com&size=48');
      expect(fetchAPI).toHaveBeenCalledWith('/avatar?email=bob%40example.com&size=48');
    });

    test('keeps the body of a commit message without its trailers', async () => {
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce([
          {
            id: 'abc123',
            title: 'Update Post “hello”',
            message:
              'Update Post “hello”\r\n\r\nFix the typos.\r\nAdd a summary.\r\n\r\n' +
              'Co-authored-by: Ada <ada@example.com>\r\n',
            author_name: 'Alice',
            author_email: 'alice@example.com',
            committed_date: '2024-06-01T12:00:00Z',
          },
          {
            id: 'def456',
            title: 'Update Post “hello”',
            // Nothing but the headline and a trailer
            message: 'Update Post “hello”\n\nSigned-off-by: Alice <alice@example.com>\n',
            author_name: 'Alice',
            author_email: 'alice@example.com',
            committed_date: '2024-05-01T12:00:00Z',
          },
        ])
        .mockResolvedValueOnce({ avatar_url: '' });

      const result = await fetchFileCommits(['file.md']);

      expect(result.map(({ message, body }) => ({ message, body }))).toStrictEqual([
        { message: 'Update Post “hello”', body: 'Fix the typos.\nAdd a summary.' },
        { message: 'Update Post “hello”', body: undefined },
      ]);
    });

    test('deduplicates commits across multiple paths', async () => {
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce([
          {
            id: 'abc123',
            author_name: 'Alice',
            author_email: 'alice@example.com',
            committed_date: '2024-06-01T12:00:00Z',
          },
        ])
        .mockResolvedValueOnce([
          {
            id: 'abc123',
            author_name: 'Alice',
            author_email: 'alice@example.com',
            committed_date: '2024-06-01T12:00:00Z',
          },
          {
            id: 'xyz789',
            author_name: 'Carol',
            author_email: 'carol@example.com',
            committed_date: '2024-04-01T08:00:00Z',
          },
        ])
        // Avatar requests
        .mockResolvedValueOnce({ avatar_url: 'https://example.com/alice.png' })
        .mockResolvedValueOnce({ avatar_url: 'https://example.com/carol.png' });

      const result = await fetchFileCommits(['content/en/post.md', 'content/fr/post.md']);

      expect(result).toHaveLength(2);
      expect(result[0].sha).toBe('abc123');
      expect(result[1].sha).toBe('xyz789');
    });

    test('returns sorted commits in descending date order', async () => {
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce([
          {
            id: 'oldest',
            author_name: 'A',
            author_email: 'a@test.com',
            committed_date: '2024-01-01T00:00:00Z',
          },
          {
            id: 'newest',
            author_name: 'B',
            author_email: 'b@test.com',
            committed_date: '2024-12-01T00:00:00Z',
          },
        ])
        .mockResolvedValueOnce({ avatar_url: '' })
        .mockResolvedValueOnce({ avatar_url: '' });

      const result = await fetchFileCommits(['file.md']);

      expect(result[0].sha).toBe('newest');
      expect(result[1].sha).toBe('oldest');
    });

    test('handles empty response', async () => {
      vi.mocked(fetchAPI).mockResolvedValue([]);

      const result = await fetchFileCommits(['file.md']);

      expect(result).toEqual([]);
    });

    test('looks each avatar up only once, unless the lookup failed', async () => {
      const commits = [
        {
          id: 'abc123',
          author_name: 'Alice',
          author_email: 'alice@example.com',
          committed_date: '2024-06-01T12:00:00Z',
        },
      ];

      vi.mocked(fetchAPI)
        .mockResolvedValueOnce(commits)
        .mockRejectedValueOnce(new Error('Network error'))
        .mockResolvedValueOnce(commits)
        .mockResolvedValueOnce({ avatar_url: 'https://example.com/alice.png' })
        .mockResolvedValueOnce(commits);

      expect((await fetchFileCommits(['file.md']))[0].authorAvatarURL).toBeUndefined();
      // The failed lookup is made again
      expect((await fetchFileCommits(['file.md']))[0].authorAvatarURL).toBe(
        'https://example.com/alice.png',
      );
      // A successful one isn’t
      expect((await fetchFileCommits(['file.md']))[0].authorAvatarURL).toBe(
        'https://example.com/alice.png',
      );
      expect(fetchAPI).toHaveBeenCalledTimes(5);
    });

    test('handles avatar fetch failure gracefully', async () => {
      vi.mocked(fetchAPI)
        .mockResolvedValueOnce([
          {
            id: 'abc123',
            author_name: 'Alice',
            author_email: 'alice@example.com',
            committed_date: '2024-06-01T12:00:00Z',
          },
        ])
        // Avatar request fails
        .mockRejectedValueOnce(new Error('Network error'));

      const result = await fetchFileCommits(['file.md']);

      expect(result).toHaveLength(1);
      expect(result[0].authorAvatarURL).toBeUndefined();
    });

    test('handles undefined branch (uses empty string fallback)', async () => {
      repository.branch = undefined;
      vi.mocked(fetchAPI).mockResolvedValue([]);

      await fetchFileCommits(['file.md']);

      expect(fetchAPI).toHaveBeenCalledWith(
        '/projects/test-owner%2Ftest-repo/repository/commits' +
          '?ref_name=&path=file.md&per_page=100',
      );

      repository.branch = 'main';
    });

    test('reads the history of a workflow branch from the given commit', async () => {
      vi.mocked(fetchAPI).mockResolvedValue([]);

      await fetchFileCommits(['content/post.md'], { sha: 'head1', branch: 'cms/a' });

      expect(vi.mocked(fetchAPI).mock.calls[0][0]).toContain('?ref_name=head1&');
    });
  });
});

describe('GitLab commits to the change set of a contributor', () => {
  const changes = /** @type {any} */ ([{ action: 'create', path: 'test.md', data: 'x' }]);
  const options = /** @type {any} */ ({ commitType: 'create' });
  let branch = '';

  beforeEach(() => {
    vi.clearAllMocks();
    forkedRepository.current = { owner: 'contributor', repo: 'test-repo' };
    /** @type {any} */ (openAuthoring).current = true;
    branch = getChangeSetBranchName('a');
    changeSet.current = { id: 'a', branch };
    Object.assign(repository, { branch, baseBranch: 'main' });
    unbornSetBranch.current = true;
    vi.mocked(createCommitMessage).mockReturnValue('Create new post');
    vi.mocked(fetchAPI).mockResolvedValue({ id: 'c1', committed_date: '2023-01-01T12:00:00Z' });
    vi.mocked(getGitHash).mockResolvedValue('file123');
  });

  afterEach(() => {
    changeSet.current = undefined;
    forkedRepository.current = undefined;
    /** @type {any} */ (openAuthoring).current = false;
    Object.assign(repository, { branch: 'main', baseBranch: undefined });
    unbornSetBranch.current = false;
  });

  test('creates the branch in the fork with the first commit', async () => {
    vi.mocked(fetchAPIOrUndefined).mockResolvedValue(undefined);

    await commitChanges(changes, options);

    expect(fetchAPI).toHaveBeenCalledWith(
      '/projects/contributor%2Ftest-repo/repository/commits',
      expect.objectContaining({
        body: expect.objectContaining({ branch, start_branch: 'main', start_project: 42 }),
      }),
    );
    expect(unbornSetBranch.current).toBe(false);
  });

  test('sends the commit creating the branch again when it’s refused temporarily', async () => {
    vi.mocked(fetchAPIOrUndefined).mockResolvedValue(undefined);
    repositoryHead.current = 'base1';
    vi.mocked(fetchAPI).mockRejectedValueOnce(
      new Error('Too many requests', { cause: { status: 429 } }),
    );

    await expect(commitChanges(changes, options)).resolves.toMatchObject({ sha: 'c1' });
    expect(fetchAPI).toHaveBeenCalledTimes(2);
  });

  test('looks in the fork for the files a failed save has left behind', async () => {
    const size = 30 * 1024 * 1024;

    const images = /** @type {any} */ (
      ['a.jpg', 'b.jpg'].map((path) => ({ action: 'create', path, data: { size } }))
    );

    repositoryHead.current = 'base1';
    vi.mocked(fetchAPIOrUndefined).mockResolvedValue(undefined);
    vi.mocked(fetchAPI)
      .mockResolvedValueOnce({ id: 'c1', committed_date: '2026-01-01', parent_ids: ['base1'] })
      .mockRejectedValueOnce(new Error('Server error', { cause: { status: 500 } }));
    await expect(commitChanges(images, options)).rejects.toThrow('Server error');

    vi.mocked(fetchAPIOrUndefined).mockResolvedValue({ commit: { id: 'c1' } });
    vi.mocked(fetchGraphQL).mockResolvedValue({
      project: { repository: { blobs: { nodes: [{ path: 'a.jpg', oid: 'file123' }] } } },
    });
    await commitChanges(images, options);

    expect(fetchGraphQL).toHaveBeenCalledWith(expect.stringContaining('lfsOid'), {
      fullPath: 'contributor/test-repo',
      branch: 'c1',
      paths: ['a.jpg'],
    });
  });

  test('commits to the branch once it exists', async () => {
    vi.mocked(fetchAPIOrUndefined).mockResolvedValue({ commit: { id: 'head1' } });

    await commitChanges(changes, options);

    expect(fetchAPI).toHaveBeenCalledWith(
      '/projects/contributor%2Ftest-repo/repository/commits',
      expect.objectContaining({
        body: expect.not.objectContaining({ start_branch: expect.anything() }),
      }),
    );
  });
});
