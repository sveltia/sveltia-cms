import { beforeEach, describe, expect, test, vi } from 'vitest';

import { promptCommitMessage } from '$lib/services/backends/commit-prompt';
import { buildFreshChanges } from '$lib/services/backends/fresh-changes';
import { ensureVerifiedSession } from '$lib/services/backends/offline-session';
import { tryCheckForRemoteChanges } from '$lib/services/backends/remote-check';

vi.mock('$lib/services/backends/commit-prompt', () => ({ promptCommitMessage: vi.fn() }));
vi.mock('$lib/services/backends/offline-session', () => ({ ensureVerifiedSession: vi.fn() }));
vi.mock('$lib/services/backends/remote-check', () => ({ tryCheckForRemoteChanges: vi.fn() }));

describe('buildFreshChanges()', () => {
  /** Text in the repository. */
  let remoteText = '';
  /** Text in the stores. */
  let text = '';

  const build = vi.fn(async () => ({
    changes: text ? [{ action: /** @type {const} */ ('update'), path: 'a.md', data: text }] : [],
    count: text.length,
  }));

  /**
   * Get the commit options.
   * @param {{ count: number }} result Build result.
   * @returns {any} Options.
   */
  const getOptions = ({ count }) => ({ commitType: 'update', count });

  beforeEach(() => {
    text = 'old';
    remoteText = 'newer';
    vi.mocked(tryCheckForRemoteChanges).mockImplementation(async () => {
      text = remoteText;

      return true;
    });
    vi.mocked(promptCommitMessage).mockImplementation(async (_changes, options) => options);
  });

  test('builds the changes once the stores are up to date', async () => {
    expect(await buildFreshChanges({ build, getOptions })).toEqual({
      changes: [{ action: 'update', path: 'a.md', data: 'newer' }],
      count: 5,
      options: { commitType: 'update', count: 5 },
    });
    expect(build).toHaveBeenCalledOnce();
    expect(vi.mocked(ensureVerifiedSession).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(tryCheckForRemoteChanges).mock.invocationCallOrder[0],
    );
  });

  test('builds the changes again once the user has entered a commit message', async () => {
    vi.mocked(promptCommitMessage).mockImplementation(async (_changes, options) => {
      remoteText = 'newest';

      // Left empty, which still counts as an answer
      return { ...options, userMessage: '' };
    });

    expect(await buildFreshChanges({ build, getOptions })).toEqual({
      changes: [{ action: 'update', path: 'a.md', data: 'newest' }],
      count: 6,
      options: { commitType: 'update', count: 6, userMessage: '' },
    });
  });

  test('asks for no commit message without changes', async () => {
    remoteText = '';

    expect(await buildFreshChanges({ build, getOptions })).toMatchObject({ changes: [] });
    expect(promptCommitMessage).not.toHaveBeenCalled();
  });

  test('builds nothing if the session can’t be resumed', async () => {
    vi.mocked(ensureVerifiedSession).mockRejectedValueOnce(new Error('offline'));

    await expect(buildFreshChanges({ build, getOptions })).rejects.toThrow('offline');
    expect(build).not.toHaveBeenCalled();
  });
});
