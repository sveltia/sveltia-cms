// @ts-nocheck
import { describe, expect, it, vi } from 'vitest';

import { createCommitMessage } from '$lib/services/backends/git/shared/commits';

import { createPullRequestTitle } from './title';

vi.mock('$lib/services/backends/git/shared/commits');

describe('createPullRequestTitle()', () => {
  it('returns the commit message as it is when it fits', () => {
    vi.mocked(createCommitMessage).mockReturnValue('Update Post “a”');

    expect(createPullRequestTitle([], { commitType: 'update' })).toBe('Update Post “a”');
    expect(createCommitMessage).toHaveBeenCalledWith([], { commitType: 'update' });
  });

  it('cuts a long message, leaving room for the draft prefix', () => {
    vi.mocked(createCommitMessage).mockReturnValue('a'.repeat(300));

    expect(createPullRequestTitle([], { commitType: 'update' })).toBe(`${'a'.repeat(247)}…`);
  });
});
