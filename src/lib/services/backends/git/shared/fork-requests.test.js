import { beforeEach, describe, expect, test, vi } from 'vitest';

import { changeSet } from '$lib/services/backends/branch-selection';
import {
  checkMergedBranch,
  checkPublishAllowed,
  checkStatusAllowed,
  createDraftPullRequest,
  pruneForkBranches,
  requestForkWithFallbackName,
  toForkBranchEntry,
  toForkPullRequest,
  updateForkStatusWith,
  warnIfForkBranchListCapped,
} from '$lib/services/backends/git/shared/fork-requests';
import {
  ENTRY_ALREADY_PUBLISHED,
  forkedRepository,
  openAuthoringInitialized,
} from '$lib/services/workflow/open-authoring';

vi.mock('@sveltia/i18n', async () => (await import('$lib/test/i18n')).createI18nMock());

describe('shared fork request service', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    forkedRepository.current = undefined;
    openAuthoringInitialized.current = false;
  });

  describe('toForkPullRequest', () => {
    const args = {
      owner: 'alice',
      repo: 'website',
      headBranch: 'cms/alice/website/posts/hello',
      editable: true,
      draft: false,
      labels: ['sveltia-cms/pending_publish'],
    };

    test('qualifies the branch with the fork and ignores the description', () => {
      const parse = vi.fn(
        ({ status }) => /** @type {any} */ ({ number: 7, status, description: 'x' }),
      );

      expect(toForkPullRequest(args, parse)).toEqual({
        number: 7,
        status: 'pending_publish',
        branch: 'alice/website:cms/alice/website/posts/hello',
        description: '',
        fork: { owner: 'alice', repo: 'website', editable: true },
      });
      expect(parse).toHaveBeenCalledWith({
        status: 'pending_publish',
        branch: 'alice/website:cms/alice/website/posts/hello',
        description: '',
      });
    });

    test('takes the stage from the draft state, then from the ready label', () => {
      /**
       * Get the status of a pull request with the given draft state and labels.
       * @param {boolean} draft Whether it’s a draft.
       * @param {string[]} labels Label names.
       * @returns {string | undefined} Status.
       */
      const status = (draft, labels) =>
        toForkPullRequest({ ...args, draft, labels }, (fields) => /** @type {any} */ (fields))
          ?.status;

      expect(status(true, ['sveltia-cms/pending_publish'])).toBe('draft');
      expect(status(false, ['sveltia-cms/pending_publish'])).toBe('pending_publish');
      // A label left over from the drafting stage doesn’t hold it back there, and a removal is told
      // by what the pull request holds rather than by a label
      expect(status(false, ['sveltia-cms/draft'])).toBe('pending_review');
      expect(status(false, ['sveltia-cms/pending_deletion'])).toBe('pending_review');
      expect(status(false, [])).toBe('pending_review');
    });

    test('skips a branch not named like a workflow branch', () => {
      const parse = vi.fn();

      expect(toForkPullRequest({ ...args, headBranch: 'feature/x' }, parse)).toBeUndefined();
      expect(parse).not.toHaveBeenCalled();
    });
  });

  describe('requestForkWithFallbackName', () => {
    const fork = { full_name: 'me/repo' };
    const renamedFork = { full_name: 'me/owner-repo' };
    /**
     * Create an error carrying the given HTTP status, as `fetchAPI` throws.
     * @param {number} status HTTP status code.
     * @returns {Error} Error.
     */
    const createError = (status) => new Error('Request failed', { cause: { status } });

    /**
     * Build the arguments, with mocked functions.
     * @param {object} [overrides] Properties to override.
     * @returns {any} Arguments.
     */
    const createArgs = (overrides = {}) => ({
      repoPath: 'owner/repo',
      requestFork: vi.fn().mockResolvedValue(fork),
      requestRenamedFork: vi.fn().mockResolvedValue(renamedFork),
      conflictStatuses: [400, 409],
      isNameTaken: vi.fn().mockResolvedValue(true),
      ...overrides,
    });

    beforeEach(() => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    test('returns the fork created at the default name', async () => {
      const args = createArgs();

      await expect(requestForkWithFallbackName(args)).resolves.toBe(fork);
      expect(args.isNameTaken).not.toHaveBeenCalled();
      expect(args.requestRenamedFork).not.toHaveBeenCalled();
    });

    test.each([400, 409])('falls back to another name on a %i name conflict', async (status) => {
      const args = createArgs({ requestFork: vi.fn().mockRejectedValue(createError(status)) });

      await expect(requestForkWithFallbackName(args)).resolves.toBe(renamedFork);
      expect(args.isNameTaken).toHaveBeenCalledOnce();
    });

    test('throws on any other failure without retrying', async () => {
      const args = createArgs({ requestFork: vi.fn().mockRejectedValue(createError(403)) });

      await expect(requestForkWithFallbackName(args)).rejects.toThrow(
        'Failed to fork the repository.',
      );
      expect(args.isNameTaken).not.toHaveBeenCalled();
      expect(args.requestRenamedFork).not.toHaveBeenCalled();
    });

    test('throws on a conflict when the default name is free', async () => {
      const args = createArgs({
        requestFork: vi.fn().mockRejectedValue(createError(409)),
        isNameTaken: vi.fn().mockResolvedValue(false),
      });

      await expect(requestForkWithFallbackName(args)).rejects.toThrow(
        'Failed to fork the repository.',
      );
      expect(args.requestRenamedFork).not.toHaveBeenCalled();
    });

    test('throws when the fork at the fallback name fails too', async () => {
      const retryError = createError(422);

      const args = createArgs({
        requestFork: vi.fn().mockRejectedValue(createError(409)),
        requestRenamedFork: vi.fn().mockRejectedValue(retryError),
      });

      await expect(requestForkWithFallbackName(args)).rejects.toThrow(
        'Failed to fork the repository.',
      );
      // eslint-disable-next-line no-console
      expect(console.error).toHaveBeenCalledWith('Failed to fork the repository.', retryError);
    });
  });

  describe('checkPublishAllowed', () => {
    test('lets a maintainer publish', () => {
      expect(() => checkPublishAllowed()).not.toThrow();
    });

    test('stops a contributor', () => {
      forkedRepository.current = { owner: 'contributor', repo: 'repo' };

      expect(() => checkPublishAllowed()).toThrow(
        'Cannot publish as an Open Authoring contributor',
      );
    });
  });

  describe('checkStatusAllowed', () => {
    test('allows the stages a contributor has', () => {
      expect(() => checkStatusAllowed('draft')).not.toThrow();
      expect(() => checkStatusAllowed('pending_review')).not.toThrow();
    });

    test('stops the stage that publishes', () => {
      expect(() => checkStatusAllowed('pending_publish')).toThrow(
        'Cannot mark an entry ready to publish as an Open Authoring contributor',
      );
    });
  });

  describe('checkMergedBranch', () => {
    const branch = 'cms/contributor/repo/posts/hello';
    const deleteBranch = vi.fn();

    test('deletes a branch still at the merged head and reports the entry as published', async () => {
      const fetchBranchHead = vi.fn().mockResolvedValue('head1');

      await expect(
        checkMergedBranch({ branch, mergedSHA: 'head1', fetchBranchHead, deleteBranch }),
      ).rejects.toThrow(ENTRY_ALREADY_PUBLISHED);

      expect(fetchBranchHead).toHaveBeenCalledWith(branch);
      expect(deleteBranch).toHaveBeenCalledWith(branch);
    });

    test('leaves the branch of the change set being worked on', async () => {
      const fetchBranchHead = vi.fn().mockResolvedValue('head1');

      changeSet.current = { id: 'a', branch };

      await expect(
        checkMergedBranch({ branch, mergedSHA: 'head1', fetchBranchHead, deleteBranch }),
      ).rejects.toThrow(ENTRY_ALREADY_PUBLISHED);

      expect(deleteBranch).not.toHaveBeenCalled();
      changeSet.current = undefined;
    });

    test('carries the localized message for the contributor', async () => {
      const fetchBranchHead = vi.fn().mockResolvedValue('head1');

      await expect(
        checkMergedBranch({ branch, mergedSHA: 'head1', fetchBranchHead, deleteBranch }),
      ).rejects.toMatchObject({
        cause: { message: 'open_authoring.entry_already_published' },
      });
    });

    test('reports a branch that is already gone as published, with nothing to delete', async () => {
      // A maintainer can delete the branch along with the merge
      const fetchBranchHead = vi.fn().mockResolvedValue(undefined);

      await expect(
        checkMergedBranch({ branch, mergedSHA: 'head1', fetchBranchHead, deleteBranch }),
      ).rejects.toThrow(ENTRY_ALREADY_PUBLISHED);

      expect(deleteBranch).not.toHaveBeenCalled();
    });

    test('leaves a branch committed to since the merge alone', async () => {
      // The contributor edited the entry again, which makes it a fresh draft
      const fetchBranchHead = vi.fn().mockResolvedValue('head2');

      await expect(
        checkMergedBranch({ branch, mergedSHA: 'head1', fetchBranchHead, deleteBranch }),
      ).resolves.toBeUndefined();

      expect(deleteBranch).not.toHaveBeenCalled();
    });
  });

  describe('toForkBranchEntry', () => {
    const commit = {
      branch: 'cms/posts/hello',
      headSHA: 'head-sha',
      message: 'Create Post “hello”',
      committedDate: '2026-01-01T00:00:00Z',
      author: { name: 'Alice', email: 'alice@example.com' },
    };

    const files = [{ path: 'a.md', sha: '', size: 0, deleted: false }];

    const request = {
      merged: false,
      open: true,
      draft: false,
      number: 7,
      nodeId: 'PR_7',
      title: 'Request title',
      url: 'https://example.com/pull/7',
      createdAt: '2026-02-01T00:00:00Z',
      updatedAt: '2026-02-02T00:00:00Z',
      author: { name: 'alice', email: '', id: 1, login: 'alice' },
      files,
    };

    test('builds a draft from the branch head alone', () => {
      expect(toForkBranchEntry(commit)).toEqual({
        number: undefined,
        nodeId: undefined,
        title: 'Create Post “hello”',
        url: undefined,
        branch: 'cms/posts/hello',
        headSHA: 'head-sha',
        status: 'draft',
        createdDate: new Date('2026-01-01T00:00:00Z'),
        updatedDate: new Date('2026-01-01T00:00:00Z'),
        author: { name: 'Alice', email: 'alice@example.com' },
        files: [],
        canMerge: false,
      });
    });

    test('falls back to an empty title without a request or a commit message', () => {
      expect(toForkBranchEntry({ branch: 'cms/posts/hello' }).title).toBe('');
    });

    test('builds an entry in review from an open request', () => {
      expect(toForkBranchEntry({ ...commit, request })).toEqual({
        number: 7,
        nodeId: 'PR_7',
        title: 'Request title',
        url: 'https://example.com/pull/7',
        branch: 'cms/posts/hello',
        headSHA: 'head-sha',
        status: 'pending_review',
        createdDate: new Date('2026-02-01T00:00:00Z'),
        updatedDate: new Date('2026-02-02T00:00:00Z'),
        author: { name: 'alice', email: '', id: 1, login: 'alice' },
        files,
        canMerge: false,
      });
    });

    test('keeps an open draft request in the drafting stage', () => {
      const entry = toForkBranchEntry({ ...commit, request: { ...request, draft: true } });

      expect(entry.status).toBe('draft');
      expect(entry.number).toBe(7);
      expect(entry.files).toBe(files);
    });

    test('marks a closed request, which is not linked to', () => {
      expect(toForkBranchEntry({ ...commit, request: { ...request, open: false } }).closed).toBe(
        true,
      );
      expect(toForkBranchEntry({ ...commit, request }).closed).toBeUndefined();
    });

    test('leaves the files of a closed request to the comparison', () => {
      const entry = toForkBranchEntry({ ...commit, request: { ...request, open: false } });

      expect(entry.status).toBe('draft');
      expect(entry.number).toBe(7);
      expect(entry.files).toEqual([]);
    });

    test('gives an open request without files an empty list', () => {
      const entry = toForkBranchEntry({ ...commit, request: { ...request, files: undefined } });

      expect(entry.files).toEqual([]);
    });

    test('falls back to the commit title, dates and author when the request lacks them', () => {
      const entry = toForkBranchEntry({
        ...commit,
        request: { merged: false, open: true, number: 7 },
      });

      expect(entry.title).toBe('Create Post “hello”');
      expect(entry.status).toBe('pending_review');
      expect(entry.createdDate).toEqual(new Date('2026-01-01T00:00:00Z'));
      expect(entry.author).toEqual({ name: 'Alice', email: 'alice@example.com' });
    });

    test('ignores a merged request', () => {
      expect(toForkBranchEntry({ ...commit, request: { ...request, merged: true } })).toEqual(
        toForkBranchEntry(commit),
      );
    });

    test('works out the title with the given function', () => {
      const getTitle = vi.fn((req) => (req ? `PR: ${req.title}` : 'No PR'));

      expect(toForkBranchEntry({ ...commit, request, getTitle }).title).toBe('PR: Request title');
      expect(getTitle).toHaveBeenLastCalledWith(request);
      expect(
        toForkBranchEntry({ ...commit, request: { ...request, merged: true }, getTitle }).title,
      ).toBe('No PR');
      expect(getTitle).toHaveBeenLastCalledWith(undefined);
    });
  });

  describe('warnIfForkBranchListCapped', () => {
    test('warns when the list has reached the cap', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      warnIfForkBranchListCapped(100, 100);

      expect(warn).toHaveBeenCalledWith(
        'Only the first 100 Editorial Workflow branches in the fork are listed. ' +
          'Publish or discard some entries to see the rest.',
      );
      warn.mockRestore();
    });

    test('stays quiet below the cap', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      warnIfForkBranchListCapped(99, 100);

      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });
  });

  describe('pruneForkBranches', () => {
    /**
     * Describe a branch by its name: `a` is merged at its head, `b` committed to since the merge,
     * `c` has an unmerged request, and `d` none at all.
     * @param {string} name Branch name.
     * @returns {{ branch: string, headSHA?: string, merged?: boolean, mergedHeadSHA?: string }}
     * Description.
     */
    const describeBranch = (name) =>
      /** @type {Record<string, any>} */ ({
        a: { branch: 'cms/a', headSHA: 'abc', merged: true, mergedHeadSHA: 'abc' },
        b: { branch: 'cms/b', headSHA: 'def', merged: true, mergedHeadSHA: 'abc' },
        c: { branch: 'cms/c', headSHA: 'abc', merged: false, mergedHeadSHA: 'abc' },
        d: { branch: 'cms/d' },
      })[name];

    test('deletes the leftover branches and returns the parsed rest in order', async () => {
      const deleteBranch = vi.fn().mockResolvedValue(undefined);
      const describeItem = vi.fn(describeBranch);

      const parse = vi.fn(
        (/** @type {string} */ name, /** @type {number} */ index) =>
          /** @type {any} */ ({ branch: `cms/${name}`, index }),
      );

      await expect(
        pruneForkBranches(['a', 'b', 'c', 'd', 'a'], describeItem, parse, deleteBranch),
      ).resolves.toEqual([
        { branch: 'cms/b', index: 1 },
        { branch: 'cms/c', index: 2 },
        { branch: 'cms/d', index: 3 },
      ]);

      expect(describeItem).toHaveBeenCalledWith('a', 0);
      expect(describeItem).toHaveBeenCalledWith('d', 3);
      expect(parse).toHaveBeenCalledTimes(3);
      expect(parse).not.toHaveBeenCalledWith('a', expect.anything());
      expect(deleteBranch).toHaveBeenCalledTimes(2);
      expect(deleteBranch).toHaveBeenCalledWith('cms/a');
    });

    test('leaves the branch of the change set being worked on', async () => {
      const deleteBranch = vi.fn();

      changeSet.current = { id: 'a', branch: 'cms/a' };

      await expect(
        pruneForkBranches(['a'], describeBranch, () => /** @type {any} */ ({}), deleteBranch),
      ).resolves.toEqual([]);

      expect(deleteBranch).not.toHaveBeenCalled();
      changeSet.current = undefined;
    });

    test('deletes nothing when no branch is left over', async () => {
      const deleteBranch = vi.fn();

      await expect(
        pruneForkBranches(['d'], describeBranch, () => /** @type {any} */ ({}), deleteBranch),
      ).resolves.toHaveLength(1);

      expect(deleteBranch).not.toHaveBeenCalled();
    });
  });

  describe('updateForkStatusWith', () => {
    const branch = 'cms/contributor/repo/posts/hello';
    const createRequest = vi.fn();
    const fetchRequest = vi.fn();
    const applyStatus = vi.fn();
    const fetchBranchHead = vi.fn();
    const deleteBranch = vi.fn();

    /**
     * Build a pull request known to the board.
     * @param {Record<string, any>} [props] Properties to override.
     * @returns {any} Pull request.
     */
    const createPullRequest = (props = {}) => ({
      number: 5,
      nodeId: 'PR_5',
      url: 'https://example.com/pull/5',
      title: 'Hello',
      branch,
      status: 'pending_review',
      files: [],
      ...props,
    });

    /**
     * Build the state a backend reads for a request.
     * @param {Record<string, any>} [props] Properties to override.
     * @returns {any} Request state.
     */
    const createState = (props = {}) => ({
      merged: false,
      isEntryRequest: true,
      getMergedSHA: vi.fn().mockResolvedValue('head1'),
      state: 'open',
      draft: false,
      ...props,
    });

    /**
     * Run the function with the mocked callbacks.
     * @param {any} pullRequest Pull request.
     * @param {any} status New status.
     * @param {'number' | 'nodeId'} [requestKey] Identifying property.
     * @returns {Promise<any>} Result.
     */
    const run = (pullRequest, status, requestKey = 'number') =>
      updateForkStatusWith({
        pullRequest,
        status,
        requestKey,
        createRequest,
        fetchRequest,
        applyStatus,
        fetchBranchHead,
        deleteBranch,
      });

    test('stops the stage that publishes before reading anything', async () => {
      await expect(run(createPullRequest(), 'pending_publish')).rejects.toThrow(
        'Cannot mark an entry ready to publish as an Open Authoring contributor',
      );

      expect(fetchRequest).not.toHaveBeenCalled();
    });

    test('keeps a draft without a request as a branch', async () => {
      const pullRequest = createPullRequest({ number: undefined, status: 'draft' });
      const result = await run(pullRequest, 'draft');

      expect(result).toMatchObject({ number: undefined, status: 'draft' });
      expect(result.updatedDate).toBeInstanceOf(Date);
      expect(createRequest).not.toHaveBeenCalled();
      expect(fetchRequest).not.toHaveBeenCalled();
    });

    test('opens a request for a draft moving to review', async () => {
      const created = createPullRequest({ number: 6 });

      createRequest.mockResolvedValue(created);

      await expect(run(createPullRequest({ number: undefined }), 'pending_review')).resolves.toBe(
        created,
      );

      expect(createRequest).toHaveBeenCalledWith({
        branch,
        title: 'Hello',
        status: 'pending_review',
        description: 'Automatically generated by Sveltia CMS',
      });
    });

    test('identifies the request by the given property', async () => {
      createRequest.mockResolvedValue(createPullRequest());

      // A pull request with a number but no node ID has nothing opened as far as GitHub goes
      await run(createPullRequest({ nodeId: undefined }), 'pending_review', 'nodeId');

      expect(createRequest).toHaveBeenCalled();
      expect(fetchRequest).not.toHaveBeenCalled();
    });

    test('applies the status to the request in the state it was read in', async () => {
      const pullRequest = createPullRequest();

      fetchRequest.mockResolvedValue(createState({ state: 'closed', draft: true }));

      const result = await run(pullRequest, 'draft');

      expect(fetchRequest).toHaveBeenCalledWith(pullRequest);
      expect(applyStatus).toHaveBeenCalledWith({
        pullRequest,
        status: 'draft',
        state: 'closed',
        draft: true,
      });
      expect(result).toMatchObject({ number: 5, status: 'draft', closed: true });
      expect(result.updatedDate).toBeInstanceOf(Date);
    });

    test('keeps a closed request marked when it can’t be found', async () => {
      fetchRequest.mockResolvedValue(undefined);

      const pullRequest = { ...createPullRequest(), closed: true };

      expect((await run(pullRequest, 'draft')).closed).toBe(true);
      expect((await run(createPullRequest(), 'draft')).closed).toBeUndefined();
      // Handing the entry over reopens the request
      expect((await run(pullRequest, 'pending_review')).closed).toBeUndefined();
    });

    test('carries on with what the entry knows when the request can’t be found', async () => {
      const pullRequest = createPullRequest();

      fetchRequest.mockResolvedValue(undefined);

      await expect(run(pullRequest, 'pending_review')).resolves.toMatchObject({
        number: 5,
        status: 'pending_review',
      });

      expect(applyStatus).toHaveBeenCalledWith({
        pullRequest,
        status: 'pending_review',
        state: undefined,
        draft: undefined,
      });
    });

    test('reports an entry whose request was merged with nothing left as published', async () => {
      const state = createState({ merged: true });

      fetchRequest.mockResolvedValue(state);
      fetchBranchHead.mockResolvedValue('head1');

      await expect(run(createPullRequest(), 'draft')).rejects.toThrow(ENTRY_ALREADY_PUBLISHED);

      expect(state.getMergedSHA).toHaveBeenCalled();
      expect(deleteBranch).toHaveBeenCalledWith(branch);
      expect(applyStatus).not.toHaveBeenCalled();
    });

    test('opens a fresh request for a branch committed to since the merge', async () => {
      const created = createPullRequest({ number: 6 });

      fetchRequest.mockResolvedValue(createState({ merged: true }));
      fetchBranchHead.mockResolvedValue('head2');
      createRequest.mockResolvedValue(created);

      await expect(run(createPullRequest(), 'pending_review')).resolves.toBe(created);

      expect(deleteBranch).not.toHaveBeenCalled();
      expect(applyStatus).not.toHaveBeenCalled();
      expect(createRequest).toHaveBeenCalledWith({
        branch,
        title: 'Hello',
        status: 'pending_review',
        description: 'Automatically generated by Sveltia CMS',
      });
    });

    test('drops a request that is no longer the entry’s', async () => {
      const state = createState({ isEntryRequest: false });

      fetchRequest.mockResolvedValue(state);

      const result = await run(createPullRequest(), 'draft');

      expect(result).toMatchObject({
        number: undefined,
        nodeId: undefined,
        url: undefined,
        status: 'draft',
      });
      expect(state.getMergedSHA).not.toHaveBeenCalled();
      expect(fetchRequest).toHaveBeenCalledTimes(1);
      expect(applyStatus).not.toHaveBeenCalled();
    });

    test('doesn’t check the branch of a merged request that isn’t the entry’s', async () => {
      const state = createState({ merged: true, isEntryRequest: false });

      fetchRequest.mockResolvedValue(state);
      createRequest.mockResolvedValue(createPullRequest({ number: 6 }));

      await run(createPullRequest(), 'pending_review');

      expect(state.getMergedSHA).not.toHaveBeenCalled();
      expect(fetchBranchHead).not.toHaveBeenCalled();
      expect(createRequest).toHaveBeenCalled();
    });
  });

  describe('createDraftPullRequest', () => {
    test('stands in for the merge request a draft doesn’t have yet', () => {
      const date = new Date('2026-01-01T00:00:00Z');

      expect(
        createDraftPullRequest({
          commit: /** @type {any} */ ({ date, sha: 'abc' }),
          branch: 'cms/posts/hello',
          title: 'Create Hello',
        }),
      ).toEqual({
        title: 'Create Hello',
        branch: 'cms/posts/hello',
        status: 'draft',
        createdDate: date,
        updatedDate: date,
        files: [],
        canMerge: false,
      });
    });
  });
});
