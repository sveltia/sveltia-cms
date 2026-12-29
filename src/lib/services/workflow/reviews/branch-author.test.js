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
vi.mock('$lib/services/contents/entry/paths', () => ({
  getEntryPaths: vi.fn(() => ['content/a.md']),
}));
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
      files: [{ path: 'content/a.md' }, { path: 'content/b.md', previousPath: 'content/c.md' }],
    },
  },
});

const fetchFileCommits = vi.fn();
const account = /** @type {any} */ (user);
const current = /** @type {any} */ (backend);

describe('workflow/reviews/branch-author', () => {
  beforeEach(() => {
    branchAuthors.current = {};
    current.current = { fetchFileCommits };
    account.account = { email: 'me@example.com' };
    vi.mocked(isBotSession).mockReturnValue(true);
    vi.mocked(isOwnCommitEmail).mockImplementation((email) => email === 'me@example.com');
    fetchFileCommits.mockReset();
  });

  test('is never an author for a session of the user’s own', async () => {
    vi.mocked(isBotSession).mockReturnValue(false);
    await loadBranchAuthor(createEntry());

    expect(fetchFileCommits).not.toHaveBeenCalled();
    expect(getBranchAuthorship(createEntry())).toBe(false);
    expect(isAssumedBranchAuthor(createEntry())).toBe(false);
  });

  test('takes the user for the author until it’s known', () => {
    expect(getBranchAuthorship(createEntry())).toBeUndefined();
    expect(isAssumedBranchAuthor(createEntry())).toBe(true);
  });

  test('looks for a commit of the user only on the branch', async () => {
    fetchFileCommits.mockImplementation(async (_paths, ref) =>
      ref
        ? [
            { sha: 'shared', authorEmail: 'me@example.com' },
            { sha: 'new', authorEmail: 'other@example.com' },
          ]
        : [{ sha: 'shared', authorEmail: 'me@example.com' }],
    );

    await loadBranchAuthor(createEntry());

    expect(isAssumedBranchAuthor(createEntry())).toBe(false);
    expect(fetchFileCommits).toHaveBeenCalledWith(
      ['content/a.md', 'content/b.md', 'content/c.md'],
      { sha: 'abc', branch: 'cms/posts/a' },
    );

    // Known, so nothing is read again
    await loadBranchAuthor(createEntry());
    expect(fetchFileCommits).toHaveBeenCalledTimes(2);
  });

  test('finds the user’s commit, and reads once while in flight', async () => {
    fetchFileCommits.mockImplementation(async (_paths, ref) =>
      ref ? [{ sha: 'new', authorEmail: 'me@example.com' }] : [],
    );
    account.account = { commitAuthor: { email: 'me@example.com' } };

    await Promise.all([loadBranchAuthor(createEntry()), loadBranchAuthor(createEntry())]);

    expect(isAssumedBranchAuthor(createEntry())).toBe(true);
    expect(getBranchAuthorship(createEntry())).toBe(true);
    expect(fetchFileCommits).toHaveBeenCalledTimes(2);
  });

  test('reads nothing without what it takes', async () => {
    await loadBranchAuthor(createEntry(''));
    account.account = undefined;
    await loadBranchAuthor(createEntry());
    account.account = { email: 'me@example.com' };
    current.current = {};
    await loadBranchAuthor(createEntry());
    current.current = undefined;
    await loadBranchAuthor(createEntry());

    expect(fetchFileCommits).not.toHaveBeenCalled();
  });

  test('reads the files of a change set or an asset request', async () => {
    const { pullRequest } = createEntry().workflow;

    fetchFileCommits.mockImplementation(async (_paths, ref) =>
      ref ? [{ sha: 'new', authorEmail: 'me@example.com' }] : [],
    );
    await loadBranchAuthor(pullRequest);

    expect(isAssumedBranchAuthor(pullRequest)).toBe(true);
    expect(fetchFileCommits).toHaveBeenCalledWith(
      ['content/a.md', 'content/b.md', 'content/c.md'],
      { sha: 'abc', branch: 'cms/posts/a' },
    );
  });

  test('stays unknown when the history read is cut off, without reading it again', async () => {
    fetchFileCommits.mockImplementation(async (_paths, ref) =>
      ref
        ? Array.from({ length: 100 }, (_, i) => ({ sha: `${i}`, authorEmail: 'a@example.com' }))
        : [],
    );
    await loadBranchAuthor(createEntry());
    await loadBranchAuthor(createEntry());

    expect(getBranchAuthorship(createEntry())).toBeUndefined();
    expect(isAssumedBranchAuthor(createEntry())).toBe(true);
    expect(fetchFileCommits).toHaveBeenCalledTimes(2);
  });

  test('finds the user’s commit in a history read that is cut off', async () => {
    fetchFileCommits.mockImplementation(async (_paths, ref) =>
      ref
        ? Array.from({ length: 100 }, (_, i) => ({ sha: `${i}`, authorEmail: 'me@example.com' }))
        : [],
    );
    await loadBranchAuthor(createEntry());

    expect(getBranchAuthorship(createEntry())).toBe(true);
  });

  test('stays unknown after a failure, and tries again', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    fetchFileCommits.mockRejectedValue(new Error('Offline'));
    await loadBranchAuthor(createEntry());

    expect(getBranchAuthorship(createEntry())).toBeUndefined();
    expect(consoleError).toHaveBeenCalled();

    fetchFileCommits.mockResolvedValue([]);
    await loadBranchAuthor(createEntry());

    expect(getBranchAuthorship(createEntry())).toBe(false);
    consoleError.mockRestore();
  });
});
