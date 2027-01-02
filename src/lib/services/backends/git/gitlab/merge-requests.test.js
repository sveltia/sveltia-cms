import { beforeEach, describe, expect, test, vi } from 'vitest';

import { isOpenAuthoringConfigured } from '$lib/services/backends/git/gitlab/fork';
import {
  createPullRequest,
  deleteBranch,
  draftTitle,
  fetchBranchHead,
  fetchMergeRequestFileContents,
  fetchMergeRequestFileList,
  fetchOpenMergeRequests,
  fetchPullRequests,
  getMergeRequestPath,
  parseDiff,
  parseForkMergeRequest,
  parseMergeRequest,
  toMergeRequest,
  updateDescription,
} from '$lib/services/backends/git/gitlab/merge-requests';
import { fetchAPI, fetchGraphQL } from '$lib/services/backends/git/shared/api';
import { dataGeneration } from '$lib/services/backends/git/shared/head';
import { MAX_REVIEW_AGE } from '$lib/services/backends/git/shared/workflow-reads';
import { cmsConfig } from '$lib/services/config';
import { parseForkBranchName } from '$lib/services/workflow/forks';
import { forkedRepository } from '$lib/services/workflow/open-authoring';

vi.mock('@sveltia/utils/misc', () => ({ sleep: vi.fn() }));
vi.mock('$lib/services/backends/git/gitlab/commits');
vi.mock('$lib/services/backends/git/gitlab/fork', () => ({
  /**
   * Resolve the project that holds the workflow branches, as the real module does.
   * @returns {any} Fork, or the configured project.
   */
  getWorkflowRepository: () => forkedRepository.current ?? { owner: 'group/sub', repo: 'project' },
  /**
   * Resolve the project a workflow branch lives in, as the real module does.
   * @param {string} branch Branch name.
   * @returns {any} Project and branch.
   */
  getBranchRepository: (branch) =>
    parseForkBranchName(branch) ?? {
      ...(forkedRepository.current ?? { owner: 'group/sub', repo: 'project' }),
      branch,
    },
  isOpenAuthoringConfigured: vi.fn(() => false),
  projectIds: { base: 42 },
}));
vi.mock('$lib/services/backends/git/gitlab/repository', async (importOriginal) => {
  const { fetchProjectBranchHead } = /** @type {any} */ (await importOriginal());
  const mockRepository = { owner: 'group/sub', repo: 'project', branch: 'main' };
  /**
   * Get the project ID the same way the real module does.
   * @param {any} [repoPath] Project to address. Default: the configured project.
   * @returns {string} URL-encoded project path.
   */
  const getProjectId = ({ owner, repo } = mockRepository) => encodeURIComponent(`${owner}/${repo}`);

  return {
    repository: mockRepository,
    getProjectId,
    /**
     * Get the branch path the same way the real module does.
     * @param {string} branch Branch name.
     * @param {any} [repoPath] Project holding the branch.
     * @returns {string} REST API path.
     */
    getBranchPath: (branch, repoPath) =>
      `/projects/${getProjectId(repoPath)}/repository/branches/${encodeURIComponent(branch)}`,
    // The workflow branch is always looked up in a given project, so the real function, which
    // only falls back to the configured project without one, can be used
    fetchProjectBranchHead,
  };
});
vi.mock('$lib/services/backends/git/shared/api');
vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));
vi.mock('$lib/services/workflow/open-authoring', () => ({
  forkedRepository: { current: undefined },
}));

const PROJECT_ID = encodeURIComponent('group/sub/project');

/**
 * Create a raw merge request as returned by the REST API.
 * @param {object} [overrides] Properties to override.
 * @returns {any} Merge request.
 */
const createItem = (overrides = {}) => ({
  id: 900,
  iid: 1,
  title: 'Draft: Create Post “hello”',
  web_url: 'https://gitlab.com/group/sub/project/-/merge_requests/1',
  source_branch: 'cms/posts/hello',
  target_branch: 'main',
  sha: 'abc123',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
  author: { id: 7, name: 'Me', username: 'me' },
  labels: ['sveltia-cms/draft'],
  ...overrides,
});

