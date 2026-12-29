import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { isAdditionsEnabled } from '$lib/services/app/additions';
import { user } from '$lib/services/user/account.svelte';
import {
  getReviewSignature,
  isBotSession,
  isOwnCommitEmail,
} from '$lib/services/workflow/reviews/session';

vi.mock('$lib/services/app/additions', () => ({ isAdditionsEnabled: vi.fn() }));
vi.mock('$lib/services/user/account.svelte', () => ({ user: { account: undefined } }));

/** The account is read-only outside its module. */
const mockUser = /** @type {{ account: any }} */ (user);

describe('workflow/reviews/session', () => {
  beforeEach(() => {
    vi.mocked(isAdditionsEnabled).mockReturnValue(true);
  });

  afterEach(() => {
    mockUser.account = undefined;
  });

  test('isBotSession() is true with Additions and no Git account of the user’s own', () => {
    expect(isBotSession()).toBe(true);
    mockUser.account = { ownGitToken: false };
    expect(isBotSession()).toBe(true);
    mockUser.account = { ownGitToken: true };
    expect(isBotSession()).toBe(false);
    vi.mocked(isAdditionsEnabled).mockReturnValue(false);
    mockUser.account = undefined;
    expect(isBotSession()).toBe(false);
  });

  test('getReviewSignature() names the user without their email', () => {
    mockUser.account = { ownGitToken: true };
    expect(getReviewSignature()).toBeUndefined();

    mockUser.account = { commitAuthor: { name: 'Author' }, name: 'Name', login: 'login' };
    expect(getReviewSignature()).toEqual({ name: 'Author', login: 'login' });
    mockUser.account = { name: 'Name', email: 'a@example.com' };
    expect(getReviewSignature()).toEqual({ name: 'Name', login: 'Name' });
    mockUser.account = { login: 'login' };
    expect(getReviewSignature()).toEqual({ name: 'login', login: 'login' });
    mockUser.account = undefined;
    expect(getReviewSignature()).toEqual({ name: 'Unknown user', login: 'Unknown user' });
  });

  test('isOwnCommitEmail() compares email addresses regardless of case', () => {
    expect(isOwnCommitEmail('a@example.com')).toBe(false);
    mockUser.account = { email: 'A@example.com' };
    expect(isOwnCommitEmail('a@Example.com')).toBe(true);
    expect(isOwnCommitEmail(undefined)).toBe(false);
    mockUser.account = { email: 'a@example.com', commitAuthor: { email: 'b@example.com' } };
    expect(isOwnCommitEmail('a@example.com')).toBe(false);
    expect(isOwnCommitEmail('b@example.com')).toBe(true);
  });
});
