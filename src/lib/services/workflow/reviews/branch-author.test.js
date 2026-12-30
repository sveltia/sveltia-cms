import { beforeEach, describe, expect, test, vi } from 'vitest';

import { backend } from '$lib/services/backends';
import { user } from '$lib/services/user/account.svelte';
import {
  branchAuthors,
  getBranchAuthorship,
  isAssumedBranchAuthor,
  loadBranchAuthor,
} from '$lib/services/workflow/reviews/branch-author';
import { isBotSession, isOwnCommitEmail } from '$lib/services/workflow/reviews/session';

vi.mock('$lib/services/backends', () => ({ backend: { current: undefined } }));
vi.mock('$lib/services/user/account.svelte', () => ({ user: { account: undefined } }));
vi.mock('$lib/services/workflow/reviews/session', () => ({
  isBotSession: vi.fn(),
  isOwnCommitEmail: vi.fn(),
}));

/**
 * Create an entry.
 * @param {string | undefined} [headSHA] Head commit.
 * @returns {any} Entry.
 */
const createEntry = (headSHA = 'abc') => ({
  workflow: {
    pullRequest: {
      number: 1,
      branch: 'cms/posts/a',
      headSHA,
    },
  },
});

const fetchPullRequestCommits = vi.fn();
const account = /** @type {any} */ (user);
const current = /** @type {any} */ (backend);
const me = 'me@example.com';
const other = 'other@example.com';

/**
 * Create the list of a pull request’s commits.
 * @param {string[][]} emails Email addresses of each commit, the last one being the head.
 * @param {Record<string, any>} [props] Properties.
 * @returns {any} List.
 */
const createList = (emails, props = {}) => ({
  headSHA: 'abc',
  commits: emails.map((authorEmails, i) => ({
    sha: i === emails.length - 1 ? 'abc' : `${i}`,
    authorEmails,
  })),
  complete: true,
  ...props,
});

describe('workflow/reviews/branch-author', () => {
  beforeEach(() => {
    branchAuthors.current = {};
    current.current = { workflow: { fetchPullRequestCommits } };
    account.account = { email: me };
    vi.mocked(isBotSession).mockReturnValue(true);
    vi.mocked(isOwnCommitEmail).mockImplementation((email) => email === me);
    fetchPullRequestCommits.mockReset();
    fetchPullRequestCommits.mockResolvedValue(createList([[other]]));
  });

  test('is never an author for a session of the user’s own', async () => {
    vi.mocked(isBotSession).mockReturnValue(false);
    await loadBranchAuthor(createEntry());

    expect(fetchPullRequestCommits).not.toHaveBeenCalled();
    expect(getBranchAuthorship(createEntry())).toBe(false);
    expect(isAssumedBranchAuthor(createEntry())).toBe(false);
  });

  test('takes the user for the author until it’s known', () => {
    expect(getBranchAuthorship(createEntry())).toBeUndefined();
    expect(isAssumedBranchAuthor(createEntry())).toBe(true);
  });

  test('reads the commits of the pull request once', async () => {
    await loadBranchAuthor(createEntry());
    await loadBranchAuthor(createEntry());

    expect(isAssumedBranchAuthor(createEntry())).toBe(false);
    expect(fetchPullRequestCommits).toHaveBeenCalledExactlyOnceWith(
      createEntry().workflow.pullRequest,
    );
  });

  test('finds any of the addresses of a commit, and reads once while in flight', async () => {
    fetchPullRequestCommits.mockResolvedValue(createList([['bot@example.com', me], [other]]));
    account.account = { commitAuthor: { email: me } };

    await Promise.all([loadBranchAuthor(createEntry()), loadBranchAuthor(createEntry())]);

    expect(getBranchAuthorship(createEntry())).toBe(true);
    expect(fetchPullRequestCommits).toHaveBeenCalledOnce();
  });

  test('reads nothing without what it takes', async () => {
    await loadBranchAuthor(createEntry(''));
    await loadBranchAuthor(/** @type {any} */ ({ headSHA: 'abc' }));
    account.account = undefined;
    await loadBranchAuthor(createEntry());
    account.account = { email: me };
    current.current = {};
    await loadBranchAuthor(createEntry());
    current.current = undefined;
    await loadBranchAuthor(createEntry());

    expect(fetchPullRequestCommits).not.toHaveBeenCalled();
    expect(isAssumedBranchAuthor(createEntry())).toBe(true);
  });

  test('reads the commits of a change set or an asset request', async () => {
    const { pullRequest } = createEntry().workflow;

    fetchPullRequestCommits.mockResolvedValue(createList([[me]]));
    await loadBranchAuthor(pullRequest);

    expect(isAssumedBranchAuthor(pullRequest)).toBe(true);
    expect(fetchPullRequestCommits).toHaveBeenCalledWith(pullRequest);
  });

  test('stays unknown with an incomplete list, without reading it again', async () => {
    fetchPullRequestCommits.mockResolvedValue(createList([[other]], { complete: false }));
    await loadBranchAuthor(createEntry());
    await loadBranchAuthor(createEntry());

    expect(getBranchAuthorship(createEntry())).toBeUndefined();
    expect(isAssumedBranchAuthor(createEntry())).toBe(true);
    expect(fetchPullRequestCommits).toHaveBeenCalledOnce();
  });

  test('finds the user’s commit in an incomplete list', async () => {
    fetchPullRequestCommits.mockResolvedValue(createList([[me]], { complete: false }));
    await loadBranchAuthor(createEntry());

    expect(getBranchAuthorship(createEntry())).toBe(true);
  });

  test.each([
    ['of another head', { headSHA: 'def' }],
    ['of an unknown head', { headSHA: undefined }],
    ['lacking the head', { commits: [{ sha: '0', authorEmails: [other] }] }],
  ])('keeps nothing of a list %s, and reads it again', async (_label, props) => {
    fetchPullRequestCommits.mockResolvedValue(createList([[other]], props));
    await loadBranchAuthor(createEntry());

    expect(isAssumedBranchAuthor(createEntry())).toBe(true);

    fetchPullRequestCommits.mockResolvedValue(createList([[other]]));
    await loadBranchAuthor(createEntry());

    expect(isAssumedBranchAuthor(createEntry())).toBe(false);
    expect(fetchPullRequestCommits).toHaveBeenCalledTimes(2);
  });

  test('stays unknown after a failure, and tries again', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    fetchPullRequestCommits.mockRejectedValue(new Error('Offline'));
    await loadBranchAuthor(createEntry());

    expect(getBranchAuthorship(createEntry())).toBeUndefined();
    expect(consoleError).toHaveBeenCalled();

    fetchPullRequestCommits.mockResolvedValue(createList([[other]]));
    await loadBranchAuthor(createEntry());

    expect(getBranchAuthorship(createEntry())).toBe(false);
    consoleError.mockRestore();
  });
});
