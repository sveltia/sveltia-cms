import { describe, expect, test } from 'vitest';

import { targetsBaseBranch, toPullRequestCommit } from './pull-request-commits';

describe('toPullRequestCommit()', () => {
  const message = 'Change\n\nCo-authored-by: Jane <jane@example.com>';

  test('lists the author and the person an app made the commit for', () => {
    expect(
      toPullRequestCommit({
        sha: 'a',
        authorName: 'cms[bot]',
        authorEmail: 'bot@example.com',
        message,
      }),
    ).toEqual({ sha: 'a', authorEmails: ['bot@example.com', 'jane@example.com'] });
  });

  test('isn’t misled by a commit title that looks like a trailer', () => {
    expect(
      toPullRequestCommit({
        sha: 'a',
        authorName: 'cms[bot]',
        authorEmail: 'bot@example.com',
        message: 'Co-authored-by: X <x@example.com>\n\nCo-authored-by: Jane <jane@example.com>',
      }).authorEmails,
    ).toEqual(['bot@example.com', 'x@example.com', 'jane@example.com']);
  });

  test('takes no co-author of someone’s own commit', () => {
    expect(
      toPullRequestCommit({
        sha: 'a',
        authorName: 'John',
        authorEmail: 'john@example.com',
        message,
      }),
    ).toEqual({ sha: 'a', authorEmails: ['john@example.com'] });
  });

  test('leaves out missing addresses', () => {
    expect(
      toPullRequestCommit({ sha: 'a', authorName: null, authorEmail: null, message: null }),
    ).toEqual({ sha: 'a', authorEmails: [] });
  });
});

describe('targetsBaseBranch()', () => {
  test('takes the configured branch', () => {
    expect(targetsBaseBranch('main', { branch: 'main' })).toBe(true);
    expect(targetsBaseBranch('other', { branch: 'main' })).toBe(false);
    expect(targetsBaseBranch(undefined, { branch: 'main' })).toBe(false);
    expect(targetsBaseBranch(undefined, {})).toBe(false);
  });

  test('prefers the base branch to the branch being edited', () => {
    const repository = { branch: 'cms/=changes/1', baseBranch: 'main' };

    expect(targetsBaseBranch('main', repository)).toBe(true);
    expect(targetsBaseBranch('cms/=changes/1', repository)).toBe(false);
  });
});
