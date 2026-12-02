import { beforeEach, describe, expect, test, vi } from 'vitest';

import { loadAdditions } from '$lib/services/app/additions';
import { getUserProfile } from '$lib/services/backends/git/gitea/user';
import {
  signInToBackend,
  signOut as signOutFromBackend,
} from '$lib/services/backends/git/shared/auth';

import { getTokenPageURL, signIn, signOut } from './auth.js';

const { additions } = vi.hoisted(() => ({
  additions: {
    signInWithAdditions: vi.fn(async () => ({ backendName: 'gitea', login: 'ada' })),
    signOutFromAdditions: vi.fn(async () => undefined),
  },
}));

// Mock dependencies
vi.mock('$lib/services/app/additions', () => ({ loadAdditions: vi.fn(async () => undefined) }));

vi.mock('$lib/services/backends/git/gitea/constants', () => ({
  BACKEND_NAME: 'gitea',
}));

vi.mock('$lib/services/backends/git/gitea/user', () => ({
  getUserProfile: vi.fn(),
}));

vi.mock('$lib/services/backends/git/shared/api', () => ({
  apiConfig: {
    clientId: 'test-client-id',
    authURL: 'https://gitea.example.com/oauth/authorize',
    tokenURL: 'https://gitea.example.com/oauth/token',
  },
}));

vi.mock('$lib/services/backends/git/shared/auth', () => ({
  signInToBackend: vi.fn(),
  signOut: vi.fn(async () => undefined),
}));

describe('Gitea Auth Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getTokenPageURL', () => {
    test.each([
      ['https://gitea.com', 'https://gitea.com/user/settings/applications'],
      ['https://codeberg.org', 'https://codeberg.org/user/settings/applications'],
      ['https://git.example.com', 'https://git.example.com/user/settings/applications'],
      [
        'https://gitea.example.com:3000',
        'https://gitea.example.com:3000/user/settings/applications',
      ],
      // A self-hosted instance under a subpath
      ['https://example.com/gitea', 'https://example.com/gitea/user/settings/applications'],
    ])('returns the token page of %s', (instanceURL, expected) => {
      expect(getTokenPageURL(instanceURL)).toBe(expected);
    });
  });

  describe('signIn', () => {
    test('delegates to the shared sign-in with the backend’s user profile fetcher', async () => {
      const mockUser = /** @type {any} */ ({
        id: 123,
        login: 'testuser',
        name: 'Test User',
        backendName: 'gitea',
      });

      vi.mocked(signInToBackend).mockResolvedValue(mockUser);

      const options = { token: 'existing-token', auto: false };
      const result = await signIn(options);

      expect(signInToBackend).toHaveBeenCalledWith({ options, getUserProfile });
      expect(result).toEqual(mockUser);
    });

    test('returns undefined when the shared sign-in returns undefined', async () => {
      vi.mocked(signInToBackend).mockResolvedValue(undefined);

      const result = await signIn({ auto: true });

      expect(result).toBeUndefined();
    });
  });

  describe('signOut', () => {
    test('signs out with the shared sign-out', async () => {
      await expect(signOut()).resolves.toBeUndefined();
      expect(signOutFromBackend).toHaveBeenCalled();
    });
  });

  describe('with Sveltia CMS Additions', () => {
    beforeEach(() => {
      vi.mocked(loadAdditions).mockResolvedValue(/** @type {any} */ (additions));
    });

    test('signs in and out with the service', async () => {
      const options = { auto: false };

      await expect(signIn(options)).resolves.toEqual({ backendName: 'gitea', login: 'ada' });
      expect(additions.signInWithAdditions).toHaveBeenCalledWith(options);
      expect(signInToBackend).not.toHaveBeenCalled();

      await signOut();
      expect(additions.signOutFromAdditions).toHaveBeenCalled();
      expect(signOutFromBackend).not.toHaveBeenCalled();
    });
  });
});