describe('GitLab merge requests', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    // Forget what the tests before have read
    dataGeneration.current += 1;
    cmsConfig.current = /** @type {any} */ ({ backend: { name: 'gitlab' } });
    forkedRepository.current = undefined;
    vi.mocked(fetchAPI).mockResolvedValue({});
    vi.mocked(fetchGraphQL).mockResolvedValue({});
  });

  describe('getMergeRequestPath', () => {
    test('returns the path of the merge request on the configured project', () => {
      expect(getMergeRequestPath(3)).toBe(`/projects/${PROJECT_ID}/merge_requests/3`);
    });
  });

  describe('draftTitle.strip', () => {
    test.each([
      ['Draft: Title', 'Title'],
      ['draft: Title', 'Title'],
      ['[Draft] Title', 'Title'],
      ['(Draft) Title', 'Title'],
      ['Draft: [Draft] Title', 'Title'],
      ['Title', 'Title'],
      ['Drafting the plan', 'Drafting the plan'],
      // GitLab doesn’t read these as draft indicators, so they’re part of the title
      ['Draft notes', 'Draft notes'],
      ['WIP: Title', 'WIP: Title'],
      ['[WIP] Title', '[WIP] Title'],
      ['(WIP) Title', '(WIP) Title'],
      ['WIP notes for the post', 'WIP notes for the post'],
      ['Draft: WIP notes', 'WIP notes'],
    ])('strips %s', (input, expected) => {
      expect(draftTitle.strip(input)).toBe(expected);
    });
  });

  describe('toMergeRequest', () => {
    test('converts a merge request with the given status, whatever its labels', () => {
      const mergeRequest = toMergeRequest(createItem({ labels: [] }), 'pending_publish');

      expect(mergeRequest.status).toBe('pending_publish');
      expect(mergeRequest.title).toBe('Create Post “hello”');
      expect(mergeRequest.nodeId).toBe('900');
    });

    test('reads whether the user can merge it, when the merge request tells', () => {
      expect(toMergeRequest(createItem({ user: { can_merge: true } }), 'draft').canMerge).toBe(
        true,
      );
      expect(toMergeRequest(createItem({ user: { can_merge: false } }), 'draft').canMerge).toBe(
        false,
      );
      expect(toMergeRequest(createItem({ user: {} }), 'draft').canMerge).toBeUndefined();
      expect(toMergeRequest(createItem(), 'draft').canMerge).toBeUndefined();
    });
  });

  describe('parseDiff', () => {
    test('converts an added or modified file', () => {
      expect(parseDiff({ old_path: 'a.md', new_path: 'a.md' })).toEqual({
        path: 'a.md',
        sha: '',
        size: 0,
        deleted: false,
        previousPath: undefined,
      });
    });

    test('converts a deleted file at its old path', () => {
      expect(parseDiff({ old_path: 'a.md', new_path: 'a.md', deleted_file: true })).toEqual({
        path: 'a.md',
        sha: '',
        size: 0,
        deleted: true,
        previousPath: undefined,
      });
    });

    test('converts a renamed file with its previous path', () => {
      expect(parseDiff({ old_path: 'old.md', new_path: 'new.md', renamed_file: true })).toEqual({
        path: 'new.md',
        sha: '',
        size: 0,
        deleted: false,
        previousPath: 'old.md',
      });
    });
  });

  describe('parseMergeRequest', () => {
    test('parses a CMS-managed merge request', () => {
      expect(parseMergeRequest(createItem())).toEqual({
        number: 1,
        nodeId: '900',
        title: 'Create Post “hello”',
        url: 'https://gitlab.com/group/sub/project/-/merge_requests/1',
        branch: 'cms/posts/hello',
        headSHA: 'abc123',
        status: 'draft',
        createdDate: new Date('2026-01-01T00:00:00Z'),
        updatedDate: new Date('2026-01-02T00:00:00Z'),
        author: { name: 'Me', email: '', id: 7, login: 'me' },
        files: [],
        description: '',
      });
    });

    test('keeps the description as it is', () => {
      const description = 'Automatically generated\n\n<!-- sveltia-cms:deletion-group=group-1 -->';

      expect(parseMergeRequest(createItem({ description }))?.description).toBe(description);
      // The API gives an empty description as `null`
      expect(parseMergeRequest(createItem({ description: null }))?.description).toBe('');
    });

    test('returns undefined for a merge request to another branch', () => {
      // One whose target branch was changed on GitLab after the CMS opened it, or one labelled
      // by hand. Listing it would move the label on someone else’s request, and publish the entry
      // into that other branch
      expect(parseMergeRequest(createItem({ target_branch: 'develop' }))).toBeUndefined();
    });

    test('returns undefined without a CMS label', () => {
      expect(parseMergeRequest(createItem({ labels: ['bug'] }))).toBeUndefined();
      expect(parseMergeRequest(createItem({ labels: undefined }))).toBeUndefined();
    });

    test('returns undefined for a merge request from a fork', () => {
      // Its source branch lives in the fork, so reading, merging or deleting a branch of that name
      // on the configured project would act on something else
      expect(
        parseMergeRequest(createItem({ source_project_id: 2, target_project_id: 1 })),
      ).toBeUndefined();
      expect(
        parseMergeRequest(createItem({ source_project_id: 1, target_project_id: 1 })),
      ).toBeDefined();
    });

    test('picks up a merge request created with Netlify/Decap CMS', () => {
      expect(parseMergeRequest(createItem({ labels: ['decap-cms/pending_review'] }))?.status).toBe(
        'pending_review',
      );
    });

    test('handles a missing author and one without a display name', () => {
      expect(parseMergeRequest(createItem({ author: null }))?.author).toBeUndefined();

      expect(parseMergeRequest(createItem({ author: { username: 'bot' } }))?.author).toEqual({
        name: 'bot',
        email: '',
        id: undefined,
        login: 'bot',
      });
    });
  });

  describe('fetchMergeRequestFileList', () => {
    test('goes by the merge request for a contributor’s branch that has moved on', async () => {
      // A commit the fork has gained since the merge request was refreshed isn’t on the configured
      // project, so there’s nothing to compare it with there
      vi.mocked(fetchAPI).mockImplementation(async (path) =>
        path.includes('/diffs')
          ? [{ new_path: 'content/posts/hello.md', old_path: 'content/posts/hello.md' }]
          : { commit: { id: 'fork-head' } },
      );

      const mergeRequest = /** @type {any} */ ({
        number: 7,
        branch: 'alice/website:cms/alice/website/posts/hello',
        headSHA: 'mr-head',
        fork: { owner: 'alice', repo: 'website', editable: true },
        files: [],
      });

      await fetchMergeRequestFileList(mergeRequest);

      expect(fetchAPI).not.toHaveBeenCalledWith(expect.stringContaining('/compare'));
      expect(mergeRequest.headSHA).toBe('mr-head');
      expect(mergeRequest.files.map((/** @type {any} */ { path }) => path)).toEqual([
        'content/posts/hello.md',
      ]);
    });

    test('maps the diffs to workflow files', async () => {
      vi.mocked(fetchAPI).mockResolvedValue([
        { new_path: 'content/posts/hello.md', old_path: 'content/posts/hello.md' },
        { new_path: 'content/posts/old.md', old_path: 'content/posts/old.md', deleted_file: true },
      ]);

      const mergeRequest = /** @type {any} */ ({ number: 1, branch: 'cms/posts/hello', files: [] });

      await fetchMergeRequestFileList(mergeRequest);

      expect(fetchAPI).toHaveBeenCalledWith(
        `/projects/${PROJECT_ID}/merge_requests/1/diffs?per_page=100`,
      );

      expect(mergeRequest.files).toEqual([
        {
          path: 'content/posts/hello.md',
          sha: '',
          size: 0,
          deleted: false,
          previousPath: undefined,
        },
        {
          path: 'content/posts/old.md',
          sha: '',
          size: 0,
          deleted: true,
          previousPath: undefined,
        },
      ]);
    });

    test('keeps the path a rename came from', async () => {
      vi.mocked(fetchAPI).mockResolvedValue([
        {
          new_path: 'content/posts/renamed.md',
          old_path: 'content/posts/hello.md',
          renamed_file: true,
        },
      ]);

      const mergeRequest = /** @type {any} */ ({ number: 1, branch: 'cms/posts/hello', files: [] });

      await fetchMergeRequestFileList(mergeRequest);

      expect(mergeRequest.files[0]).toEqual({
        path: 'content/posts/renamed.md',
        sha: '',
        size: 0,
        deleted: false,
        previousPath: 'content/posts/hello.md',
      });
    });

    /**
     * Mock the REST API for a merge request whose head is `abc123`.
     * @param {string} branchHead Head of the branch.
     */
    const mockBranch = (branchHead) => {
      vi.mocked(fetchAPI).mockImplementation(async (path) => {
        if (path.includes('/repository/branches/')) {
          return { commit: { id: branchHead } };
        }

        if (path.includes('/repository/compare?')) {
          return { diffs: [{ new_path: 'static/new.png', old_path: 'static/new.png' }] };
        }

        return [{ new_path: 'content/posts/hello.md', old_path: 'content/posts/hello.md' }];
      });
    };

    test('keeps the diff of a merge request that is up to date with its branch', async () => {
      mockBranch('abc123');

      const mergeRequest = /** @type {any} */ ({
        number: 1,
        branch: 'cms/posts/hello',
        headSHA: 'abc123',
        files: [],
      });

      await fetchMergeRequestFileList(mergeRequest);

      expect(fetchAPI).toHaveBeenCalledWith(
        `/projects/${PROJECT_ID}/repository/branches/cms%2Fposts%2Fhello`,
      );
      expect(fetchAPI).not.toHaveBeenCalledWith(expect.stringContaining('/compare'));
      expect(mergeRequest.headSHA).toBe('abc123');
      expect(mergeRequest.files.map((/** @type {any} */ { path }) => path)).toEqual([
        'content/posts/hello.md',
      ]);
    });

    test('compares the branch head while the merge request trails a push', async () => {
      mockBranch('def456');

      const mergeRequest = /** @type {any} */ ({
        number: 1,
        branch: 'cms/posts/hello',
        headSHA: 'abc123',
        files: [],
      });

      await fetchMergeRequestFileList(mergeRequest);

      expect(fetchAPI).toHaveBeenCalledWith(
        `/projects/${PROJECT_ID}/repository/compare` +
          '?from=refs%2Fheads%2Fmain&to=def456&straight=false',
      );
      // The branch head is the one on record, which the contents are read at
      expect(mergeRequest.headSHA).toBe('def456');
      expect(mergeRequest.files.map((/** @type {any} */ { path }) => path)).toEqual([
        'static/new.png',
      ]);
    });

    test('takes a comparison without diffs as no change', async () => {
      vi.mocked(fetchAPI).mockImplementation(async (path) =>
        path.includes('/repository/branches/')
          ? { commit: { id: 'def456' } }
          : path.includes('/compare?')
            ? {}
            : [],
      );

      const mergeRequest = /** @type {any} */ ({
        number: 1,
        branch: 'cms/posts/hello',
        headSHA: 'abc123',
        files: [],
      });

      await fetchMergeRequestFileList(mergeRequest);

      expect(mergeRequest.files).toEqual([]);
    });
  });

  describe('fetchMergeRequestFileContents', () => {
    test('does nothing when every file is deleted', async () => {
      await fetchMergeRequestFileContents(
        /** @type {any} */ ({ branch: 'cms/posts/hello', files: [{ deleted: true }] }),
      );

      expect(fetchGraphQL).not.toHaveBeenCalled();
    });

    test('populates the file content, matching the blobs by path', async () => {
      const mergeRequest = /** @type {any} */ ({
        branch: 'cms/posts/hello',
        files: [
          { path: 'content/posts/hello.md', sha: '', size: 0, deleted: false },
          { path: 'static/img.png', sha: '', size: 0, deleted: false },
        ],
      });

      vi.mocked(fetchGraphQL).mockResolvedValue({
        project: {
          repository: {
            blobs: {
              nodes: [
                // Returned out of order, to make sure the mapping is by path rather than by index
                { path: 'static/img.png', oid: 'sha2', size: null, rawTextBlob: null },
                { path: 'content/posts/hello.md', oid: 'sha1', size: '7', rawTextBlob: '# Hello' },
              ],
            },
          },
        },
      });

      await fetchMergeRequestFileContents(mergeRequest);

      expect(fetchGraphQL).toHaveBeenCalledWith(expect.stringContaining('blobs'), {
        fullPath: 'group/sub/project',
        branch: 'cms/posts/hello',
        paths: ['content/posts/hello.md', 'static/img.png'],
      });

      expect(mergeRequest.files[0]).toEqual({
        path: 'content/posts/hello.md',
        sha: 'sha1',
        size: 7,
        text: '# Hello',
        deleted: false,
      });

      // A binary blob has no text, and GitLab may omit the size
      expect(mergeRequest.files[1]).toEqual({
        path: 'static/img.png',
        sha: 'sha2',
        size: 0,
        text: undefined,
        deleted: false,
      });
    });

    test('reads the files at the head commit when there is one', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        project: { repository: { blobs: { nodes: [] } } },
      });

      await fetchMergeRequestFileContents(
        /** @type {any} */ ({
          branch: 'cms/posts/hello',
          headSHA: 'abc123',
          files: [{ path: 'content/posts/hello.md', sha: '', size: 0, deleted: false }],
        }),
      );

      // The content shown is that of the commit a publish is pinned to, even if the branch has
      // moved on since the merge request was listed
      expect(fetchGraphQL).toHaveBeenCalledWith(expect.stringContaining('blobs'), {
        fullPath: 'group/sub/project',
        branch: 'abc123',
        paths: ['content/posts/hello.md'],
      });
    });

    test.each([
      ['the configured project', undefined, PROJECT_ID],
      ['the fork', { owner: 'contributor', repo: 'project' }, 'contributor%2Fproject'],
    ])(
      'reads a text cut short by the GraphQL API again in full from %s',
      async (_label, fork, projectId) => {
        forkedRepository.current = fork;

        const mergeRequest = /** @type {any} */ ({
          branch: 'cms/posts/huge',
          headSHA: 'abc123',
          files: [
            { path: 'content/posts/huge.md', sha: '', size: 0, deleted: false },
            { path: 'content/posts/small.md', sha: '', size: 0, deleted: false },
          ],
        });

        // GitLab reports the full size of a blob, but caps the data `rawTextBlob` holds
        vi.mocked(fetchGraphQL).mockResolvedValue({
          project: {
            repository: {
              blobs: {
                nodes: [
                  {
                    path: 'content/posts/huge.md',
                    oid: 'sha1',
                    size: '20000000',
                    rawTextBlob: '# Huge, partial',
                  },
                  {
                    path: 'content/posts/small.md',
                    oid: 'sha2',
                    size: '7',
                    rawTextBlob: '# Small',
                  },
                ],
              },
            },
          },
        });
        vi.mocked(fetchAPI).mockResolvedValue('# Huge, in full');

        await fetchMergeRequestFileContents(mergeRequest);

        // Only the truncated blob is read again, from the project and commit it was read at
        expect(fetchAPI).toHaveBeenCalledOnce();
        expect(fetchAPI).toHaveBeenCalledWith(
          `/projects/${projectId}/repository/files/content%2Fposts%2Fhuge.md/raw?ref=abc123`,
          { responseType: 'text' },
        );
        expect(mergeRequest.files[0]).toMatchObject({ size: 20000000, text: '# Huge, in full' });
        expect(mergeRequest.files[1]).toMatchObject({ size: 7, text: '# Small' });
      },
    );

    test('marks a file as deleted when the blob is missing', async () => {
      const mergeRequest = /** @type {any} */ ({
        branch: 'cms/posts/hello',
        files: [{ path: 'content/posts/hello.md', sha: '', size: 0, deleted: false }],
      });

      // GitLab omits the node of a path it can’t resolve, rather than returning a null one
      vi.mocked(fetchGraphQL).mockResolvedValue({
        project: { repository: { blobs: { nodes: [] } } },
      });

      await fetchMergeRequestFileContents(mergeRequest);

      expect(mergeRequest.files[0].deleted).toBe(true);
    });
  });

  describe('fetchPullRequests', () => {
    /**
     * Mock the REST API, returning the given merge requests for each status label.
     * @param {Record<string, any[]>} byLabel Merge request items keyed by status label.
     * @param {object} [options] Options.
     * @param {any} [options.permissions] Result of the merge permission query, or the error it
     * throws.
     */
    const mockList = (byLabel, { permissions = {} } = {}) => {
      vi.mocked(fetchAPI).mockImplementation(async (path) => {
        if (path.includes('/diffs')) {
          return [{ new_path: 'content/posts/hello.md' }];
        }

        const [, label] = path.match(/[?&]labels=([^&]+)/) ?? [];

        return byLabel[decodeURIComponent(label ?? '')] ?? [];
      });

      vi.mocked(fetchGraphQL).mockImplementation(async (query) => {
        if (query.includes('userPermissions')) {
          if (permissions instanceof Error) {
            throw permissions;
          }

          return permissions;
        }

        return {
          project: {
            repository: {
              blobs: {
                nodes: [
                  {
                    path: 'content/posts/hello.md',
                    oid: 'sha1',
                    size: '7',
                    rawTextBlob: '# Hello',
                  },
                ],
              },
            },
          },
        };
      });
    };

    test('asks the API for each status label, because the filter matches all of them', async () => {
      mockList({ 'sveltia-cms/draft': [createItem()] });

      const result = await fetchPullRequests();

      expect(fetchAPI).toHaveBeenCalledWith(
        `/projects/${PROJECT_ID}/merge_requests?state=opened&order_by=updated_at&per_page=100` +
          '&labels=sveltia-cms%2Fdraft',
      );

      // The legacy prefixes are searched as well
      expect(fetchAPI).toHaveBeenCalledWith(expect.stringContaining('labels=decap-cms%2Fdraft'));

      expect(result).toHaveLength(1);
      expect(result[0].files[0].text).toBe('# Hello');
    });

    test('skips an item the API returned without a CMS label', async () => {
      mockList({ 'sveltia-cms/draft': [createItem({ iid: 2, labels: ['bug'] })] });

      await expect(fetchPullRequests()).resolves.toEqual([]);
    });

    test('skips a merge request from a fork', async () => {
      mockList({
        'sveltia-cms/draft': [
          createItem({ source_project_id: 1, target_project_id: 1 }),
          createItem({ iid: 2, source_project_id: 2, target_project_id: 1 }),
        ],
      });

      const result = await fetchPullRequests();

      expect(result.map(({ number }) => number)).toEqual([1]);
      // Nothing is read for the skipped one
      expect(fetchAPI).not.toHaveBeenCalledWith(expect.stringContaining('/merge_requests/2/'));
    });

    test('merges the results, listing a merge request found twice only once', async () => {
      // A merge request can carry status labels with more than one prefix
      mockList({
        'sveltia-cms/draft': [createItem()],
        'decap-cms/draft': [createItem()],
        'sveltia-cms/pending_publish': [createItem({ iid: 2, updated_at: '2026-01-03T00:00:00Z' })],
      });

      const result = await fetchPullRequests();

      // Sorted by the last update, newest first
      expect(result.map(({ number }) => number)).toEqual([2, 1]);
    });

    test('asks whether the user can merge each merge request, all at once', async () => {
      mockList(
        {
          'sveltia-cms/pending_publish': [
            createItem(),
            createItem({ iid: 2 }),
            createItem({ iid: 3 }),
          ],
        },
        {
          permissions: {
            project: {
              mergeRequests: {
                nodes: [
                  { iid: '1', userPermissions: { canMerge: true } },
                  { iid: '2', userPermissions: { canMerge: false } },
                  // A merge request the query didn’t match is left alone
                  { iid: '9', userPermissions: { canMerge: false } },
                ],
              },
            },
          },
        },
      );

      const result = await fetchPullRequests();
      const canMerge = Object.fromEntries(result.map((mr) => [mr.number, mr.canMerge]));

      expect(canMerge).toEqual({ 1: true, 2: false, 3: undefined });
      expect(fetchGraphQL).toHaveBeenCalledWith(expect.stringContaining('canMerge'), {
        iids: ['1', '2', '3'],
      });
    });

    test('asks about 100 merge requests at a time', async () => {
      const items = Array.from({ length: 150 }, (_, index) => createItem({ iid: index + 1 }));

      mockList({ 'sveltia-cms/draft': items.slice(0, 100), 'decap-cms/draft': items.slice(100) });

      await fetchPullRequests();

      const calls = vi
        .mocked(fetchGraphQL)
        .mock.calls.filter(([query]) => query.includes('userPermissions'));

      expect(calls.map(([, variables]) => variables?.iids.length)).toEqual([100, 50]);
    });

    test('leaves the permissions unknown when the query fails', async () => {
      mockList(
        { 'sveltia-cms/pending_publish': [createItem()] },
        { permissions: new Error('Field doesn’t exist') },
      );

      const [mergeRequest] = await fetchPullRequests();

      expect(mergeRequest.canMerge).toBeUndefined();
      expect(mergeRequest.files[0].text).toBe('# Hello');
    });
  });

  describe('fetchBranchHead', () => {
    test('reads the commit the branch points at', async () => {
      vi.mocked(fetchAPI).mockResolvedValue({ commit: { id: 'abc123' } });

      await expect(fetchBranchHead('cms/posts/hello')).resolves.toBe('abc123');

      expect(fetchAPI).toHaveBeenCalledWith(
        `/projects/${PROJECT_ID}/repository/branches/cms%2Fposts%2Fhello`,
      );
    });

    test('reads an Open Authoring branch from the fork it lives in', async () => {
      forkedRepository.current = /** @type {any} */ ({ owner: 'contributor', repo: 'project' });
      vi.mocked(fetchAPI).mockResolvedValue({ commit: { id: 'abc123' } });

      const branch = 'cms/contributor/project/posts/hello';

      await expect(fetchBranchHead(branch)).resolves.toBe('abc123');

      expect(fetchAPI).toHaveBeenCalledWith(
        `/projects/contributor%2Fproject/repository/branches/${encodeURIComponent(branch)}`,
      );
    });

    test('answers undefined for a branch that is gone', async () => {
      // A merge request merged or closed outside the CMS leaves no branch behind
      vi.mocked(fetchAPI).mockRejectedValue(
        new Error('Server responded with an error', { cause: { status: 404 } }),
      );

      await expect(fetchBranchHead('cms/posts/hello')).resolves.toBeUndefined();
    });

    test('raises any other failure, rather than taking the branch for gone', async () => {
      vi.mocked(fetchAPI).mockRejectedValue(
        new Error('Server responded with an error', { cause: { status: 500 } }),
      );

      await expect(fetchBranchHead('cms/posts/hello')).rejects.toThrow();
    });
  });

  describe('deleteBranch', () => {
    test('deletes the branch with an encoded name', async () => {
      await deleteBranch('cms/posts/hello');

      expect(fetchAPI).toHaveBeenCalledWith(
        `/projects/${PROJECT_ID}/repository/branches/cms%2Fposts%2Fhello`,
        // Not `raw`, which would hand an error response back instead of throwing it
        { method: 'DELETE', responseType: 'text' },
      );
    });

    test('ignores a failure, but logs it', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      vi.mocked(fetchAPI).mockRejectedValue(new Error('Error', { cause: { status: 500 } }));
      await expect(deleteBranch('cms/posts/hello')).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledOnce();
      warn.mockRestore();
    });

    test('ignores a branch that is already gone without logging it', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      vi.mocked(fetchAPI).mockRejectedValue(new Error('Error', { cause: { status: 404 } }));
      await expect(deleteBranch('cms/posts/hello')).resolves.toBeUndefined();
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });
  });

  describe('merge requests from forks', () => {
    /**
     * Create a raw merge request a contributor opened from their fork.
     * @param {object} [overrides] Properties to override.
     * @returns {any} Merge request.
     */
    const createForkItem = (overrides = {}) =>
      createItem({
        iid: 7,
        title: 'Create Post “hello”',
        source_project_id: 2,
        target_project_id: 1,
        source_branch: 'cms/alice/website/posts/hello',
        labels: [],
        draft: false,
        description: '<!-- sveltia-cms:deletion-group=group-1 -->',
        ...overrides,
      });

    const source = { fullPath: 'alice/website', allowCollaboration: true };

    describe('parseForkMergeRequest', () => {
      test('qualifies the branch with the fork and leaves the description out', () => {
        expect(parseForkMergeRequest(createForkItem(), source)).toMatchObject({
          number: 7,
          branch: 'alice/website:cms/alice/website/posts/hello',
          status: 'pending_review',
          description: '',
          fork: { owner: 'alice', repo: 'website', editable: true },
        });
      });

      test('reads a fork in a group with subgroups', () => {
        expect(
          parseForkMergeRequest(createForkItem({ source_branch: 'cms/posts/hello' }), {
            fullPath: 'acme/docs/website',
            allowCollaboration: false,
          }),
        ).toMatchObject({
          branch: 'acme/docs/website:cms/posts/hello',
          fork: { owner: 'acme/docs', repo: 'website', editable: false },
        });
      });

      test('reads the stage from the draft state and the label names', () => {
        /**
         * Get the status of a merge request from a fork with the given properties.
         * @param {object} overrides Properties to override.
         * @returns {string | undefined} Status.
         */
        const status = (overrides) =>
          parseForkMergeRequest(createForkItem(overrides), source)?.status;

        // The rule itself is tested with `toForkPullRequest`; this covers what GitLab returns
        expect(status({ draft: true })).toBe('draft');
        expect(status({ labels: ['sveltia-cms/pending_publish'] })).toBe('pending_publish');
        expect(status({ labels: undefined })).toBe('pending_review');
      });

      test.each([
        ['from the configured project', { source_project_id: 1 }, source],
        ['to another branch', { target_branch: 'develop' }, source],
        ['from a branch the CMS didn’t name', { source_branch: 'fix-typo' }, source],
        ['from a fork whose path is unknown', {}, undefined],
        ['from a fork without a namespace', {}, { fullPath: 'website' }],
      ])('ignores a merge request %s', (_label, overrides, forkSource) => {
        expect(parseForkMergeRequest(createForkItem(overrides), forkSource)).toBeUndefined();
      });
    });

    describe('fetchPullRequests', () => {
      test('lists the merge requests from forks along with the labelled ones', async () => {
        vi.mocked(isOpenAuthoringConfigured).mockReturnValue(true);
        vi.mocked(fetchAPI).mockImplementation(async (path) => {
          if (path.includes('/diffs')) {
            return [{ new_path: 'content/posts/hello.md' }];
          }

          if (path.includes('target_branch=')) {
            // The configured project’s own merge request is the labelled list’s to take
            return [
              createForkItem(),
              createItem({ iid: 8, source_project_id: 1, target_project_id: 1 }),
            ];
          }

          return path.includes('labels=sveltia-cms%2Fdraft') ? [createItem()] : [];
        });
        vi.mocked(fetchGraphQL).mockImplementation(async (query) =>
          query.includes('allowCollaboration')
            ? {
                project: {
                  mergeRequests: {
                    nodes: [{ iid: '7', allowCollaboration: true, sourceProject: source }],
                  },
                },
              }
            : { project: { repository: { blobs: { nodes: [] } } } },
        );

        const result = await fetchPullRequests();

        expect(fetchAPI).toHaveBeenCalledWith(
          `/projects/${PROJECT_ID}/merge_requests?state=opened&order_by=updated_at&per_page=100` +
            '&target_branch=main',
        );
        expect(result.map(({ branch }) => branch).sort()).toEqual([
          'alice/website:cms/alice/website/posts/hello',
          'cms/posts/hello',
        ]);
      });

      test('asks nothing more when no merge request comes from a fork', async () => {
        vi.mocked(isOpenAuthoringConfigured).mockReturnValue(true);
        vi.mocked(fetchAPI).mockResolvedValue([]);

        await expect(fetchPullRequests()).resolves.toEqual([]);
        expect(fetchGraphQL).not.toHaveBeenCalledWith(
          expect.stringContaining('allowCollaboration'),
          expect.anything(),
        );
      });

      test('leaves out a merge request whose source the API doesn’t report', async () => {
        vi.mocked(isOpenAuthoringConfigured).mockReturnValue(true);
        vi.mocked(fetchAPI).mockImplementation(async (path) =>
          path.includes('target_branch=') ? [createForkItem()] : [],
        );
        vi.mocked(fetchGraphQL).mockResolvedValue({});

        await expect(fetchPullRequests()).resolves.toEqual([]);
      });
    });

    test('reads the branch of a merge request from a fork in that fork', async () => {
      vi.mocked(fetchAPI).mockResolvedValue({ commit: { id: 'abc123' } });

      await expect(fetchBranchHead('alice/website:cms/alice/website/posts/hello')).resolves.toBe(
        'abc123',
      );
      expect(fetchAPI).toHaveBeenCalledWith(
        `/projects/alice%2Fwebsite/repository/branches/${encodeURIComponent('cms/alice/website/posts/hello')}`,
      );
    });

    test('refuses to delete a branch in a contributor’s fork', async () => {
      await expect(deleteBranch('alice/website:cms/alice/website/posts/hello')).rejects.toThrow(
        'A branch in a contributor’s fork cannot be deleted.',
      );
      expect(fetchAPI).not.toHaveBeenCalled();
    });
  });

  describe('Open Authoring', () => {
    const FORK = { owner: 'contributor', repo: 'project' };
    const FORK_ID = encodeURIComponent('contributor/project');

    beforeEach(() => {
      forkedRepository.current = /** @type {any} */ (FORK);
    });

    test('reads the blobs from the fork', async () => {
      vi.mocked(fetchGraphQL).mockResolvedValue({
        project: { repository: { blobs: { nodes: [] } } },
      });

      await fetchMergeRequestFileContents(
        /** @type {any} */ ({
          branch: 'cms/contributor/project/posts/hello',
          files: [{ path: 'content/posts/hello.md', deleted: false }],
        }),
      );

      expect(fetchGraphQL).toHaveBeenCalledWith(
        expect.stringContaining('blobs'),
        expect.objectContaining({ fullPath: 'contributor/project' }),
      );
    });

    test('deletes the branch from the fork', async () => {
      await deleteBranch('cms/contributor/project/posts/hello');

      expect(fetchAPI).toHaveBeenCalledWith(
        `/projects/${FORK_ID}/repository/branches/cms%2Fcontributor%2Fproject%2Fposts%2Fhello`,
        { method: 'DELETE', responseType: 'text' },
      );
    });

    test('opens the merge request from the fork, without a label', async () => {
      vi.mocked(fetchAPI).mockResolvedValue({
        id: 900,
        iid: 5,
        web_url: 'u',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      });

      await createPullRequest({
        branch: 'cms/contributor/project/posts/hello',
        title: 'Create Post “hello”',
        status: 'pending_review',
        description: 'Description',
      });

      expect(fetchAPI).toHaveBeenCalledWith(`/projects/${FORK_ID}/merge_requests`, {
        method: 'POST',
        body: expect.objectContaining({
          title: 'Create Post “hello”',
          target_project_id: 42,
          allow_collaboration: true,
        }),
      });

      // Labelling needs write access to the configured project, which a contributor lacks
      expect(vi.mocked(fetchAPI).mock.calls[0][1]?.body).not.toHaveProperty('labels');
    });
  });

  describe('createPullRequest', () => {
    test('creates a draft merge request with the draft label', async () => {
      vi.mocked(fetchAPI).mockResolvedValue({
        id: 900,
        iid: 5,
        web_url: 'https://gitlab.com/group/sub/project/-/merge_requests/5',
        sha: 'abc123',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      });

      const result = await createPullRequest({
        branch: 'cms/posts/hello',
        title: 'Create Post “hello”',
        status: 'draft',
        description: 'Description',
      });

      expect(fetchAPI).toHaveBeenCalledWith(`/projects/${PROJECT_ID}/merge_requests`, {
        method: 'POST',
        body: expect.objectContaining({
          title: 'Draft: Create Post “hello”',
          source_branch: 'cms/posts/hello',
          target_branch: 'main',
          labels: 'sveltia-cms/draft',
          remove_source_branch: true,
        }),
      });

      // The stored title excludes the draft prefix
      expect(result).toEqual(
        expect.objectContaining({
          number: 5,
          nodeId: '900',
          title: 'Create Post “hello”',
          headSHA: 'abc123',
          status: 'draft',
          files: [],
        }),
      );
    });

    test('tells whether the user can merge the new merge request', async () => {
      vi.mocked(fetchAPI).mockResolvedValue({
        id: 900,
        iid: 5,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        user: { can_merge: false },
      });

      const result = await createPullRequest({
        branch: 'cms/posts/hello',
        title: 'Create Post “hello”',
        status: 'draft',
        description: 'Description',
      });

      expect(result.canMerge).toBe(false);
    });

    test('keeps a title starting with a draft indicator, and reports the author', async () => {
      vi.mocked(fetchAPI).mockResolvedValue({
        id: 900,
        iid: 5,
        title: 'WIP: notes',
        source_branch: 'cms/posts/wip',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        author: { id: 1, name: 'Alice', username: 'alice' },
      });

      const result = await createPullRequest({
        branch: 'cms/posts/wip',
        title: 'WIP: notes',
        status: 'pending_review',
        description: 'Description',
      });

      expect(result).toEqual(
        expect.objectContaining({
          title: 'WIP: notes',
          branch: 'cms/posts/wip',
          status: 'pending_review',
          author: { name: 'Alice', email: '', id: 1, login: 'alice' },
        }),
      );
    });
  });

  describe('description', () => {
    test('is the one given to a new merge request', async () => {
      const description = 'Automatically generated\n\n<!-- sveltia-cms:deletion-group=group-1 -->';

      vi.mocked(fetchAPI).mockResolvedValue({
        iid: 5,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        // Whatever the service gives back, the merge request carries the description it was
        // opened with
        description: null,
      });

      const result = await createPullRequest({
        branch: 'cms/posts/hello',
        title: 'Delete Post “hello”',
        status: 'pending_deletion',
        description,
      });

      expect(fetchAPI).toHaveBeenCalledWith(`/projects/${PROJECT_ID}/merge_requests`, {
        method: 'POST',
        body: expect.objectContaining({ description }),
      });
      expect(result.description).toBe(description);
    });

    test('is updated with what the transform makes of the current one', async () => {
      const transform = vi.fn((/** @type {string} */ description) => `${description}, updated`);

      vi.mocked(fetchAPI)
        .mockResolvedValueOnce({ description: 'Edited' })
        .mockResolvedValueOnce({});

      await expect(updateDescription(/** @type {any} */ ({ number: 5 }), transform)).resolves.toBe(
        'Edited, updated',
      );

      expect(transform).toHaveBeenCalledWith('Edited');
      expect(fetchAPI).toHaveBeenNthCalledWith(1, getMergeRequestPath(5));
      expect(fetchAPI).toHaveBeenNthCalledWith(2, getMergeRequestPath(5), {
        method: 'PUT',
        body: { description: 'Edited, updated' },
      });
    });

    test('is passed to the transform as an empty string when the merge request has none', async () => {
      const transform = vi.fn(() => 'New');

      vi.mocked(fetchAPI).mockResolvedValueOnce({ description: null }).mockResolvedValueOnce({});

      await updateDescription(/** @type {any} */ ({ number: 5 }), transform);

      expect(transform).toHaveBeenCalledWith('');
    });
  });

  describe('fetchOpenMergeRequests', () => {
    /**
     * Create a raw merge request from a branch of this project.
     * @param {object} [overrides] Properties to override.
     * @returns {any} Merge request.
     */
    const createOwnItem = (overrides = {}) =>
      createItem({
        iid: 7,
        source_project_id: 1,
        target_project_id: 1,
        target_branch: 'main',
        ...overrides,
      });

    test('returns the merge requests from the branch, whichever branch they go to', async () => {
      const items = [createOwnItem(), createOwnItem({ iid: 8, target_branch: 'develop' })];

      vi.mocked(fetchAPI).mockResolvedValue(items);

      await expect(fetchOpenMergeRequests('cms/posts/hello')).resolves.toEqual(items);

      expect(fetchAPI).toHaveBeenCalledWith(
        `/projects/${PROJECT_ID}/merge_requests` +
          '?state=opened&source_branch=cms%2Fposts%2Fhello&per_page=100',
      );
    });

    test('encodes the branch name', async () => {
      // Left as is, `#` would start a fragment and the query would be dropped, so the request would
      // ask about every open merge request from `cms/posts/c`
      vi.mocked(fetchAPI).mockResolvedValue([]);

      await expect(fetchOpenMergeRequests('cms/posts/c#-tips')).resolves.toEqual([]);

      expect(fetchAPI).toHaveBeenCalledWith(
        `/projects/${PROJECT_ID}/merge_requests` +
          '?state=opened&source_branch=cms%2Fposts%2Fc%23-tips&per_page=100',
      );
    });

    test('skips a merge request from a fork', async () => {
      // A fork can have a source branch of the same name, but its merge request isn’t this
      // branch’s, and deleting this branch doesn’t touch it
      vi.mocked(fetchAPI).mockResolvedValue([
        createItem({ iid: 7, source_project_id: 2, target_project_id: 1, target_branch: 'main' }),
      ]);

      await expect(fetchOpenMergeRequests('cms/posts/hello')).resolves.toEqual([]);
    });
  });

  describe('reusing the file list on a reload', () => {
    /** @type {string | undefined} */
    let branchHead;
    /** @type {any[]} */
    let diffs;

    beforeEach(() => {
      branchHead = 'abc123';
      diffs = [{ new_path: 'a.md', old_path: 'a.md' }];
      vi.mocked(fetchAPI).mockImplementation(async (path) => {
        if (path.includes('/repository/branches/')) {
          return { commit: { id: branchHead } };
        }

        return path.includes('/compare') ? { diffs: [] } : diffs;
      });
    });

    /**
     * List the files of a merge request.
     * @param {object} [overrides] Properties of the merge request.
     * @returns {Promise<{ mergeRequest: any, reads: number }>} Result, with the number of times
     * the diffs have been read.
     */
    const list = async (overrides = {}) => {
      const mergeRequest = /** @type {any} */ ({
        number: 1,
        branch: 'cms/posts/hello',
        headSHA: 'abc123',
        files: [],
        ...overrides,
      });

      await fetchMergeRequestFileList(mergeRequest);

      return {
        mergeRequest,
        reads: vi.mocked(fetchAPI).mock.calls.filter(([path]) => path.includes('/diffs')).length,
      };
    };

    test('reads the diffs once for a commit, and the branch head each time', async () => {
      const first = await list();
      const second = await list();

      expect(second.reads).toBe(1);
      expect(second.mergeRequest.files).toEqual(first.mergeRequest.files);
      expect(second.mergeRequest.files[0]).not.toBe(first.mergeRequest.files[0]);
      expect(
        vi.mocked(fetchAPI).mock.calls.filter(([path]) => path.includes('/branches/')),
      ).toHaveLength(2);
      expect((await list({ headSHA: 'def' })).reads).toBe(2);
    });

    test('compares once the branch has moved on, whatever has been read', async () => {
      await list();
      branchHead = 'def';

      const { mergeRequest } = await list();

      expect(mergeRequest.headSHA).toBe('def');
      expect(mergeRequest.files).toEqual([]);
    });

    test.each([
      ['a branch that has moved on in a fork', () => ({ head: 'def', fork: {} })],
      ['a branch that is gone', () => ({ head: undefined })],
    ])('keeps no list of %s', async (_, setUp) => {
      const { head, fork } = /** @type {{ head?: string, fork?: any }} */ (setUp());

      branchHead = head;
      await list({ fork });

      expect((await list({ fork })).reads).toBe(2);
    });

    test('keeps no empty list, nor one for longer than a while', async () => {
      diffs = [];
      await list();
      diffs = [{ new_path: 'a.md', old_path: 'a.md' }];
      expect((await list()).reads).toBe(2);

      vi.useFakeTimers({ now: Date.now() + MAX_REVIEW_AGE });
      expect((await list()).reads).toBe(3);
      vi.useRealTimers();
    });
  });
});
