import { describe, expect, test } from 'vitest';

import { getEntryPullRequest } from '$lib/services/workflow/entry-pull-request';

describe('getEntryPullRequest', () => {
  test('returns the pull request of an unpublished entry', () => {
    const pullRequest = { number: 1, branch: 'cms/posts/hello' };
    const entry = /** @type {any} */ ({ slug: 'hello', workflow: { pullRequest } });

    expect(getEntryPullRequest(entry)).toBe(pullRequest);
  });

  test('returns nothing for a published entry or without an entry', () => {
    expect(getEntryPullRequest(/** @type {any} */ ({ slug: 'hello' }))).toBeUndefined();
    expect(getEntryPullRequest(undefined)).toBeUndefined();
    expect(getEntryPullRequest(null)).toBeUndefined();
  });
});
