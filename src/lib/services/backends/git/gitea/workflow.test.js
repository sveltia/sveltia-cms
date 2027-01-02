import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';

import { _resetApiSettings } from '$lib/services/backends/git/gitea/api';
import { commitChanges } from '$lib/services/backends/git/gitea/commits';
import { instance } from '$lib/services/backends/git/gitea/instance';
import { repository } from '$lib/services/backends/git/gitea/repository';
import giteaWorkflow, {
  approve,
  discard,
  fetchLabelledPullRequests,
  fetchMergeState,
  fetchPullRequests,
  fetchUnchangedPaths,
  publish,
  savePullRequest,
  updateStatus,
  withdrawApproval,
} from '$lib/services/backends/git/gitea/workflow';
import {
  fetchForkPullRequests,
  updateForkStatus,
} from '$lib/services/backends/git/gitea/workflow-fork';
import { fetchAPI } from '$lib/services/backends/git/shared/api';
import { readReviewsOnce } from '$lib/services/backends/git/shared/workflow-reads';
import { cmsConfig } from '$lib/services/config';
import { user } from '$lib/services/user/account.svelte';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { answerTreeRequest } from '$lib/test/gitea-trees';
import { PATH_STATES, UNCHANGED_PATHS } from '$lib/test/path-states';

vi.mock('@sveltia/i18n', async () =>
  (await import('$lib/test/i18n')).createI18nMock({ values: true }),
);
vi.mock('$lib/services/backends/git/gitea/commits');
vi.mock('$lib/services/backends/git/gitea/blobs');
vi.mock('$lib/services/backends/git/gitea/repository', async (importOriginal) => ({
  // The real module, so a branch is looked up with its `fetchBranchCommit()`
  .../** @type {any} */ (await importOriginal()),
  repository: { owner: 'owner', repo: 'repo', branch: 'main' },
}));
vi.mock('$lib/services/backends/git/gitea/workflow-fork');
vi.mock('$lib/services/backends/git/shared/api');
vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));

const REPO_PATH = '/repos/owner/repo';

/**
 * Throw the error of a request for something that isn’t there.
 * @param {number} [status] Response status.
 * @throws {Error} Always.
 */
const fail = (status = 404) => {
  throw new Error('Server Error', { cause: { status } });
};

/**
 * Answer the tree requests for the given commits the way Gitea does, with each folder listed on its
 * own under a SHA that stands for its content.
 * @param {Record<string, Record<string, [string, string]>>} commits Files of each commit SHA, as
 * `[mode, sha]` by path.
 * @param {object} [options] Options.
 * @param {number} [options.pageSize] Number of entries on a page.
 * @param {boolean} [options.total] Whether the instance reports the total number of entries.
 * @returns {(path: string) => any} Answer to a tree request.
 */
const createTreeReader = (commits, { pageSize = 1000, total = true } = {}) => {
  /** @type {Map<string, any[]>} */
  const trees = new Map();
  /** @type {Map<string, string>} */
  const folderSHAs = new Map();

  /**
   * Register the listing of a folder, and of the folders in it.
   * @param {string} treeSHA SHA to list the folder by.
   * @param {Record<string, [string, string]>} files Files in the folder.
   */
  const addTree = (treeSHA, files) => {
    /** @type {any[]} */
    const entries = [];
    /** @type {Map<string, Record<string, [string, string]>>} */
    const folders = new Map();

    Object.entries(files).forEach(([path, [mode, sha]]) => {
      const [name, ...rest] = path.split('/');

      if (rest.length) {
        folders.set(name, { ...folders.get(name), [rest.join('/')]: [mode, sha] });
      } else {
        entries.push({ path: name, mode, type: mode === '160000' ? 'commit' : 'blob', sha });
      }
    });

    folders.forEach((children, name) => {
      const key = JSON.stringify(children);
      const sha = folderSHAs.get(key) ?? `tree${folderSHAs.size + 1}`;

      folderSHAs.set(key, sha);
      entries.push({ path: name, mode: '040000', type: 'tree', sha });
      addTree(sha, children);
    });

    trees.set(treeSHA, entries);
  };

  Object.entries(commits).forEach(([sha, files]) => addTree(sha, files));

  return (path) => {
    const [, treeSHA, page] = path.match(/\/git\/trees\/([^?]+)\?page=(\d+)$/) ?? [];
    const entries = trees.get(treeSHA) ?? fail();
    const end = Number(page) * pageSize;

    return {
      tree: entries.slice(end - pageSize, end),
      truncated: end < entries.length,
      ...(total ? { total_count: entries.length } : {}),
    };
  };
};

/**
 * Encode the given text as Base64, the way an instance returns file contents.
 * @param {string} text Plain text.
 * @returns {string} Base64.
 */
const toBase64 = (text) => new TextEncoder().encode(text).toBase64();
/**
 * Get the request body passed to the given `fetchAPI` call.
 * @param {number} [index] Call index.
 * @returns {any} Request body.
 */
const getRequestBody = (index = 0) => vi.mocked(fetchAPI).mock.calls[index][1]?.body;

/**
 * Create a raw pull request as returned by the REST API.
 * @param {object} [overrides] Properties to override.
 * @returns {any} Pull request.
 */
const createItem = (overrides = {}) => ({
  id: 900,
  number: 1,
  title: 'WIP: Create Post “hello”',
  html_url: 'https://gitea.com/owner/repo/pulls/1',
  head: { ref: 'cms/posts/hello', sha: 'abc123', repo_id: 1, repo: { full_name: 'owner/repo' } },
  base: { ref: 'main', repo_id: 1, repo: { full_name: 'owner/repo' } },
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
  user: { id: 7, login: 'me', full_name: 'Me', email: 'me@example.com' },
  labels: [{ name: 'sveltia-cms/draft' }],
  ...overrides,
});

