import { describe, expect, test } from 'vitest';

import { getUserScope } from './scope';

describe('getUserScope()', () => {
  test('uses an ID that doesn’t change', () => {
    expect(getUserScope({ backendName: 'github', id: 12, login: 'a' })).toBe('id-12');
    expect(
      getUserScope({ backendName: 'github', role: 'editor', additionsUserId: 'u/1', login: 'a' }),
    ).toBe('additions-u%2F1');
  });

  test('falls back to the login name', () => {
    expect(getUserScope({ backendName: 'gitea', login: 'a b' })).toBe('login-a%20b');
  });

  test('doesn’t take a missing or empty ID for one', () => {
    expect(getUserScope(/** @type {any} */ ({ backendName: 'gitea', id: null, login: 'a' }))).toBe(
      'login-a',
    );
    expect(getUserScope({ backendName: 'gitea', id: 0, login: 'b' })).toBe('login-b');
    expect(getUserScope(/** @type {any} */ ({ backendName: 'gitea', id: '', login: 'c' }))).toBe(
      'login-c',
    );
    expect(getUserScope(/** @type {any} */ ({ backendName: 'gitea', id: null }))).toBeUndefined();
    expect(getUserScope(/** @type {any} */ ({ backendName: 'gitea', id: 'a/1' }))).toBe('id-a%2F1');
  });

  test('takes anyone as the same user with a backend without accounts', () => {
    expect(getUserScope({ backendName: 'local' })).toBe('local');
    expect(getUserScope(/** @type {any} */ ({ backendName: 'test-repo' }))).toBe('local');
  });

  test('gives no key while it isn’t known who the user is', () => {
    expect(getUserScope(undefined)).toBeUndefined();
    expect(getUserScope(null)).toBeUndefined();
    // Cached while a sign-in popup is open
    expect(getUserScope({ backendName: 'github' })).toBeUndefined();
    // Cached by an earlier version
    expect(getUserScope({ backendName: 'github', role: 'admin', login: 'a' })).toBeUndefined();
  });
});
