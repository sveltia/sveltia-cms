import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TokenRefreshRefusedError } from '$lib/services/backends/git/shared/token-refresh-error';
import { NetworkError } from '$lib/services/utils/networking';

import { apiConfig, graphqlVars, isRefreshedElsewhere, refreshAccessToken } from './api';
import * as apiModule from './api';

// Mock @sveltia/i18n
vi.mock('@sveltia/i18n', () => ({
  _: vi.fn(() => 'Token refresh failed'),
}));

// Mock user store
const mockUserState = vi.hoisted(() => ({ account: /** @type {any} */ (null) }));

vi.mock('$lib/services/user/account.svelte', () => ({
  user: mockUserState,
}));

// Mock networking utils
vi.mock('$lib/services/utils/networking', () => ({
  /**
   *
   */
  NetworkError: class extends Error {},
  fetchWithNetworkError: vi.fn((/** @type {Parameters<typeof fetch>} */ ...args) => fetch(...args)),
  isSecureURL: vi.fn(
    (url) =>
      url.startsWith('https://') ||
      url.startsWith('http://localhost') ||
      url.startsWith('http://127.0.0.1'),
  ),
  sendRequest: vi.fn(),
}));

// Mock global fetch
global.fetch = vi.fn();

describe('api.js', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUserState.account = null;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('Exported functions', () => {
    it('should export all required functions', async () => {
      expect(typeof apiModule.fetchAPI).toBe('function');
      expect(typeof apiModule.fetchGraphQL).toBe('function');
      expect(typeof apiModule.refreshAccessToken).toBe('function');
    });
  });

  describe('apiConfig', () => {
    it('should be defined as an object', () => {
      expect(apiConfig).toBeDefined();
      expect(typeof apiConfig).toBe('object');
    });

    it('should have expected properties', () => {
      expect(apiConfig).toHaveProperty('clientId');
      expect(apiConfig).toHaveProperty('authScope');
      expect(apiConfig).toHaveProperty('authURL');
      expect(apiConfig).toHaveProperty('tokenURL');
      expect(apiConfig).toHaveProperty('authScheme');
      expect(apiConfig).toHaveProperty('restBaseURL');
      expect(apiConfig).toHaveProperty('graphqlBaseURL');
      expect(apiConfig).toHaveProperty('includeCredentials');
    });

    it('should have empty string defaults', () => {
      expect(apiConfig.clientId).toBe('');
      expect(apiConfig.authScope).toBe('');
      expect(apiConfig.authURL).toBe('');
      expect(apiConfig.tokenURL).toBe('');
      expect(apiConfig.restBaseURL).toBe('');
      expect(apiConfig.graphqlBaseURL).toBe('');
    });

    it('should have token auth scheme as default', () => {
      expect(apiConfig.authScheme).toBe('token');
    });

    it('should have includeCredentials as false by default', () => {
      expect(apiConfig.includeCredentials).toBe(false);
    });
  });

  describe('graphqlVars', () => {
    it('should be defined as an empty object', () => {
      expect(graphqlVars).toBeDefined();
      expect(typeof graphqlVars).toBe('object');
      expect(Object.keys(graphqlVars)).toHaveLength(0);
    });
  });

  describe('refreshAccessToken', () => {
    it('should refresh token successfully', async () => {
      const mockResponse = new Response(
        JSON.stringify({
          access_token: 'new-access-token',
          refresh_token: 'new-refresh-token',
        }),
        { status: 200, statusText: 'OK' },
      );

      vi.mocked(fetch).mockResolvedValue(mockResponse);

      const result = await refreshAccessToken({
        clientId: 'test-client-id',
        tokenURL: 'https://api.github.com/oauth/token',
        refreshToken: 'old-refresh-token',
      });

      expect(fetch).toHaveBeenCalledWith('https://api.github.com/oauth/token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          grant_type: 'refresh_token',
          client_id: 'test-client-id',
          refresh_token: 'old-refresh-token',
        }),
      });

      expect(result).toEqual({
        token: 'new-access-token',
        refreshToken: 'new-refresh-token',
      });
    });

    it('should update user state when refreshing token successfully', async () => {
      mockUserState.account = { token: 'old-token', refreshToken: 'old-refresh-token' };

      const mockResponse = new Response(
        JSON.stringify({
          access_token: 'new-access-token',
          refresh_token: 'new-refresh-token',
        }),
        { status: 200, statusText: 'OK' },
      );

      vi.mocked(fetch).mockResolvedValue(mockResponse);

      await refreshAccessToken({
        clientId: 'test-client-id',
        tokenURL: 'https://api.github.com/oauth/token',
        refreshToken: 'old-refresh-token',
      });

      expect(mockUserState.account).toEqual({
        token: 'new-access-token',
        refreshToken: 'new-refresh-token',
      });
    });

    it('should update the role and commit author that Sveltia CMS Additions returns', async () => {
      mockUserState.account = {
        backendName: 'github',
        token: 'old',
        refreshToken: 'session-token',
        role: 'editor',
      };

      vi.mocked(fetch).mockResolvedValue(
        Response.json({
          access_token: 'new-access-token',
          refresh_token: 'session-token',
          user: { role: 'viewer' },
          git: {
            kind: 'installation',
            commit_author: { mode: 'bot', name: 'Ed', email: 'ed@example.com' },
          },
        }),
      );

      await refreshAccessToken({
        clientId: '',
        tokenURL: 'https://additions.example.com/v1/auth/token',
        refreshToken: 'session-token',
      });

      expect(mockUserState.account).toEqual({
        backendName: 'github',
        token: 'new-access-token',
        refreshToken: 'session-token',
        role: 'viewer',
        commitAuthor: { mode: 'bot', name: 'Ed', email: 'ed@example.com' },
        ownGitToken: false,
      });
    });

    it('should not update an account that has moved on during the refresh', async () => {
      // A new session, e.g. after a password change, or another user signed in meanwhile
      mockUserState.account = { token: 'other-token', refreshToken: 'other-session' };
      vi.mocked(fetch).mockResolvedValue(
        Response.json({ access_token: 'new-access-token', refresh_token: 'old-session' }),
      );

      await refreshAccessToken({
        clientId: '',
        tokenURL: 'https://additions.example.com/v1/auth/token',
        refreshToken: 'old-session',
      });

      expect(mockUserState.account).toEqual({
        token: 'other-token',
        refreshToken: 'other-session',
      });
    });

    it('should not update user state when user is null', async () => {
      mockUserState.account = null;

      const mockResponse = new Response(
        JSON.stringify({
          access_token: 'new-access-token',
          refresh_token: 'new-refresh-token',
        }),
        { status: 200, statusText: 'OK' },
      );

      vi.mocked(fetch).mockResolvedValue(mockResponse);

      await refreshAccessToken({
        clientId: 'test-client-id',
        tokenURL: 'https://api.github.com/oauth/token',
        refreshToken: 'old-refresh-token',
      });

      expect(mockUserState.account).toBeNull();
    });

    it('should tell a request that got no answer from a refusal', async () => {
      vi.mocked(fetch).mockRejectedValue(new Error('Network error'));

      const error = await refreshAccessToken({
        clientId: 'test-client-id',
        tokenURL: 'https://api.github.com/oauth/token',
        refreshToken: 'old-refresh-token',
      }).catch((ex) => ex);

      expect(error).toBeInstanceOf(NetworkError);
      expect(error.message).toBe('Token refresh failed');

      // Never sent to an insecure URL, which isn’t a network error
      const insecureError = await refreshAccessToken({
        clientId: 'test-client-id',
        tokenURL: 'http://example.com/oauth/token',
        refreshToken: 'old-refresh-token',
      }).catch((ex) => ex);

      expect(insecureError).not.toBeInstanceOf(NetworkError);
      expect(insecureError.message).toBe('Token refresh failed');
    });

    it('should handle non-ok response', async () => {
      const mockResponse = new Response('', { status: 401, statusText: 'Unauthorized' });

      vi.mocked(fetch).mockResolvedValue(mockResponse);

      await expect(
        refreshAccessToken({
          clientId: 'test-client-id',
          tokenURL: 'https://api.github.com/oauth/token',
          refreshToken: 'old-refresh-token',
        }),
      ).rejects.toThrow('Token refresh failed');
    });

    it('should tell a refusal from a passing failure', async () => {
      /**
       * Refresh the token with the given response.
       * @param {Response} response Response.
       * @returns {Promise<any>} Error.
       */
      const refresh = (response) => {
        vi.mocked(fetch).mockResolvedValueOnce(response);

        return refreshAccessToken({
          clientId: 'test-client-id',
          tokenURL: 'https://api.github.com/oauth/token',
          refreshToken: 'old-refresh-token',
        }).catch((ex) => ex);
      };

      const refused = JSON.stringify({ error: 'bad_refresh_token' });

      expect(await refresh(new Response('', { status: 400 }))).toBeInstanceOf(
        TokenRefreshRefusedError,
      );
      expect(await refresh(new Response(refused))).toBeInstanceOf(TokenRefreshRefusedError);

      const unavailable = await refresh(new Response('', { status: 503 }));

      expect(unavailable.message).toBe('Token refresh failed');
      expect(unavailable).not.toBeInstanceOf(TokenRefreshRefusedError);
      expect(await refresh(new Response('', { status: 429 }))).not.toBeInstanceOf(
        TokenRefreshRefusedError,
      );
      expect(await refresh(new Response('<html></html>'))).not.toBeInstanceOf(
        TokenRefreshRefusedError,
      );
    });

    it('should keep the session when a failed refresh comes back with 200 OK', async () => {
      mockUserState.account = { token: 'old-token', refreshToken: 'old-refresh' };

      await Promise.all(
        [JSON.stringify({ error: 'bad_refresh_token' }), '<html></html>'].map(async (body) => {
          vi.mocked(fetch).mockResolvedValueOnce(new Response(body, { status: 200 }));

          await expect(
            refreshAccessToken({
              clientId: 'test-client-id',
              tokenURL: 'https://api.github.com/oauth/token',
              refreshToken: `old-refresh-${body.length}`,
            }),
          ).rejects.toThrow('Token refresh failed');
        }),
      );

      expect(mockUserState.account).toEqual({ token: 'old-token', refreshToken: 'old-refresh' });
    });

    it('should keep the refresh token when the service doesn’t return a new one', async () => {
      mockUserState.account = { token: 'old-token', refreshToken: 'old-refresh' };

      vi.mocked(fetch).mockResolvedValue(
        new Response(JSON.stringify({ access_token: 'new-access-token' }), { status: 200 }),
      );

      const result = await refreshAccessToken({
        clientId: 'test-client-id',
        tokenURL: 'https://api.github.com/oauth/token',
        refreshToken: 'old-refresh',
      });

      expect(result).toEqual({ token: 'new-access-token', refreshToken: 'old-refresh' });
      expect(mockUserState.account).toEqual(result);
    });

    it('should reject insecure token refresh URLs', async () => {
      await expect(
        refreshAccessToken({
          clientId: 'test-client-id',
          tokenURL: 'http://api.example.com/oauth/token',
          refreshToken: 'old-refresh-token',
        }),
      ).rejects.toThrow('Token refresh failed');

      expect(fetch).not.toHaveBeenCalled();
    });

    it('should include credentials in request when apiConfig.includeCredentials is true', async () => {
      const mockResponse = new Response(
        JSON.stringify({ access_token: 'new-token', refresh_token: 'new-refresh' }),
        { status: 200, statusText: 'OK' },
      );

      vi.mocked(fetch).mockResolvedValue(mockResponse);

      Object.assign(apiConfig, { includeCredentials: true });

      await refreshAccessToken({
        clientId: 'test-client-id',
        tokenURL: 'https://api.github.com/oauth/token',
        refreshToken: 'old-refresh-token',
      });

      expect(fetch).toHaveBeenCalledWith(
        'https://api.github.com/oauth/token',
        expect.objectContaining({ credentials: 'include' }),
      );

      Object.assign(apiConfig, { includeCredentials: false });
    });

    it('should not include credentials when apiConfig.includeCredentials is false', async () => {
      const mockResponse = new Response(
        JSON.stringify({ access_token: 'new-token', refresh_token: 'new-refresh' }),
        { status: 200, statusText: 'OK' },
      );

      vi.mocked(fetch).mockResolvedValue(mockResponse);

      Object.assign(apiConfig, { includeCredentials: false });

      await refreshAccessToken({
        clientId: 'test-client-id',
        tokenURL: 'https://api.github.com/oauth/token',
        refreshToken: 'old-refresh-token',
      });

      expect(fetch).toHaveBeenCalledWith(
        'https://api.github.com/oauth/token',
        expect.not.objectContaining({ credentials: expect.anything() }),
      );
    });
  });

  describe('refreshAccessToken with concurrent requests', () => {
    it('should share one refresh between requests using the same refresh token', async () => {
      vi.mocked(fetch).mockImplementation(async () =>
        Response.json({ access_token: 'new-token', refresh_token: 'new-refresh' }),
      );

      const args = {
        clientId: 'test-client-id',
        tokenURL: 'https://api.github.com/oauth/token',
        refreshToken: 'shared-refresh-token',
      };

      // A single-use refresh token would make every refresh but the first fail
      const results = await Promise.all([refreshAccessToken(args), refreshAccessToken(args)]);

      expect(fetch).toHaveBeenCalledOnce();
      expect(results).toEqual([
        { token: 'new-token', refreshToken: 'new-refresh' },
        { token: 'new-token', refreshToken: 'new-refresh' },
      ]);

      // Once done, the next refresh is sent again
      await refreshAccessToken(args);

      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('should let a later refresh retry after a failed one', async () => {
      const args = {
        clientId: 'test-client-id',
        tokenURL: 'https://api.github.com/oauth/token',
        refreshToken: 'failing-refresh-token',
      };

      vi.mocked(fetch).mockResolvedValueOnce(new Response('', { status: 500 }));
      await expect(refreshAccessToken(args)).rejects.toThrow('Token refresh failed');

      vi.mocked(fetch).mockResolvedValueOnce(
        Response.json({ access_token: 'new-token', refresh_token: 'new-refresh' }),
      );
      await expect(refreshAccessToken(args)).resolves.toEqual({
        token: 'new-token',
        refreshToken: 'new-refresh',
      });
    });

    it('should take the token another request has refreshed instead of refreshing again', async () => {
      const { fetchAPI } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      mockUserState.account = { token: 'old-token', refreshToken: 'old-refresh' };
      vi.mocked(sendRequest).mockResolvedValue({});
      await fetchAPI('/test-endpoint');

      const [, , options] = vi.mocked(sendRequest).mock.calls[0];

      // Another request refreshes the token while this one is on its way
      mockUserState.account = { token: 'new-token', refreshToken: 'new-refresh' };

      await expect(options?.refreshAccessToken?.()).resolves.toEqual({
        token: 'new-token',
        refreshToken: 'new-refresh',
      });
      expect(fetch).not.toHaveBeenCalled();
    });

    it('should refresh when the token has not been refreshed since the request', async () => {
      const { fetchAPI } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      mockUserState.account = { token: 'old-token', refreshToken: 'old-refresh' };
      vi.mocked(sendRequest).mockResolvedValue({});
      vi.mocked(fetch).mockResolvedValue(
        Response.json({ access_token: 'new-token', refresh_token: 'new-refresh' }),
      );
      Object.assign(apiConfig, { tokenURL: 'https://api.github.com/oauth/token' });
      await fetchAPI('/test-endpoint');

      const [, , options] = vi.mocked(sendRequest).mock.calls[0];

      await expect(options?.refreshAccessToken?.()).resolves.toEqual({
        token: 'new-token',
        refreshToken: 'new-refresh',
      });
      expect(fetch).toHaveBeenCalledOnce();
      Object.assign(apiConfig, { tokenURL: '' });
    });
  });

  describe('fetchAPI', () => {
    beforeEach(() => {
      // Set up API config for tests
      Object.assign(apiConfig, {
        clientId: 'test-client-id',
        tokenURL: 'https://api.github.com/oauth/token',
        restBaseURL: 'https://api.github.com',
        graphqlBaseURL: 'https://api.github.com/graphql',
        authScheme: 'token',
      });
    });

    it('should be available as an export', async () => {
      const { fetchAPI } = await import('./api');

      expect(typeof fetchAPI).toBe('function');
    });

    it('should use REST base URL when isGraphQL is false', async () => {
      const { fetchAPI } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');
      const mockUser = { token: 'test-token', refreshToken: 'test-refresh-token' };

      mockUserState.account = mockUser;

      vi.mocked(sendRequest).mockResolvedValue({ success: true });

      await fetchAPI('/test-endpoint', { isGraphQL: false });

      expect(sendRequest).toHaveBeenCalledWith(
        'https://api.github.com/test-endpoint',
        {
          method: 'GET',
          headers: { Authorization: 'token test-token' },
          body: null,
        },
        {
          responseType: 'json',
          refreshAccessToken: expect.any(Function),
        },
      );
    });

    it('should use GraphQL base URL when isGraphQL is true', async () => {
      const { fetchAPI } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');
      const mockUser = { token: 'test-token', refreshToken: 'test-refresh-token' };

      mockUserState.account = mockUser;

      vi.mocked(sendRequest).mockResolvedValue({ success: true });

      await fetchAPI('/test-endpoint', { isGraphQL: true });

      expect(sendRequest).toHaveBeenCalledWith(
        'https://api.github.com/graphql/test-endpoint',
        {
          method: 'GET',
          headers: { Authorization: 'token test-token' },
          body: null,
        },
        {
          responseType: 'json',
          refreshAccessToken: expect.any(Function),
        },
      );
    });

    it('should default to REST base URL when isGraphQL is not specified', async () => {
      const { fetchAPI } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');
      const mockUser = { token: 'test-token', refreshToken: 'test-refresh-token' };

      mockUserState.account = mockUser;

      vi.mocked(sendRequest).mockResolvedValue({ success: true });

      await fetchAPI('/test-endpoint');

      expect(sendRequest).toHaveBeenCalledWith(
        'https://api.github.com/test-endpoint',
        {
          method: 'GET',
          headers: { Authorization: 'token test-token' },
          body: null,
        },
        {
          responseType: 'json',
          refreshAccessToken: expect.any(Function),
        },
      );
    });

    it('should combine isGraphQL with other options correctly', async () => {
      const { fetchAPI } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');
      const mockUser = { token: 'test-token', refreshToken: 'test-refresh-token' };

      mockUserState.account = mockUser;

      vi.mocked(sendRequest).mockResolvedValue({ success: true });

      const requestBody = { query: 'test query' };
      const customHeaders = { 'X-Custom-Header': 'custom-value' };

      await fetchAPI('/graphql', {
        method: 'POST',
        headers: customHeaders,
        body: requestBody,
        isGraphQL: true,
        responseType: 'text',
      });

      expect(sendRequest).toHaveBeenCalledWith(
        'https://api.github.com/graphql/graphql',
        {
          method: 'POST',
          headers: {
            'X-Custom-Header': 'custom-value',
            Authorization: 'token test-token',
          },
          body: requestBody,
        },
        {
          responseType: 'text',
          refreshAccessToken: expect.any(Function),
        },
      );
    });

    it('should use provided token and refreshToken over user store values', async () => {
      const { fetchAPI } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');
      const mockUser = { token: 'store-token', refreshToken: 'store-refresh-token' };

      mockUserState.account = mockUser;

      vi.mocked(sendRequest).mockResolvedValue({ success: true });

      await fetchAPI('/test-endpoint', {
        token: 'custom-token',
        refreshToken: 'custom-refresh-token',
        isGraphQL: true,
      });

      expect(sendRequest).toHaveBeenCalledWith(
        'https://api.github.com/graphql/test-endpoint',
        {
          method: 'GET',
          headers: { Authorization: 'token custom-token' },
          body: null,
        },
        {
          responseType: 'json',
          refreshAccessToken: expect.any(Function),
        },
      );
    });

    it('should not provide refreshAccessToken when no refresh token is available', async () => {
      const { fetchAPI } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');
      const mockUser = { token: 'test-token' }; // No refreshToken

      mockUserState.account = mockUser;

      vi.mocked(sendRequest).mockResolvedValue({ success: true });

      await fetchAPI('/test-endpoint', { isGraphQL: false });

      expect(sendRequest).toHaveBeenCalledWith(
        'https://api.github.com/test-endpoint',
        {
          method: 'GET',
          headers: { Authorization: 'token test-token' },
          body: null,
        },
        {
          responseType: 'json',
          refreshAccessToken: undefined,
        },
      );
    });

    it('should handle different auth schemes with isGraphQL option', async () => {
      const { fetchAPI } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      // Update config to use bearer auth scheme
      Object.assign(apiConfig, { authScheme: 'Bearer' });

      const mockUser = { token: 'test-token', refreshToken: 'test-refresh-token' };

      mockUserState.account = mockUser;

      vi.mocked(sendRequest).mockResolvedValue({ success: true });

      await fetchAPI('/test-endpoint', { isGraphQL: true });

      expect(sendRequest).toHaveBeenCalledWith(
        'https://api.github.com/graphql/test-endpoint',
        {
          method: 'GET',
          headers: { Authorization: 'Bearer test-token' },
          body: null,
        },
        {
          responseType: 'json',
          refreshAccessToken: expect.any(Function),
        },
      );
    });

    it('should handle undefined user in store', async () => {
      const { fetchAPI } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      // Mock user store to return undefined
      mockUserState.account = undefined;

      vi.mocked(sendRequest).mockResolvedValue({ success: true });

      await fetchAPI('/test-endpoint', {
        token: 'provided-token',
        refreshToken: 'provided-refresh-token',
      });

      expect(sendRequest).toHaveBeenCalledWith(
        'https://api.github.com/test-endpoint',
        {
          method: 'GET',
          headers: { Authorization: 'token provided-token' },
          body: null,
        },
        {
          responseType: 'json',
          refreshAccessToken: expect.any(Function),
        },
      );
    });

    it('should invoke refreshAccessToken callback when provided', async () => {
      const { fetchAPI } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      const mockUser = {
        token: 'test-token',
        refreshToken: 'test-refresh-token',
      };

      mockUserState.account = mockUser;
      vi.mocked(sendRequest).mockResolvedValue({ success: true });

      await fetchAPI('/test-endpoint', { refreshToken: 'provided-refresh-token' });

      const [, , options] = vi.mocked(sendRequest).mock.calls[0];

      expect(options).toHaveProperty('refreshAccessToken');
      expect(typeof options?.refreshAccessToken).toBe('function');
    });

    it('should handle undefined token and refreshToken from user and params', async () => {
      const { fetchAPI } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      mockUserState.account = null;
      vi.mocked(sendRequest).mockResolvedValue({ success: true });

      await fetchAPI('/test-endpoint', {});

      expect(sendRequest).toHaveBeenCalledWith(
        'https://api.github.com/test-endpoint',
        {
          method: 'GET',
          headers: { Authorization: 'token undefined' },
          body: null,
        },
        {
          responseType: 'json',
          refreshAccessToken: undefined,
        },
      );
    });

    it('should use provided token when user token is undefined', async () => {
      const { fetchAPI } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      mockUserState.account = null;
      vi.mocked(sendRequest).mockResolvedValue({ success: true });

      await fetchAPI('/test-endpoint', { token: 'provided-token' });

      expect(sendRequest).toHaveBeenCalledWith(
        'https://api.github.com/test-endpoint',
        {
          method: 'GET',
          headers: { Authorization: 'token provided-token' },
          body: null,
        },
        expect.anything(),
      );
    });

    it('should set correct responseType in sendRequest', async () => {
      const { fetchAPI } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      mockUserState.account = { token: 'test-token' };
      vi.mocked(sendRequest).mockResolvedValue(new Blob());

      await fetchAPI('/test-endpoint', { responseType: 'blob' });

      expect(sendRequest).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(Object),
        expect.objectContaining({ responseType: 'blob' }),
      );
    });

    it('should pass credentials: include to sendRequest when includeCredentials is true', async () => {
      const { fetchAPI } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      Object.assign(apiConfig, { includeCredentials: true });
      vi.mocked(sendRequest).mockResolvedValue({ success: true });

      await fetchAPI('/test-endpoint');

      expect(sendRequest).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ credentials: 'include' }),
        expect.any(Object),
      );

      Object.assign(apiConfig, { includeCredentials: false });
    });

    it('should not pass credentials to sendRequest when includeCredentials is false', async () => {
      const { fetchAPI } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      Object.assign(apiConfig, { includeCredentials: false });
      vi.mocked(sendRequest).mockResolvedValue({ success: true });

      await fetchAPI('/test-endpoint');

      expect(sendRequest).toHaveBeenCalledWith(
        expect.any(String),
        expect.not.objectContaining({ credentials: expect.anything() }),
        expect.any(Object),
      );
    });
  });

  describe('fetchGraphQL', () => {
    beforeEach(() => {
      // Set up API config for GraphQL tests
      Object.assign(apiConfig, {
        clientId: 'test-client-id',
        tokenURL: 'https://api.github.com/oauth/token',
        restBaseURL: 'https://api.github.com',
        graphqlBaseURL: 'https://api.github.com/graphql',
        authScheme: 'token',
      });
    });

    it('should be available as an export', async () => {
      const { fetchGraphQL } = await import('./api');

      expect(typeof fetchGraphQL).toBe('function');
    });

    it('normalizes query by removing line breaks and spaces', async () => {
      const { fetchGraphQL } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      mockUserState.account = { token: 'test-token' };
      vi.mocked(sendRequest).mockResolvedValue({ data: { test: 'result' } });

      const query = `query {
        repository(owner: "test") {
          name
        }
      }`;

      await fetchGraphQL(query);

      expect(sendRequest).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          body: expect.objectContaining({
            query: 'query { repository(owner: "test") { name } }',
          }),
        }),
        expect.anything(),
      );
    });

    it('applies common variables from graphqlVars when query includes them', async () => {
      const { fetchGraphQL } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      mockUserState.account = { token: 'test-token' };
      vi.mocked(sendRequest).mockResolvedValue({ data: { test: 'result' } });

      // Set up graphqlVars (these should be applied automatically)
      graphqlVars.owner = 'test-owner';
      graphqlVars.repo = 'test-repo';

      const query =
        'query($owner: String!, $repo: String!) { repository(owner: $owner, name: $repo) { name } }';

      await fetchGraphQL(query);

      expect(sendRequest).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          body: expect.objectContaining({
            variables: {
              owner: 'test-owner',
              repo: 'test-repo',
            },
          }),
        }),
        expect.anything(),
      );
    });

    it('allows passed variables to override graphqlVars', async () => {
      const { fetchGraphQL } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      mockUserState.account = { token: 'test-token' };
      vi.mocked(sendRequest).mockResolvedValue({ data: { test: 'result' } });

      // Set up graphqlVars
      graphqlVars.owner = 'default-owner';

      const query = 'query($owner: String!) { repository(owner: $owner) { name } }';
      const customVariables = { owner: 'custom-owner' };

      await fetchGraphQL(query, customVariables);

      expect(sendRequest).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          body: expect.objectContaining({
            variables: expect.objectContaining({
              owner: 'custom-owner',
            }),
          }),
        }),
        expect.anything(),
      );
    });

    it('only applies graphqlVars that are used in the query', async () => {
      const { fetchGraphQL } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      mockUserState.account = { token: 'test-token' };
      vi.mocked(sendRequest).mockResolvedValue({ data: { test: 'result' } });

      // Set up graphqlVars
      graphqlVars.owner = 'test-owner';
      graphqlVars.repo = 'test-repo';
      graphqlVars.branch = 'main';

      // Query only uses $owner, not $repo or $branch
      const query = 'query($owner: String!) { repository(owner: $owner) { name } }';

      await fetchGraphQL(query);

      expect(sendRequest).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          body: expect.objectContaining({
            variables: {
              owner: 'test-owner',
              // repo and branch should NOT be included
            },
          }),
        }),
        expect.anything(),
      );

      // Verify repo and branch are not in variables
      const { calls } = vi.mocked(sendRequest).mock;
      const lastCall = calls[calls.length - 1];

      if (lastCall?.[1]?.body && typeof lastCall[1].body === 'object') {
        expect(lastCall[1].body).not.toHaveProperty('variables.repo');
        expect(lastCall[1].body).not.toHaveProperty('variables.branch');
      }
    });

    it('extracts and returns data from the API response', async () => {
      const { fetchGraphQL } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');
      const mockData = { repository: { name: 'test-repo', owner: 'test-owner' } };

      mockUserState.account = { token: 'test-token' };
      vi.mocked(sendRequest).mockResolvedValue({ data: mockData });

      const query = 'query { repository { name owner } }';
      const result = await fetchGraphQL(query);

      expect(result).toEqual(mockData);
    });

    it('handles queries with no variables', async () => {
      const { fetchGraphQL } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      mockUserState.account = { token: 'test-token' };
      vi.mocked(sendRequest).mockResolvedValue({ data: { test: 'result' } });

      const query = 'query { viewer { login } }';

      await fetchGraphQL(query);

      expect(sendRequest).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          body: {
            query: 'query { viewer { login } }',
            variables: {},
          },
        }),
        expect.anything(),
      );
    });

    it('handles GraphQL query with whitespace and newlines', async () => {
      const { fetchGraphQL } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      mockUserState.account = { token: 'test-token' };
      vi.mocked(sendRequest).mockResolvedValue({ data: { result: 'test' } });

      const query = `
        query($fullPath: ID!) {
          project(fullPath: $fullPath) {
            repository {
              tree {
                blobs {
                  nodes {
                    path
                    sha
                  }
                }
              }
            }
          }
        }
      `;

      await fetchGraphQL(query, { fullPath: 'owner/repo' });

      /** @type {any} */
      const [, callArgs] = vi.mocked(sendRequest).mock.calls[0];
      const bodyObj = callArgs.body;

      expect(bodyObj.query).toMatch(/query\(\s*\$fullPath:\s*ID!\s*\)/);
      expect(bodyObj.query).not.toContain('\n');
    });

    it('applies graphqlVars only when variables are referenced in query', async () => {
      const { fetchGraphQL } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      mockUserState.account = { token: 'test-token' };
      vi.mocked(sendRequest).mockResolvedValue({ data: { test: 'result' } });

      // Mock graphqlVars with multiple variables
      graphqlVars.owner = 'default-owner';
      graphqlVars.repo = 'default-repo';
      graphqlVars.unused = 'should-not-be-included';

      const query =
        'query($owner: String!, $repo: String!) { repository(owner: $owner, repo: $repo) { name } }';

      await fetchGraphQL(query);

      /** @type {any} */
      const [, callArgs] = vi.mocked(sendRequest).mock.calls[0];
      const bodyObj = callArgs.body;

      expect(bodyObj.variables).toEqual({
        owner: 'default-owner',
        repo: 'default-repo',
      });
      expect(bodyObj.variables).not.toHaveProperty('unused');
    });

    it('prefers passed variables over graphqlVars', async () => {
      const { fetchGraphQL } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      mockUserState.account = { token: 'test-token' };
      vi.mocked(sendRequest).mockResolvedValue({ data: { test: 'result' } });

      graphqlVars.owner = 'default-owner';

      const query = 'query($owner: String!) { repository(owner: $owner) { name } }';
      const customVariables = { owner: 'custom-owner', extra: 'param' };

      await fetchGraphQL(query, customVariables);

      /** @type {any} */
      const [, callArgs] = vi.mocked(sendRequest).mock.calls[0];
      const bodyObj = callArgs.body;

      expect(bodyObj.variables.owner).toBe('custom-owner');
      expect(bodyObj.variables.extra).toBe('param');
    });

    it('returns data extracted from response', async () => {
      const { fetchGraphQL } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      const mockData = {
        project: {
          repository: {
            tree: {
              blobs: {
                nodes: [{ path: 'file.md', sha: 'abc123' }],
              },
            },
          },
        },
      };

      mockUserState.account = { token: 'test-token' };
      vi.mocked(sendRequest).mockResolvedValue({ data: mockData });

      const query = 'query { project { repository { tree { blobs { nodes { path sha } } } } } }';
      const result = await fetchGraphQL(query);

      expect(result).toEqual(mockData);
    });

    it('should not include refreshAccessToken when refreshToken is undefined', async () => {
      const { fetchAPI } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      mockUserState.account = { token: 'test-token' };
      vi.mocked(sendRequest).mockResolvedValue({ data: { result: 'test' } });

      await fetchAPI('/test', { method: 'GET' });

      expect(sendRequest).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(Object),
        expect.objectContaining({
          refreshAccessToken: undefined,
        }),
      );
    });

    it('should invoke refreshAccessToken callback when provided', async () => {
      const { fetchAPI } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      mockUserState.account = { token: 'test-token', refreshToken: 'refresh-token' };

      // Mock sendRequest to call the refreshAccessToken callback
      /** @type {any} */
      let refreshCallback;

      vi.mocked(sendRequest).mockImplementation((url, options, sendOptions) => {
        refreshCallback = sendOptions?.refreshAccessToken;
        return Promise.resolve({ data: { result: 'test' } });
      });

      // Mock the fetch function for token refresh
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({
          access_token: 'new-token',
          refresh_token: 'new-refresh-token',
        }),
      });

      await fetchAPI('/test', { method: 'GET', refreshToken: 'refresh-token' });

      // Verify the callback was created and can be called
      expect(refreshCallback).toBeDefined();

      // Call the refresh callback to trigger the refresh logic
      const result = await refreshCallback();

      expect(result).toEqual({
        token: 'new-token',
        refreshToken: 'new-refresh-token',
      });
    });

    it('handles empty graphqlVars', async () => {
      const { fetchGraphQL } = await import('./api');
      const { sendRequest } = await import('$lib/services/utils/networking');

      // Clear graphqlVars
      Object.keys(graphqlVars).forEach((key) => {
        delete graphqlVars[key];
      });

      mockUserState.account = { token: 'test-token' };
      vi.mocked(sendRequest).mockResolvedValue({ data: { test: 'result' } });

      const query = 'query { viewer { login } }';

      await fetchGraphQL(query);

      /** @type {any} */
      const [, callArgs] = vi.mocked(sendRequest).mock.calls[0];
      const bodyObj = callArgs.body;

      expect(bodyObj.variables).toEqual({});
    });
  });
});

describe('isRefreshedElsewhere', () => {
  const sent = { token: 'old-token', refreshToken: 'old-refresh' };

  it('should take tokens that both differ from the ones sent as refreshed', () => {
    expect(isRefreshedElsewhere({ token: 'new-token', refreshToken: 'new-refresh' }, sent)).toBe(
      true,
    );
  });

  it('should not take tokens of which only one differs as refreshed', () => {
    expect(isRefreshedElsewhere({ token: 'new-token', refreshToken: 'old-refresh' }, sent)).toBe(
      false,
    );
    expect(isRefreshedElsewhere({ token: 'old-token', refreshToken: 'new-refresh' }, sent)).toBe(
      false,
    );
  });

  it('should not take missing tokens, or ones without an access token, as refreshed', () => {
    expect(isRefreshedElsewhere(undefined, sent)).toBe(false);
    expect(isRefreshedElsewhere({ refreshToken: 'new-refresh' }, sent)).toBe(false);
  });
});
