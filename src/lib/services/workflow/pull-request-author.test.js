import { beforeEach, describe, expect, test } from 'vitest';

import { user } from '$lib/services/user/account.svelte';
import { isPullRequestAuthor } from '$lib/services/workflow/pull-request-author';

beforeEach(() => {
  user.account = undefined;
});

describe('isPullRequestAuthor()', () => {
  test('compares the logins', () => {
    const pullRequest = /** @type {any} */ ({ author: { login: 'alice' } });

    expect(isPullRequestAuthor(pullRequest)).toBe(false);
    user.account = /** @type {any} */ ({ login: 'bob' });
    expect(isPullRequestAuthor(pullRequest)).toBe(false);
    user.account = /** @type {any} */ ({ login: 'alice' });
    expect(isPullRequestAuthor(pullRequest)).toBe(true);
    expect(isPullRequestAuthor(/** @type {any} */ ({}))).toBe(false);
  });
});