describe('Gitea Editorial Workflow service', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    _resetApiSettings();
    cmsConfig.current = /** @type {any} */ ({ backend: { name: 'gitea' } });
    forkedRepository.current = undefined;
    vi.mocked(fetchAPI).mockResolvedValue({});
  });

  test('exports the expected service structure', () => {
    expect(giteaWorkflow).toEqual({
      fetchPullRequests: expect.any(Function),
      savePullRequest: expect.any(Function),
      updateStatus: expect.any(Function),
      approve: expect.any(Function),
      withdrawApproval: expect.any(Function),
      fetchBranchHead: expect.any(Function),
      fetchMergeState: expect.any(Function),
      fetchUnchangedPaths: expect.any(Function),
      fetchPullRequestCommits: expect.any(Function),
      publish: expect.any(Function),
      discard: expect.any(Function),
      createBranch: expect.any(Function),
      openRequest: expect.any(Function),
      deleteBranch: expect.any(Function),
      fetchReviewStates: expect.any(Function),
      fetchReviewActivity: expect.any(Function),
      submitReview: expect.any(Function),
      addReviewComment: expect.any(Function),
      replyToThread: expect.any(Function),
      resolveThread: expect.any(Function),
      fetchReviewerCandidates: expect.any(Function),
      setReviewerRequest: expect.any(Function),
    });
  });

  describe('fetchLabelledPullRequests', () => {
    /** Labels defined on the repository, the status ones among others. */
    const LABELS = [
      { id: 11, name: 'sveltia-cms/draft' },
      { id: 12, name: 'bug' },
      { id: 13, name: 'decap-cms/pending_publish' },
    ];

    /**
     * Mock the REST API, returning the given labels, pull request list and pull requests.
     * @param {object} args Arguments.
     * @param {any[]} [args.labels] Labels defined on the repository.
     * @param {any[]} args.list Items returned by the pull request list.
     * @param {Record<number, any>} args.pulls Pull requests keyed by number.
     */
    const mockList = ({ labels = LABELS, list, pulls }) => {
      vi.mocked(fetchAPI).mockImplementation(async (path) => {
        if (path === '/settings/api') {
          return { max_response_items: 50 };
        }

        if (path.includes('/labels?')) {
          return labels;
        }

        if (path.includes('/pulls?')) {
          return list;
        }

        if (path.includes('/files?')) {
          return [
            {
              filename: 'content/posts/hello.md',
              status: 'changed',
              contents_url: `https://gitea.com/api/v1${REPO_PATH}/contents/x?ref=abc123`,
            },
          ];
        }

        if (path.includes('/contents/')) {
          return { sha: 'sha1', size: 7, content: toBase64('# Hello'), encoding: 'base64' };
        }

        const [, number] = path.match(/\/pulls\/(\d+)$/) ?? [];

        return pulls[Number(number)];
      });
    };

    test('lists the pull requests carrying any of the status labels by their IDs', async () => {
      mockList({ list: [{ number: 1 }], pulls: { 1: createItem() } });

      const result = await fetchLabelledPullRequests();

      // The issue endpoint would take the names, but only match an item carrying all of them
      expect(fetchAPI).toHaveBeenCalledWith(`${REPO_PATH}/labels?page=1&limit=50`);
      expect(fetchAPI).toHaveBeenCalledWith(
        `${REPO_PATH}/pulls?state=open&sort=recentupdate&labels=11&labels=13&page=1&limit=50`,
      );

      expect(result).toHaveLength(1);
      expect(result[0].files[0].text).toBe('# Hello');
    });

    test('reads each pull request once, however many status labels it carries', async () => {
      mockList({ list: [{ number: 1 }, { number: 1 }], pulls: { 1: createItem() } });

      await expect(fetchLabelledPullRequests()).resolves.toHaveLength(1);
      expect(fetchAPI).toHaveBeenCalledWith(`${REPO_PATH}/pulls/1`);
      expect(
        vi.mocked(fetchAPI).mock.calls.filter(([path]) => path === `${REPO_PATH}/pulls/1`),
      ).toHaveLength(1);
    });

    test('lists nothing when the repository has no status label yet', async () => {
      mockList({ labels: [{ id: 12, name: 'bug' }], list: [], pulls: {} });

      await expect(fetchLabelledPullRequests()).resolves.toEqual([]);
      // The page size, then the labels; no pull request is listed
      expect(fetchAPI).toHaveBeenCalledTimes(2);
    });

    test('skips a pull request that turns out not to be manageable', async () => {
      mockList({
        list: [{ number: 1 }, { number: 2 }],
        pulls: {
          1: createItem({ head: { ref: 'cms/posts/hello', repo_id: 2 } }),
          // The label was removed since the list was read
          2: createItem({ number: 2, labels: [{ name: 'bug' }] }),
        },
      });

      await expect(fetchLabelledPullRequests()).resolves.toEqual([]);
    });

    describe('pull requests from forks', () => {
      /** A pull request a contributor opened from their fork, as the instance returns it. */
      const forkItem = createItem({
        number: 7,
        title: 'Create Post “hello”',
        labels: [],
        allow_maintainer_edit: true,
        head: {
          ref: 'cms/alice/website/posts/hello',
          sha: 'abc123',
          repo_id: 2,
          repo: { full_name: 'alice/website', name: 'website', owner: { login: 'alice' } },
        },
      });

      test('lists them along with the labelled ones with Open Authoring', async () => {
        cmsConfig.current = /** @type {any} */ ({
          backend: { name: 'gitea', open_authoring: true },
        });
        vi.mocked(fetchAPI).mockImplementation(async (path) => {
          if (path === '/settings/api') {
            return { max_response_items: 50 };
          }

          if (path.includes('/labels?')) {
            return LABELS;
          }

          if (path.includes('/pulls?') && path.includes('base_branch=')) {
            // The configured repository’s own one is the labelled list’s to take, one to another
            // branch slipped through an instance that ignores the filter, and one is a code change
            return [
              { number: 7, head: forkItem.head, base: forkItem.base },
              { number: 8, head: { ...forkItem.head, ref: 'feature/x' }, base: forkItem.base },
              { number: 1, head: createItem().head, base: createItem().base },
              { number: 9, head: forkItem.head, base: { ref: 'develop', repo_id: 1 } },
            ];
          }

          if (path.includes('/pulls?')) {
            return [{ number: 1 }];
          }

          if (path.includes('/files?') || path.includes('/contents/')) {
            return path.includes('/files?') ? [] : {};
          }

          const [, number] = path.match(/\/pulls\/(\d+)$/) ?? [];

          return { 1: createItem(), 7: forkItem }[Number(number)];
        });

        const result = await fetchLabelledPullRequests();

        expect(fetchAPI).toHaveBeenCalledWith(
          `${REPO_PATH}/pulls?state=open&sort=recentupdate&base_branch=main&page=1&limit=50`,
        );
        expect(result.map(({ branch }) => branch).sort()).toEqual([
          'alice/website:cms/alice/website/posts/hello',
          'cms/posts/hello',
        ]);
        // Only the ones for an entry are read again on their own
        expect(fetchAPI).not.toHaveBeenCalledWith(`${REPO_PATH}/pulls/8`);
        expect(fetchAPI).not.toHaveBeenCalledWith(`${REPO_PATH}/pulls/9`);
      });

      test('leaves a labelled one out without Open Authoring', async () => {
        mockList({
          list: [{ number: 7 }],
          pulls: { 7: { ...forkItem, labels: [{ name: 'sveltia-cms/draft' }] } },
        });

        await expect(fetchLabelledPullRequests()).resolves.toEqual([]);
        expect(fetchAPI).not.toHaveBeenCalledWith(expect.stringContaining('base_branch='));
      });
    });

    test('sorts the pull requests by the last update, newest first', async () => {
      mockList({
        list: [{ number: 1 }, { number: 2 }],
        pulls: {
          1: createItem(),
          2: createItem({
            id: 901,
            number: 2,
            labels: [{ name: 'decap-cms/pending_publish' }],
            updated_at: '2026-01-03T00:00:00Z',
          }),
        },
      });

      const result = await fetchLabelledPullRequests();

      expect(result.map(({ number }) => number)).toEqual([2, 1]);
    });
  });

  describe('savePullRequest', () => {
    const args = /** @type {any} */ ({
      changes: [],
      options: { commitType: 'create' },
      branch: 'cms/posts/hello',
      title: 'Create Post “hello”',
      status: 'draft',
    });

    test('lets the commit create the branch on the first save', async () => {
      vi.mocked(commitChanges).mockResolvedValue({ sha: 'def', files: {} });

      vi.mocked(fetchAPI).mockImplementation(async (path) =>
        path.endsWith('/labels')
          ? [{ name: 'sveltia-cms/draft' }]
          : {
              id: 900,
              number: 5,
              created_at: '2026-01-01T00:00:00Z',
              updated_at: '2026-01-01T00:00:00Z',
            },
      );

      const result = await savePullRequest(args);

      expect(commitChanges).toHaveBeenCalledWith([], {
        commitType: 'create',
        branch: 'cms/posts/hello',
        startBranch: 'main',
      });

      expect(result.pullRequest.number).toBe(5);
    });

    test('reads the SHAs from the configured branch before it exists', async () => {
      vi.mocked(commitChanges).mockResolvedValue({ sha: 'def', files: {} });

      vi.mocked(fetchAPI).mockImplementation(async (path) => {
        const response = answerTreeRequest(path, { 'content/posts/hello.md': 'main-sha' });

        if (response) {
          return response;
        }

        if (path.endsWith('/labels')) {
          return [{ name: 'sveltia-cms/draft' }];
        }

        return {
          id: 900,
          number: 5,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        };
      });

      await savePullRequest({
        ...args,
        changes: [{ action: 'delete', path: 'content/posts/hello.md' }],
      });

      expect(fetchAPI).toHaveBeenCalledWith(`${REPO_PATH}/branches/main`);

      expect(commitChanges).toHaveBeenCalledWith(
        [{ action: 'delete', path: 'content/posts/hello.md', previousSha: 'main-sha' }],
        expect.anything(),
      );
    });

    describe('onto an existing pull request', () => {
      const pullRequest = /** @type {any} */ ({
        number: 5,
        branch: 'cms/posts/hello',
        headSHA: 'head1',
      });

      /**
       * Mock the REST API, reporting the given branch head and blob SHA.
       * @param {string | undefined} head Commit the branch points at, `undefined` if it’s gone.
       */
      const mockBranch = (head) => {
        vi.mocked(fetchAPI).mockImplementation(async (path) => {
          if (path.includes('/branches/')) {
            if (!head) {
              throw new Error('Not Found', { cause: { status: 404 } });
            }

            return { commit: { id: head } };
          }

          return answerTreeRequest(path, { 'content/posts/hello.md': 'head-sha' }) ?? {};
        });
      };

      test('commits with the SHAs at the head commit on record', async () => {
        mockBranch('head1');
        vi.mocked(commitChanges).mockResolvedValue({ sha: 'def', files: {} });

        const result = await savePullRequest({
          ...args,
          pullRequest,
          changes: [{ action: 'update', path: 'content/posts/hello.md', previousSha: 'stale' }],
        });

        expect(fetchAPI).toHaveBeenCalledWith(`${REPO_PATH}/branches/cms/posts/hello`);
        // A push that lands in the last moment and touches the file makes the instance refuse the
        // save, rather than having it go on top unseen
        expect(fetchAPI).toHaveBeenCalledWith(`${REPO_PATH}/git/trees/head1?page=1`);
        expect(commitChanges).toHaveBeenCalledWith(
          [{ action: 'update', path: 'content/posts/hello.md', previousSha: 'head-sha' }],
          // The head goes along to tell a commit that lands after a failed request from another
          { commitType: 'create', branch: 'cms/posts/hello', headOid: 'head1' },
        );
        expect(result.pullRequest).toBe(pullRequest);
      });

      test('commits onto a contributor’s branch in their fork', async () => {
        const branch = 'alice/website:cms/alice/website/posts/hello';

        mockBranch('head1');
        vi.mocked(commitChanges).mockResolvedValue({ sha: 'def', files: {} });

        await savePullRequest({
          ...args,
          branch,
          pullRequest: {
            ...pullRequest,
            branch,
            fork: { owner: 'alice', repo: 'website', editable: true },
          },
          changes: [{ action: 'update', path: 'content/posts/hello.md', previousSha: 'stale' }],
        });

        // The branch and the files are read in the fork, by the branch’s own name there
        expect(fetchAPI).toHaveBeenCalledWith(
          '/repos/alice/website/branches/cms/alice/website/posts/hello',
        );
        expect(fetchAPI).toHaveBeenCalledWith('/repos/alice/website/git/trees/head1?page=1');
        expect(commitChanges).toHaveBeenCalledWith(
          [{ action: 'update', path: 'content/posts/hello.md', previousSha: 'head-sha' }],
          { commitType: 'create', branch, headOid: 'head1' },
        );
      });

      test('refuses to commit to a contributor’s branch they don’t let maintainers edit', async () => {
        await expect(
          savePullRequest({
            ...args,
            pullRequest: {
              ...pullRequest,
              fork: { owner: 'alice', repo: 'website', editable: false },
            },
          }),
        ).rejects.toThrow('Failed to save the changes.');
        expect(fetchAPI).not.toHaveBeenCalled();
        expect(commitChanges).not.toHaveBeenCalled();
      });

      test('records the deletion group in the pull request', async () => {
        mockBranch('head1');
        vi.mocked(commitChanges).mockResolvedValue({ sha: 'def', files: {} });

        const result = await savePullRequest({ ...args, pullRequest, deletionGroup: 'group-1' });

        expect(fetchAPI).toHaveBeenCalledWith(`${REPO_PATH}/pulls/5`, {
          method: 'PATCH',
          body: { body: '<!-- sveltia-cms:deletion-group=group-1 -->' },
        });
        expect(result.pullRequest).toEqual({
          ...pullRequest,
          description: '<!-- sveltia-cms:deletion-group=group-1 -->',
        });
      });

      test('refuses to save onto a branch that has moved on from the commit on record', async () => {
        // The instance can’t be told which commit to go on top of, so whatever was pushed since —
        // which the board may not have shown — would go out with the save
        mockBranch('head2');

        const error = await savePullRequest({ ...args, pullRequest }).catch((ex) => ex);

        expect(error.message).toBe('The workflow branch has moved since the entry was loaded.');
        expect(error.cause.message).toBe('save_conflict.branch_moved');
        expect(commitChanges).not.toHaveBeenCalled();
      });

      test('refuses to save without a head commit on record', async () => {
        mockBranch('head1');

        const error = await savePullRequest({
          ...args,
          pullRequest: { ...pullRequest, headSHA: undefined },
        }).catch((ex) => ex);

        expect(error.cause.message).toBe('save_conflict.branch_moved');
        expect(commitChanges).not.toHaveBeenCalled();
      });

      test('says so in words when the branch is gone', async () => {
        mockBranch(undefined);

        const error = await savePullRequest({ ...args, pullRequest }).catch((ex) => ex);

        expect(error.message).toBe('Failed to save the changes.');
        expect(error.cause.message).toBe(
          'branch_not_found:{"repo":"repo","branch":"cms/posts/hello"}',
        );
        expect(commitChanges).not.toHaveBeenCalled();
      });

      test('passes on a failure to look the branch up', async () => {
        const failure = new Error('Server', { cause: { status: 500 } });

        vi.mocked(fetchAPI).mockRejectedValue(failure);

        await expect(savePullRequest({ ...args, pullRequest })).rejects.toBe(failure);
        expect(commitChanges).not.toHaveBeenCalled();
      });
    });

    /** Gitea/Forgejo’s response to `new_branch` when the branch already exists. */
    const branchExists = new Error('branch already exists [name: cms/posts/hello]', {
      cause: { status: 422 },
    });

    /**
     * Mock the REST API for a save that has to sort out a leftover branch.
     * @param {any[]} openPullRequests Open pull requests the instance lists.
     */
    const mockLeftoverBranch = (openPullRequests) => {
      vi.mocked(fetchAPI).mockImplementation(async (path, options) => {
        if (path === '/settings/api') {
          return { max_response_items: 50 };
        }

        if (path.includes('/pulls?')) {
          return openPullRequests;
        }

        if (options?.method === 'DELETE') {
          return new Response();
        }

        if (path.endsWith('/labels')) {
          return [{ name: 'sveltia-cms/draft' }];
        }

        return {
          id: 900,
          number: 5,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        };
      });
    };

    test('starts over from the configured branch when the branch was left over', async () => {
      vi.mocked(commitChanges)
        .mockRejectedValueOnce(branchExists)
        .mockResolvedValueOnce({ sha: 'def', files: {} });
      mockLeftoverBranch([
        { number: 3, head: { ref: 'cms/posts/other', repo_id: 1 }, base: { repo_id: 1 } },
      ]);

      const result = await savePullRequest(args);

      // The branch is left over from a pull request closed on the instance rather than discarded
      // in the CMS. Starting from it as it stands would carry that work into the new pull request,
      // so it’s deleted and created afresh from the configured branch by the retried commit
      expect(fetchAPI).toHaveBeenNthCalledWith(
        2,
        `${REPO_PATH}/pulls?state=open&sort=recentupdate&page=1&limit=50`,
      );
      expect(fetchAPI).toHaveBeenNthCalledWith(3, `${REPO_PATH}/branches/cms/posts/hello`, {
        method: 'DELETE',
        responseType: 'text',
      });
      expect(commitChanges).toHaveBeenCalledTimes(2);
      expect(commitChanges).toHaveBeenLastCalledWith([], {
        commitType: 'create',
        branch: 'cms/posts/hello',
        startBranch: 'main',
      });
      expect(result.pullRequest.number).toBe(5);
    });

    test('starts over when the only open pull request comes from a fork', async () => {
      vi.mocked(commitChanges)
        .mockRejectedValueOnce(branchExists)
        .mockResolvedValueOnce({ sha: 'def', files: {} });
      // A fork can have a branch of the same name, but its pull request isn’t this branch’s, so it
      // must not pass for work in progress and keep the leftover branch alive
      mockLeftoverBranch([
        { number: 3, head: { ref: 'cms/posts/hello', repo_id: 2 }, base: { repo_id: 1 } },
      ]);

      const result = await savePullRequest(args);

      expect(fetchAPI).toHaveBeenNthCalledWith(3, `${REPO_PATH}/branches/cms/posts/hello`, {
        method: 'DELETE',
        responseType: 'text',
      });
      expect(result.pullRequest.number).toBe(5);
    });

    test('starts over when the instance reports no head repository', async () => {
      vi.mocked(commitChanges)
        .mockRejectedValueOnce(branchExists)
        .mockResolvedValueOnce({ sha: 'def', files: {} });
      // The head repository has been deleted, so there’s nothing to trust the branch name against
      mockLeftoverBranch([
        { number: 3, head: { ref: 'cms/posts/hello', repo_id: -1 }, base: { repo_id: 1 } },
      ]);

      await savePullRequest(args);

      expect(fetchAPI).toHaveBeenNthCalledWith(
        3,
        `${REPO_PATH}/branches/cms/posts/hello`,
        expect.objectContaining({ method: 'DELETE' }),
      );
    });

    test('refuses to save onto a branch that has an open pull request the load missed', async () => {
      vi.mocked(commitChanges).mockRejectedValueOnce(branchExists);
      mockLeftoverBranch([
        { number: 7, head: { ref: 'cms/posts/hello', repo_id: 1 }, base: { repo_id: 1 } },
      ]);

      // The pull request has lost its label, sits beyond the number fetched, goes to another
      // branch, or was never the CMS’s. Committing onto it would take whatever else it holds along
      // with the entry, unseen, and deleting the branch would close it
      const error = await savePullRequest(args).catch((ex) => ex);

      expect(error.message).toBe('The workflow branch is in use by another pull request.');
      expect(error.cause.message).toBe('workflow.branch_in_use:{"number":"#7"}');

      expect(fetchAPI).not.toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ method: 'DELETE' }),
      );
      expect(commitChanges).toHaveBeenCalledTimes(1);
    });

    test('rethrows a commit failure that isn’t about the branch existing', async () => {
      vi.mocked(commitChanges).mockRejectedValue(
        new Error('Forbidden', { cause: { status: 403 } }),
      );

      await expect(savePullRequest(args)).rejects.toThrow('Forbidden');
      expect(fetchAPI).not.toHaveBeenCalled();
    });
  });

  describe('updateStatus', () => {
    const pullRequest = /** @type {any} */ ({
      number: 1,
      title: 'Create Post “hello”',
      status: 'draft',
    });

    beforeEach(() => {
      vi.mocked(fetchAPI).mockImplementation(async (path, options) =>
        path.endsWith('/labels') && options?.method === undefined
          ? [{ name: 'sveltia-cms/draft' }]
          : [{ name: 'sveltia-cms/pending_publish' }],
      );
    });

    test('swaps the label and drops the WIP prefix', async () => {
      const result = await updateStatus(pullRequest, 'pending_publish');

      expect(fetchAPI).toHaveBeenNthCalledWith(2, `${REPO_PATH}/issues/1/labels`, {
        method: 'PUT',
        body: { labels: ['sveltia-cms/pending_publish'] },
      });

      expect(fetchAPI).toHaveBeenNthCalledWith(3, `${REPO_PATH}/pulls/1`, {
        method: 'PATCH',
        body: { title: 'Create Post “hello”' },
      });

      expect(result.status).toBe('pending_publish');
    });

    test('leaves the title alone between the review stages', async () => {
      await updateStatus({ ...pullRequest, status: 'pending_review' }, 'pending_publish');

      expect(fetchAPI).toHaveBeenCalledTimes(2);
    });

    test('adds the WIP prefix when going back to the draft status', async () => {
      vi.mocked(fetchAPI).mockImplementation(async (path, options) =>
        path.endsWith('/labels') && options?.method === undefined
          ? [{ name: 'sveltia-cms/pending_review' }]
          : [{ name: 'sveltia-cms/draft' }],
      );

      await updateStatus({ ...pullRequest, status: 'pending_review' }, 'draft');

      expect(getRequestBody(2)).toEqual({ title: 'WIP: Create Post “hello”' });
    });
  });

  describe('fetchMergeState', () => {
    const pullRequest = /** @type {any} */ ({
      number: 1,
      branch: 'cms/posts/hello',
      headSHA: 'abc123',
      files: [],
    });

    /**
     * Create a changed file as returned by the REST API, listed at the given commit.
     * @param {string} filename File path.
     * @param {string} status File status.
     * @param {object} [options] Options.
     * @param {string} [options.ref] Commit the file was listed at.
     * @param {string} [options.previous] Path a renamed file had before.
     * @returns {any} Changed file.
     */
    const createFile = (filename, status, { ref = 'abc123', previous } = {}) => ({
      filename,
      status,
      previous_filename: previous,
      contents_url: `https://gitea.com/api/v1/repos/owner/repo/contents/${filename}?ref=${ref}`,
    });

    /**
     * Get the files there were before the given changes.
     * @param {Record<string, [string, string]>} files Files at the head commit.
     * @param {any[]} list Changed files as returned by the REST API.
     * @returns {Record<string, [string, string]>} Files.
     */
    const getFilesBefore = (files, list) => {
      /** @type {Map<string, [string, string]>} */
      const before = new Map(Object.entries(files));

      list.forEach(({ filename, status, previous_filename: previous }) => {
        before.delete(filename);

        if (!['added', 'copied', 'renamed'].includes(status)) {
          before.set(filename, ['100644', 'before']);
        }

        if (previous) {
          before.set(previous, ['100644', 'before']);
        }
      });

      return Object.fromEntries(before);
    };

    /**
     * Mock the REST API for a merge state read.
     * @param {object} args Arguments.
     * @param {any} [args.item] Pull request.
     * @param {any[][]} [args.lists] Changed file lists returned one read after another, the last
     * one repeated.
     * @param {Record<string, [string, string]>} [args.files] Files at the head commit.
     * @param {Record<string, [string, string]>} [args.baseFiles] Files at the merge base. By
     * default, they’re worked out from the last changed file list, for it to be accurate.
     * @param {Record<string, string[]>} [args.history] Parents of each commit, the latest first.
     * @param {(path: string) => any} [args.answer] Answer to a request other than the defaults,
     * which returns `undefined` for the rest.
     */
    const mockMergeState = ({
      item = createItem(),
      lists = [],
      files: headFiles,
      baseFiles,
      history = { abc123: ['merge111'], base000: ['merge111'], merge111: [] },
      answer,
    }) => {
      let read = 0;
      const lastList = lists.at(-1) ?? [];

      const files =
        headFiles ??
        Object.fromEntries(
          lastList
            .filter(({ status }) => status !== 'deleted')
            .map(({ filename }) => [filename, ['100644', 'a']]),
        );

      const readTree = createTreeReader({
        abc123: files,
        merge111: baseFiles ?? getFilesBefore(files, lastList),
      });

      vi.mocked(fetchAPI).mockImplementation(async (path) => {
        const answered = answer?.(path);

        if (answered !== undefined) {
          return answered;
        }

        if (path === '/settings/api') {
          return { max_response_items: 50 };
        }

        if (path.includes('/files?')) {
          const list = lists[Math.min(read, lists.length - 1)];

          read += 1;

          return list;
        }

        if (path.includes('/git/trees/')) {
          return readTree(path);
        }

        if (path === `${REPO_PATH}/branches/main`) {
          return { commit: { id: 'base000' } };
        }

        if (path.includes('/tags/') || path.includes('/branches/') || path.includes('/refs/')) {
          return fail();
        }

        if (path.includes('/commits?')) {
          const commits = Object.entries(history).map(([sha, parents]) => ({
            sha,
            parents: parents.map((parent) => ({ sha: parent })),
          }));

          return commits.slice(commits.findIndex(({ sha }) => path.includes(`sha=${sha}&`)));
        }

        return item;
      });
    };

    test('lists the files changed as of the head commit, with their modes', async () => {
      mockMergeState({
        lists: [
          [
            createFile('content/posts/hello.md', 'changed'),
            createFile('content/posts/new.md', 'added'),
            createFile('content/posts/gone.md', 'deleted'),
            createFile('content/posts/moved.md', 'renamed', { previous: 'content/posts/old.md' }),
            createFile('content/posts/copy.md', 'copied'),
            createFile('static/image.png', 'unchanged'),
            createFile('link', 'changed'),
          ],
        ],
        files: {
          'content/posts/hello.md': ['100644', 'a'],
          'content/posts/new.md': ['100755', 'b'],
          'content/posts/moved.md': ['100644', 'c'],
          'content/posts/copy.md': ['100644', 'd'],
          'static/image.png': ['160000', 'e'],
          link: ['120000', 'f'],
        },
      });

      await expect(fetchMergeState(pullRequest)).resolves.toEqual({
        headSHA: 'abc123',
        onConfiguredBranches: true,
        files: [
          { path: 'content/posts/hello.md', status: 'modified', mode: '100644' },
          { path: 'content/posts/new.md', status: 'added', mode: '100755' },
          { path: 'content/posts/gone.md', status: 'removed', mode: undefined },
          {
            path: 'content/posts/moved.md',
            status: 'renamed',
            previousPath: 'content/posts/old.md',
            mode: '100644',
          },
          { path: 'content/posts/copy.md', status: 'added', mode: '100644' },
          { path: 'static/image.png', status: 'modified', mode: '160000' },
          { path: 'link', status: 'modified', mode: '120000' },
        ],
        complete: true,
        mergeBaseSHA: 'merge111',
      });

      // The tree of the head commit is listed, then each folder by its own SHA
      expect(fetchAPI).toHaveBeenCalledWith(`${REPO_PATH}/git/trees/abc123?page=1`);
      expect(fetchAPI).toHaveBeenCalledWith(`${REPO_PATH}/tags/main`);
      expect(fetchAPI).not.toHaveBeenCalledWith(expect.stringContaining('/contents'));
      // This takes names, and can compare a tag or branch named like a commit SHA instead
      expect(fetchAPI).not.toHaveBeenCalledWith(expect.stringContaining('/compare/'));
    });

    describe('with files shown', () => {
      const path = 'content/posts/hello.md';
      const shown = { path, sha: 'a', size: 1, deleted: false };
      /** @type {Record<string, [string, string]>} */
      const files = { [path]: ['100644', 'a'] };

      test.each([
        ['it’s the one at the head commit', [shown], files],
        ['it has just been committed and has no SHA', [{ ...shown, sha: '' }], files],
        ['it’s gone from the head commit', [{ ...shown, sha: '', deleted: true }], {}],
      ])('accepts a file when %s', async (_label, shownFiles, headFiles) => {
        mockMergeState({
          lists: [[createFile(path, path in headFiles ? 'changed' : 'deleted')]],
          files: headFiles,
        });

        await expect(fetchMergeState({ ...pullRequest, files: shownFiles })).resolves.toMatchObject(
          { complete: true },
        );
      });

      test.each([
        ['another version was shown', [{ ...shown, sha: 'b' }], files],
        ['it was shown as deleted', [{ ...shown, sha: '', deleted: true }], files],
        ['it isn’t at the head commit', [shown], {}],
      ])('refuses a file when %s', async (_label, shownFiles, headFiles) => {
        mockMergeState({ lists: [[createFile(path, 'changed')]], files: headFiles });

        await expect(fetchMergeState({ ...pullRequest, files: shownFiles })).rejects.toMatchObject({
          message: 'publish_refused',
          cause: { reason: 'entry_changed', paths: [] },
        });
      });
    });

    test('accepts a pull request that only removes files', async () => {
      mockMergeState({ lists: [[createFile('content/posts/gone.md', 'deleted')]] });

      await expect(fetchMergeState(pullRequest)).resolves.toMatchObject({ complete: true });
    });

    describe('with the list checked against the commits', () => {
      const path = 'content/posts/hello.md';
      /** @type {Record<string, [string, string]>} */
      const files = { [path]: ['100644', 'a'], 'content/x.md': ['100644', 'x'] };
      /** @type {Record<string, [string, string]>} */
      const baseFiles = { [path]: ['100644', 'b'], 'content/x.md': ['100644', 'x'] };

      test.each([
        [
          'leaves out an added file',
          [createFile(path, 'changed')],
          { files: { ...files, '.gitea/workflows/x.yml': ['100644', 'y'] } },
        ],
        [
          'leaves out a file put back to an earlier version',
          [createFile(path, 'changed')],
          { files: { ...files, 'content/x.md': ['100644', 'old'] } },
        ],
        [
          'leaves out a removed file',
          [createFile(path, 'changed')],
          { files: { [path]: files[path] } },
        ],
        [
          // Gitea does this, up to at least 29
          'leaves out a file replaced with a submodule',
          [createFile(path, 'changed')],
          { files: { ...files, 'content/x.md': ['160000', 'x'] } },
        ],
        ['is empty', [], {}],
        [
          'names a file that hasn’t changed',
          [createFile(path, 'changed'), createFile('content/x.md', 'changed')],
          {},
        ],
        ['names another file', [createFile('content/x.md', 'changed')], {}],
        ['gives a changed file as added', [createFile(path, 'added')], {}],
      ])('can’t vouch for a list that %s', async (_label, list, overrides) => {
        mockMergeState({
          lists: [list],
          files,
          baseFiles,
          .../** @type {any} */ (overrides),
          /**
           * Confirm the commit of an empty list.
           * @param {string} requestPath Request path.
           * @returns {any} References.
           */
          answer: (requestPath) =>
            requestPath.endsWith('/git/refs/pull/1/head')
              ? [{ ref: 'refs/pull/1/head', object: { sha: 'abc123' } }]
              : undefined,
        });

        await expect(fetchMergeState(pullRequest)).resolves.toMatchObject({ complete: false });
      });

      test('accepts a file turned into a symbolic link, which is listed twice', async () => {
        mockMergeState({
          lists: [[createFile(path, 'deleted'), createFile(path, 'added')]],
          files: { [path]: ['120000', 'a'] },
          baseFiles: { [path]: ['100644', 'b'] },
        });

        await expect(fetchMergeState(pullRequest)).resolves.toMatchObject({ complete: true });
      });

      test('accepts the list of a pull request already merged on the instance', async () => {
        mockMergeState({
          lists: [[createFile(path, 'changed')]],
          history: { base000: ['merge111', 'abc123'], abc123: ['merge111'], merge111: [] },
        });

        await expect(fetchMergeState(pullRequest)).resolves.toMatchObject({
          complete: true,
          mergeBaseSHA: 'abc123',
        });
      });

      test('can’t vouch for a list without a merge base to compare with', async () => {
        mockMergeState({
          lists: [[createFile(path, 'changed')]],
          history: { abc123: [], base000: [] },
        });

        const state = await fetchMergeState(pullRequest);

        expect(state.complete).toBe(false);
        expect(state.mergeBaseSHA).toBeUndefined();
      });
    });

    test.each([
      ['a tag', '/tags/main', { name: 'main' }, 'refs/tags/main'],
      [
        'another reference',
        '/git/refs/main',
        [{ ref: 'refs/main', object: { sha: 'abc123' } }],
        'refs/main',
      ],
    ])(
      'can’t vouch for the list with %s named like the base branch',
      async (_type, suffix, response, conflictingRef) => {
        mockMergeState({
          lists: [[createFile('content/posts/hello.md', 'changed')]],
          /**
           * Find the reference.
           * @param {string} path Request path.
           * @returns {any} Response.
           */
          answer: (path) => (path === `${REPO_PATH}${suffix}` ? response : undefined),
        });

        await expect(fetchMergeState(pullRequest)).resolves.toEqual({
          headSHA: 'abc123',
          onConfiguredBranches: true,
          files: [],
          complete: false,
          conflictingRef,
        });

        expect(fetchAPI).not.toHaveBeenCalledWith(expect.stringContaining('/files?'));
      },
    );

    test('doesn’t mistake a reference that only starts with the same name for the branch', async () => {
      mockMergeState({
        lists: [[createFile('content/posts/hello.md', 'changed')]],
        /**
         * Answer the reference lookup, which goes by the prefix.
         * @param {string} path Request path.
         * @returns {any} References.
         */
        answer: (path) =>
          path === `${REPO_PATH}/git/refs/main`
            ? [{ ref: 'refs/main/old', object: { sha: 'abc123' } }]
            : undefined,
      });

      const state = await fetchMergeState(pullRequest);

      expect(state.conflictingRef).toBeUndefined();
      expect(state.complete).toBe(true);
    });

    test('throws when the tag can’t be looked up', async () => {
      mockMergeState({
        /**
         * Fail the tag lookup.
         * @param {string} path Request path.
         * @returns {any} Nothing.
         */
        answer: (path) => (path.includes('/tags/') ? fail(500) : undefined),
      });

      await expect(fetchMergeState(pullRequest)).rejects.toThrow('Server Error');
    });

    test('goes by its own merge base rather than the one the instance reports', async () => {
      // Gitea 1.24 stores a commit of the pull request when the branch is pushed to while a tag has
      // the base branch’s name, and keeps it after the tag is deleted
      mockMergeState({
        item: createItem({ merge_base: 'abc123' }),
        lists: [[createFile('content/posts/hello.md', 'changed')]],
      });

      await expect(fetchMergeState(pullRequest)).resolves.toMatchObject({
        complete: true,
        mergeBaseSHA: 'merge111',
      });
    });

    test('waits for the list to catch up with the head commit', async () => {
      vi.useFakeTimers();

      try {
        mockMergeState({
          lists: [
            // The instance hasn’t moved its reference to the latest commit yet
            [createFile('content/posts/hello.md', 'changed', { ref: 'old456' })],
            [],
            [
              createFile('content/posts/hello.md', 'changed'),
              createFile('.github/workflows/x.yml', 'added'),
            ],
          ],
        });

        const promise = fetchMergeState(pullRequest);

        await vi.runAllTimersAsync();

        const state = await promise;

        expect(state.complete).toBe(true);
        expect(state.files.map(({ path }) => path)).toEqual([
          'content/posts/hello.md',
          '.github/workflows/x.yml',
        ]);
      } finally {
        vi.useRealTimers();
      }
    });

    test('can’t vouch for a list that never catches up', async () => {
      vi.useFakeTimers();

      try {
        mockMergeState({
          lists: [[createFile('content/posts/hello.md', 'changed', { ref: 'old456' })]],
        });

        const promise = fetchMergeState(pullRequest);

        await vi.runAllTimersAsync();

        await expect(promise).resolves.toMatchObject({ complete: false });

        expect(
          vi.mocked(fetchAPI).mock.calls.filter(([path]) => path.includes('/files?')),
        ).toHaveLength(10);
      } finally {
        vi.useRealTimers();
      }
    });

    test('can’t vouch for a list with a link it can’t read', async () => {
      vi.useFakeTimers();

      try {
        mockMergeState({
          lists: [[{ filename: 'content/posts/hello.md', status: 'changed', contents_url: '/' }]],
        });

        const promise = fetchMergeState(pullRequest);

        await vi.runAllTimersAsync();

        await expect(promise).resolves.toMatchObject({ complete: false });
      } finally {
        vi.useRealTimers();
      }
    });

    test('takes an empty list once the reference confirms the head commit', async () => {
      mockMergeState({
        lists: [[]],
        /**
         * Answer the pull request’s reference.
         * @param {string} path Request path.
         * @returns {any} References.
         */
        answer: (path) =>
          path.endsWith('/git/refs/pull/1/head')
            ? [{ ref: 'refs/pull/1/head', object: { sha: 'abc123' } }]
            : undefined,
      });

      await expect(fetchMergeState(pullRequest)).resolves.toEqual({
        headSHA: 'abc123',
        onConfiguredBranches: true,
        files: [],
        complete: true,
        mergeBaseSHA: 'merge111',
      });
    });

    test('can’t vouch for a list cut short by the page cap', async () => {
      const page = Array.from({ length: 50 }, (_, index) =>
        createFile(`content/posts/${index}.md`, 'changed'),
      );

      mockMergeState({ lists: [page] });

      await expect(fetchMergeState(pullRequest)).resolves.toMatchObject({ complete: false });
    });

    test.each([
      [
        'goes to another branch',
        { base: { ref: 'develop', repo_id: 1, repo: { full_name: 'owner/repo' } } },
      ],
      ['comes from a fork', { head: { ref: 'cms/posts/hello', sha: 'abc123', repo_id: 2 } }],
    ])(
      'reports a pull request that %s as off the configured branches',
      async (_label, overrides) => {
        mockMergeState({ item: createItem(overrides) });

        await expect(fetchMergeState(pullRequest)).resolves.toEqual({
          headSHA: 'abc123',
          onConfiguredBranches: false,
          files: [],
          complete: false,
        });

        expect(fetchAPI).toHaveBeenCalledTimes(1);
      },
    );

    test('lists nothing when the branch has moved on from the commit on record', async () => {
      // The check refuses a moved branch outright, so there’s no waiting for a list of a commit
      // that won’t be merged
      mockMergeState({ lists: [[createFile('content/posts/hello.md', 'changed')]] });

      await expect(fetchMergeState({ ...pullRequest, headSHA: 'old456' })).resolves.toEqual({
        headSHA: 'abc123',
        onConfiguredBranches: true,
        files: [],
        complete: true,
      });

      expect(fetchAPI).toHaveBeenCalledTimes(1);
    });

    test('takes a renamed repository’s pull request as on the configured branches', async () => {
      // The instance redirects the configured name to the new one, which the pull request carries
      mockMergeState({
        item: createItem({ base: { ref: 'main', repo_id: 1, repo: { full_name: 'owner/new' } } }),
        lists: [[createFile('content/posts/hello.md', 'changed')]],
      });

      await expect(fetchMergeState(pullRequest)).resolves.toMatchObject({
        onConfiguredBranches: true,
        complete: true,
      });
    });

    test('reports a pull request without a head commit as off the configured branches', async () => {
      mockMergeState({ item: createItem({ head: { ref: 'cms/posts/hello', repo_id: 1 } }) });

      await expect(fetchMergeState(pullRequest)).resolves.toMatchObject({
        headSHA: undefined,
        onConfiguredBranches: false,
      });
    });
  });

  describe('fetchUnchangedPaths', () => {
    /**
     * Get the files of one side of {@link PATH_STATES}.
     * @param {number} side `0` for the base branch, `1` for the head commit.
     * @param {string} [prefix] Folder to put the files in.
     * @returns {Record<string, [string, string]>} Files.
     */
    const getFiles = (side, prefix = '') =>
      Object.fromEntries(
        Object.entries(PATH_STATES).flatMap(([path, sides]) => {
          const file = sides[side];

          return file ? [[`${prefix}${path}`, file]] : [];
        }),
      );

    /**
     * Mock the REST API, with the base branch at `base000`.
     * @param {(path: string) => any} readTree Answer to a tree request.
     * @param {string} [branch] Name of the base branch.
     */
    const mockTrees = (readTree, branch = 'main') => {
      vi.mocked(fetchAPI).mockImplementation(async (path) =>
        path === `${REPO_PATH}/branches/${branch}` ? { commit: { id: 'base000' } } : readTree(path),
      );
    };

    /**
     * Get the tree requests made.
     * @returns {string[]} Request paths.
     */
    const getTreeRequests = () =>
      vi
        .mocked(fetchAPI)
        .mock.calls.map(([path]) => path)
        .filter((path) => path.includes('/git/trees/'));

    test.each([
      ['at the root', '', 2],
      ['in a nested folder', 'content/posts/', 6],
    ])('compares the mode and SHA of each tree entry %s', async (_label, prefix, requestCount) => {
      mockTrees(createTreeReader({ base000: getFiles(0, prefix), abc123: getFiles(1, prefix) }));

      await expect(
        fetchUnchangedPaths({
          headSHA: 'abc123',
          paths: Object.keys(PATH_STATES).map((path) => `${prefix}${path}`),
        }),
      ).resolves.toEqual({
        identical: UNCHANGED_PATHS.identical.map((path) => `${prefix}${path}`),
        missing: UNCHANGED_PATHS.missing.map((path) => `${prefix}${path}`),
      });

      expect(getTreeRequests()).toHaveLength(requestCount);
    });

    test('fetches a folder that is the same in both commits once', async () => {
      /** @type {Record<string, [string, string]>} */
      const files = { 'content/a.md': ['100644', 'a'] };

      mockTrees(createTreeReader({ base000: files, abc123: files }));

      await expect(
        fetchUnchangedPaths({ headSHA: 'abc123', paths: ['content/a.md'] }),
      ).resolves.toEqual({ identical: ['content/a.md'], missing: [] });

      expect(getTreeRequests()).toEqual([
        `${REPO_PATH}/git/trees/base000?page=1`,
        `${REPO_PATH}/git/trees/abc123?page=1`,
        `${REPO_PATH}/git/trees/tree1?page=1`,
      ]);
    });

    test('tells an executable file from a regular one', async () => {
      mockTrees(
        createTreeReader({
          base000: { 'a.sh': ['100644', 'a'] },
          abc123: { 'a.sh': ['100755', 'a'] },
        }),
      );

      await expect(fetchUnchangedPaths({ headSHA: 'abc123', paths: ['a.sh'] })).resolves.toEqual({
        identical: [],
        missing: [],
      });
    });

    test('takes a file in a missing folder, or under a non-folder, as missing', async () => {
      /** @type {Record<string, [string, string]>} */
      const files = {
        file: ['100644', 'a'],
        link: ['120000', 'b'],
        module: ['160000', 'c'],
      };

      const paths = ['gone/old.md', 'file/a.md', 'link/a.md', 'module/a.md'];

      mockTrees(createTreeReader({ base000: files, abc123: files }));

      await expect(fetchUnchangedPaths({ headSHA: 'abc123', paths })).resolves.toEqual({
        identical: [],
        missing: paths,
      });

      expect(getTreeRequests()).toHaveLength(2);
    });

    test.each([
      ['reports the total', true],
      ['doesn’t report the total', false],
    ])('reads every page of a tree when the instance %s', async (_label, total) => {
      /** @type {Record<string, [string, string]>} */
      const files = { 'a.md': ['100644', 'a'], 'b.md': ['100644', 'b'], 'c.md': ['100644', 'c'] };

      mockTrees(createTreeReader({ base000: files, abc123: files }, { pageSize: 1, total }));

      await expect(fetchUnchangedPaths({ headSHA: 'abc123', paths: ['c.md'] })).resolves.toEqual({
        identical: ['c.md'],
        missing: [],
      });

      expect(getTreeRequests()).toHaveLength(6);
    });

    test('throws when the instance leaves entries out of a tree', async () => {
      instance.version = '29.0.0';
      onTestFinished(() => {
        instance.version = '';
      });
      mockTrees(() => ({ tree: [], truncated: true, total_count: 100000 }));

      await expect(fetchUnchangedPaths({ headSHA: 'abc123', paths: ['a.md'] })).rejects.toThrow(
        'too many entries',
      );
    });

    test('takes an empty tree as holding nothing', async () => {
      mockTrees(() => ({ tree: null, truncated: false }));

      await expect(fetchUnchangedPaths({ headSHA: 'abc123', paths: ['a.md'] })).resolves.toEqual({
        identical: [],
        missing: ['a.md'],
      });
    });

    test.each([404, 500])('throws when a tree request fails with %i', async (status) => {
      mockTrees(() => fail(status));

      await expect(fetchUnchangedPaths({ headSHA: 'abc123', paths: ['same.md'] })).rejects.toThrow(
        'Server Error',
      );
    });

    test.each([
      ['is gone', 404, 'Failed to retrieve the last commit hash.'],
      ['can’t be read', 500, 'Server Error'],
    ])('throws when the base branch %s', async (_label, status, message) => {
      vi.mocked(fetchAPI).mockImplementation(async () => fail(status));

      await expect(fetchUnchangedPaths({ headSHA: 'abc123', paths: ['same.md'] })).rejects.toThrow(
        message,
      );
      // No file is read by the branch name instead
      expect(fetchAPI).toHaveBeenCalledExactlyOnceWith(`${REPO_PATH}/branches/main`);
    });

    test('reads the configured repository even with a fork on record', async () => {
      forkedRepository.current = { owner: 'me', repo: 'fork' };
      mockTrees(createTreeReader({ base000: {}, abc123: {} }));

      await fetchUnchangedPaths({ headSHA: 'abc123', paths: ['same.md'] });

      expect(fetchAPI).toHaveBeenCalledWith(`${REPO_PATH}/branches/main`);
      expect(getTreeRequests()).toEqual([
        `${REPO_PATH}/git/trees/base000?page=1`,
        `${REPO_PATH}/git/trees/abc123?page=1`,
      ]);
    });

    test('compares with the base branch, which differs while a change set is open', async () => {
      Object.assign(repository, { baseBranch: 'production' });
      onTestFinished(() => {
        delete (/** @type {any} */ (repository).baseBranch);
      });
      mockTrees(createTreeReader({ base000: {}, abc123: {} }), 'production');

      await fetchUnchangedPaths({ headSHA: 'abc123', paths: ['same.md'] });

      expect(fetchAPI).toHaveBeenCalledWith(`${REPO_PATH}/branches/production`);
      expect(fetchAPI).not.toHaveBeenCalledWith(`${REPO_PATH}/branches/main`);
    });
  });

  describe('publish', () => {
    const pullRequest = /** @type {any} */ ({
      number: 1,
      branch: 'cms/posts/hello',
      title: 'Create Post',
      headSHA: 'abc123',
    });

    test('merges the pull request and deletes the branch', async () => {
      vi.mocked(fetchAPI).mockResolvedValue(new Response(null, { status: 200 }));

      await publish(pullRequest);

      expect(fetchAPI).toHaveBeenNthCalledWith(1, `${REPO_PATH}/pulls/1/merge`, {
        method: 'POST',
        responseType: 'raw',
        body: {
          Do: 'merge',
          MergeTitleField: 'Create Post',
          MergeMessageField: '',
          // The merge is pinned to the commit the entry was loaded or saved at
          head_commit_id: 'abc123',
        },
      });

      expect(fetchAPI).toHaveBeenNthCalledWith(
        2,
        `${REPO_PATH}/branches/cms/posts/hello`,
        expect.objectContaining({ method: 'DELETE' }),
      );
    });

    test('uses a squash merge when configured', async () => {
      cmsConfig.current = /** @type {any} */ ({ backend: { name: 'gitea', squash_merges: true } });
      vi.mocked(fetchAPI).mockResolvedValue(new Response(null, { status: 200 }));

      await publish(pullRequest);

      expect(getRequestBody().Do).toBe('squash');
    });

    test('falls back to a regular merge without the config', async () => {
      cmsConfig.current = undefined;
      vi.mocked(fetchAPI).mockResolvedValue(new Response(null, { status: 200 }));

      await publish(pullRequest);

      expect(getRequestBody().Do).toBe('merge');
    });

    test('takes a pull request merged since the board was loaded as done', async () => {
      vi.mocked(fetchAPI).mockImplementation(async (path, options) => {
        if (options?.method === 'POST') {
          // Everything that stops a merge, this one included, comes back as a 405
          return new Response(JSON.stringify({ message: 'PR already merged' }), { status: 405 });
        }

        // The merge check answers 204 once the pull request has been merged
        return new Response(null, { status: path.endsWith('/merge') ? 204 : 200 });
      });

      await expect(publish(pullRequest)).resolves.toBeUndefined();

      expect(fetchAPI).toHaveBeenNthCalledWith(2, `${REPO_PATH}/pulls/1/merge`, {
        responseType: 'raw',
      });

      // The branch is still worth tidying up
      expect(fetchAPI).toHaveBeenNthCalledWith(
        3,
        `${REPO_PATH}/branches/cms/posts/hello`,
        expect.objectContaining({ method: 'DELETE' }),
      );
    });

    test('reports a 405 that isn’t about the pull request being merged', async () => {
      vi.mocked(fetchAPI).mockImplementation(async (path, options) =>
        options?.method === 'POST'
          ? new Response(JSON.stringify({ message: 'PR is not ready to be merged' }), {
              status: 405,
            })
          : // The merge check answers 404 while the pull request is still open
            new Response(null, { status: 404 }),
      );

      await expect(publish(pullRequest)).rejects.toThrow('Failed to merge the pull request');
      expect(fetchAPI).toHaveBeenCalledTimes(2);
    });

    test('throws when the merge is refused, keeping the branch', async () => {
      vi.mocked(fetchAPI).mockResolvedValue(
        new Response(JSON.stringify({ message: 'Please try again later' }), { status: 409 }),
      );

      await expect(publish(pullRequest)).rejects.toThrow('Failed to merge the pull request');
      // A refusal that isn’t a 405 needs no merge check, and the branch is left alone
      expect(fetchAPI).toHaveBeenCalledTimes(1);
    });

    test('throws even when the error body cannot be parsed', async () => {
      vi.mocked(fetchAPI).mockResolvedValue(new Response('<html>', { status: 500 }));

      await expect(publish(pullRequest)).rejects.toThrow('Failed to merge the pull request');
    });
  });

  describe('approve', () => {
    test('approves the pull request pinned to its head commit', async () => {
      await approve(/** @type {any} */ ({ number: 1, headSHA: 'abc' }));

      expect(fetchAPI).toHaveBeenCalledWith(`${REPO_PATH}/pulls/1/reviews`, {
        method: 'POST',
        body: { event: 'APPROVED', commit_id: 'abc' },
      });
    });

    test('sends the text of the review', async () => {
      await approve(/** @type {any} */ ({ number: 1, headSHA: 'abc' }), 'Looks good');

      expect(fetchAPI).toHaveBeenCalledWith(`${REPO_PATH}/pulls/1/reviews`, {
        method: 'POST',
        body: { event: 'APPROVED', commit_id: 'abc', body: 'Looks good' },
      });
    });

    test.each([
      ['an approval', 21, false],
      ['a failed approval', 22, true],
    ])('reads the reviews again after %s', async (_label, number, fails) => {
      const read = vi.fn().mockResolvedValue([]);
      // Left alone long enough for what is read to be kept
      const updatedDate = new Date(0);
      /**
       * Read the reviews, unless what was read before is kept.
       * @returns {Promise<unknown>} Reviews.
       */
      const readReviews = () => readReviewsOnce({ number, key: 'k', updatedDate, read });

      await readReviews();
      await readReviews();
      expect(read).toHaveBeenCalledOnce();

      const pullRequest = /** @type {any} */ ({ number, headSHA: 'abc' });

      if (fails) {
        vi.mocked(fetchAPI).mockRejectedValueOnce(new Error('refused'));
        await expect(approve(pullRequest)).rejects.toThrow('refused');
      } else {
        await approve(pullRequest);
      }

      await readReviews();
      expect(read).toHaveBeenCalledTimes(2);
    });
  });

  describe('withdrawApproval', () => {
    beforeEach(() => {
      user.account = /** @type {any} */ ({ login: 'me' });
    });

    afterEach(() => {
      user.account = undefined;
    });

    test('deletes the user’s standing approvals of the pull request', async () => {
      vi.mocked(fetchAPI).mockImplementation(async (path) =>
        path.startsWith(`${REPO_PATH}/pulls/1/reviews?`)
          ? [
              { id: 1, state: 'APPROVED', dismissed: false, user: { login: 'me' } },
              { id: 2, state: 'APPROVED', dismissed: true, user: { login: 'me' } },
            ]
          : {},
      );

      await withdrawApproval(/** @type {any} */ ({ number: 1 }));

      expect(fetchAPI).toHaveBeenCalledWith(`${REPO_PATH}/pulls/1/reviews/1`, {
        method: 'DELETE',
        responseType: 'text',
      });
      expect(
        vi.mocked(fetchAPI).mock.calls.filter(([, options]) => options?.method === 'DELETE'),
      ).toHaveLength(1);
    });

    test('reports a refused deletion', async () => {
      vi.mocked(fetchAPI).mockImplementation(async (path, options) => {
        if (options?.method === 'DELETE') {
          // `sendRequest` throws on an error status unless the response is taken as is
          if (options.responseType === 'raw') {
            return new Response(null, { status: 403 });
          }

          throw new Error('Server responded with an error', { cause: { status: 403 } });
        }

        return path.startsWith(`${REPO_PATH}/pulls/1/reviews?`)
          ? [{ id: 1, state: 'APPROVED', dismissed: false, user: { login: 'me' } }]
          : {};
      });

      await expect(withdrawApproval(/** @type {any} */ ({ number: 1 }))).rejects.toThrow(
        'Server responded with an error',
      );
    });
  });

  describe('discard', () => {
    test('closes a pull request from a fork without deleting the contributor’s branch', async () => {
      vi.mocked(fetchAPI).mockResolvedValue({});

      await discard(
        /** @type {any} */ ({
          number: 7,
          branch: 'alice/website:cms/alice/website/posts/hello',
          fork: { owner: 'alice', repo: 'website', editable: true },
        }),
      );

      expect(fetchAPI).toHaveBeenCalledTimes(1);
      expect(fetchAPI).toHaveBeenCalledWith(`${REPO_PATH}/pulls/7`, {
        method: 'PATCH',
        body: { state: 'closed' },
      });
    });

    test('carries on when the pull request was merged since the board was loaded', async () => {
      vi.mocked(fetchAPI).mockImplementation(async (path, options) => {
        if (options?.method === 'PATCH') {
          // The instance refuses any state change on a merged pull request
          throw new Error('Server responded with an error', { cause: { status: 412 } });
        }

        return new Response(null, { status: 204 });
      });

      await expect(
        discard(/** @type {any} */ ({ number: 1, branch: 'cms/posts/hello' })),
      ).resolves.toBeUndefined();

      // There’s nothing left to close, but the branch is still worth tidying up
      expect(fetchAPI).toHaveBeenNthCalledWith(
        2,
        `${REPO_PATH}/branches/cms/posts/hello`,
        expect.objectContaining({ method: 'DELETE' }),
      );
    });

    test('reports any other refusal, leaving the branch alone', async () => {
      vi.mocked(fetchAPI).mockRejectedValue(
        new Error('Server responded with an error', { cause: { status: 403 } }),
      );

      await expect(
        discard(/** @type {any} */ ({ number: 1, branch: 'cms/posts/hello' })),
      ).rejects.toThrow('Server responded with an error');

      expect(fetchAPI).toHaveBeenCalledTimes(1);
    });

    test('closes the pull request and deletes the branch', async () => {
      await discard(/** @type {any} */ ({ number: 1, branch: 'cms/posts/hello' }));

      expect(fetchAPI).toHaveBeenNthCalledWith(1, `${REPO_PATH}/pulls/1`, {
        method: 'PATCH',
        body: { state: 'closed' },
      });

      expect(fetchAPI).toHaveBeenNthCalledWith(
        2,
        `${REPO_PATH}/branches/cms/posts/hello`,
        expect.objectContaining({ method: 'DELETE' }),
      );
    });
  });

  describe('fetchPullRequests', () => {
    test('lists the labelled pull requests in the regular flow', async () => {
      vi.mocked(fetchAPI).mockResolvedValue([]);

      await expect(fetchPullRequests()).resolves.toEqual([]);
      expect(fetchAPI).toHaveBeenCalledWith(expect.stringContaining('/labels?'));
      expect(fetchForkPullRequests).not.toHaveBeenCalled();
    });

    test('lists the fork branches for an Open Authoring contributor', async () => {
      forkedRepository.current = { owner: 'me', repo: 'repo' };
      vi.mocked(fetchForkPullRequests).mockResolvedValue([]);

      await expect(fetchPullRequests()).resolves.toEqual([]);
      expect(fetchForkPullRequests).toHaveBeenCalled();
      expect(fetchAPI).not.toHaveBeenCalled();
    });
  });

  describe('Open Authoring', () => {
    const args = /** @type {any} */ ({
      changes: [],
      options: { commitType: 'create' },
      branch: 'cms/me/repo/posts/hello',
      title: 'Create Post “hello”',
      status: 'draft',
    });

    beforeEach(() => {
      forkedRepository.current = { owner: 'me', repo: 'repo' };
    });

    test('saves a draft as a branch without a pull request', async () => {
      vi.mocked(commitChanges).mockResolvedValue({
        sha: 'def',
        date: new Date('2026-01-01T00:00:00Z'),
        files: {},
      });

      const result = await savePullRequest(args);

      // The branch is created in the fork by the commit; nothing else is requested
      expect(commitChanges).toHaveBeenCalledWith([], {
        commitType: 'create',
        branch: 'cms/me/repo/posts/hello',
        startBranch: 'main',
      });
      expect(fetchAPI).not.toHaveBeenCalled();

      expect(result.pullRequest).toEqual({
        title: 'Create Post “hello”',
        branch: 'cms/me/repo/posts/hello',
        status: 'draft',
        createdDate: new Date('2026-01-01T00:00:00Z'),
        updatedDate: new Date('2026-01-01T00:00:00Z'),
        files: [],
        canMerge: false,
      });
    });

    test('commits onto a leftover branch rather than wiping it', async () => {
      vi.mocked(commitChanges)
        .mockRejectedValueOnce(
          new Error('branch already exists [name: cms/me/repo/posts/hello]', {
            cause: { status: 422 },
          }),
        )
        .mockResolvedValueOnce({ sha: 'def', date: new Date(), files: {} });

      await savePullRequest(args);

      // A draft is a branch without a pull request, so there’s no telling a leftover from a live
      // one: the branch is kept, and nothing is looked up or deleted on the way
      expect(fetchAPI).not.toHaveBeenCalled();
      expect(commitChanges).toHaveBeenLastCalledWith([], {
        commitType: 'create',
        branch: 'cms/me/repo/posts/hello',
      });
    });

    test('opens the pull request when the status is not a draft', async () => {
      vi.mocked(commitChanges).mockResolvedValue({ sha: 'def', date: new Date(), files: {} });
      vi.mocked(fetchAPI).mockResolvedValue({
        id: 900,
        number: 5,
        html_url: 'u',
        head: { sha: 'def' },
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      });

      const result = await savePullRequest({ ...args, status: 'pending_review' });

      expect(fetchAPI).toHaveBeenCalledWith(`${REPO_PATH}/pulls`, {
        method: 'POST',
        body: expect.objectContaining({ head: 'me:cms/me/repo/posts/hello' }),
      });
      expect(result.pullRequest.number).toBe(5);
    });

    test('moves an entry between stages through the fork flow', async () => {
      const pullRequest = /** @type {any} */ ({ branch: 'cms/me/repo/posts/hello' });
      const updated = /** @type {any} */ ({ ...pullRequest, status: 'pending_review' });

      vi.mocked(updateForkStatus).mockResolvedValue(updated);

      await expect(updateStatus(pullRequest, 'pending_review')).resolves.toBe(updated);
      expect(updateForkStatus).toHaveBeenCalledWith(pullRequest, 'pending_review');
      expect(fetchAPI).not.toHaveBeenCalled();
    });

    test('refuses to publish', async () => {
      await expect(
        publish(/** @type {any} */ ({ number: 1, branch: 'cms/me/repo/posts/hello' })),
      ).rejects.toThrow('Cannot publish as an Open Authoring contributor');
      expect(fetchAPI).not.toHaveBeenCalled();
    });

    test('discards a draft that has no pull request by deleting the branch alone', async () => {
      await discard(/** @type {any} */ ({ branch: 'cms/me/repo/posts/hello' }));

      expect(fetchAPI).toHaveBeenCalledTimes(1);
      expect(fetchAPI).toHaveBeenCalledWith('/repos/me/repo/branches/cms/me/repo/posts/hello', {
        method: 'DELETE',
        responseType: 'text',
      });
    });
  });

  describe('change sets', () => {
    test('opens a pull request for the branch', async () => {
      vi.mocked(fetchAPI).mockResolvedValue({ number: 1, iid: 1, labels: [], head: {} });

      await giteaWorkflow.openRequest({ branch: 'cms/=changes/a', title: 'A' }).catch(() => {});

      expect(fetchAPI).toHaveBeenCalledWith(
        expect.stringMatching(/pulls$|merge_requests$/),
        expect.objectContaining({ method: 'POST' }),
      );
    });

    test('creates the branch from the base branch', async () => {
      vi.mocked(fetchAPI).mockResolvedValue({});
      await giteaWorkflow.createBranch('cms/=changes/a');

      expect(fetchAPI).toHaveBeenCalledWith(
        expect.stringMatching(/branches$/),
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });
});

describe('Gitea change set branch of a contributor', () => {
  test('is created in the fork, from its copy of the base branch', async () => {
    vi.clearAllMocks();
    forkedRepository.current = { owner: 'contributor', repo: 'repo' };
    vi.mocked(fetchAPI).mockResolvedValue({});

    await giteaWorkflow.createBranch('cms/=changes/a');

    expect(fetchAPI).toHaveBeenCalledWith('/repos/contributor/repo/branches', {
      method: 'POST',
      body: { new_branch_name: 'cms/=changes/a', old_ref_name: 'refs/heads/main' },
    });
    forkedRepository.current = undefined;
  });
});
