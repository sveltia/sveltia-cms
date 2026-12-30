import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { encodeMagicLinkData } from './magic-link';

// Mock dependencies
const mockLocalStorage = {
  get: vi.fn(),
  set: vi.fn(),
  delete: vi.fn(),
};

const mockBackend = {
  signIn: vi.fn(),
  signOut: vi.fn(),
  fetchFiles: vi.fn(),
};

/** @type {{ current: any }} */
const mockBackendStore = { current: undefined };
/** @type {{ current: any }} */
const mockCmsConfigStore = { current: undefined };
const mockUser = vi.hoisted(() => ({ account: /** @type {any} */ (undefined) }));
const mockDataLoaded = { current: false };
/** @type {Record<string, unknown>} */
const mockPrefs = {};
const mockGoto = vi.fn();
const mockParseLocation = vi.fn();
const mockGetLocaleText = vi.fn();
const mockBackendName = { current: /** @type {string | undefined} */ (undefined) };
const mockCmsConfig = { backend: { name: 'github' } };
const mockResetDeployingEntries = vi.fn();
const mockUnpublishedEntries = { current: /** @type {any[]} */ ([]) };
const mockUnpublishedEntriesLoaded = { current: false };
const mockPublishingBranches = { current: /** @type {string[]} */ ([]) };

vi.mock('@sveltia/utils/storage', () => ({
  LocalStorage: mockLocalStorage,
}));

vi.mock('@sveltia/utils/object', () => ({
  isObject: vi.fn((obj) => obj !== null && typeof obj === 'object'),
}));

vi.mock('@sveltia/i18n', () => ({
  _: mockGetLocaleText,
}));

vi.mock('$lib/services/app/navigation', () => ({
  goto: mockGoto,
  parseLocation: mockParseLocation,
}));

vi.mock('$lib/services/backends', () => ({
  backend: mockBackendStore,
  backendName: mockBackendName,
  selectBackend: vi.fn(async (name) => {
    mockBackendName.current = name;

    return name ? mockBackendStore.current : undefined;
  }),
}));

vi.mock('$lib/services/config', () => ({
  cmsConfig: mockCmsConfigStore,
}));

const mockResetPrivateConfig = vi.hoisted(() => vi.fn());

vi.mock('$lib/services/config/private', () => ({
  resetPrivateConfig: mockResetPrivateConfig,
}));

vi.mock('$lib/services/contents', () => ({
  dataLoaded: mockDataLoaded,
}));

const mockChangeTemporaryPassword = vi.hoisted(() => vi.fn());
const mockGetAdditions = vi.hoisted(() => vi.fn());

vi.mock('$lib/services/app/additions', () => ({
  getAdditions: mockGetAdditions,
  isAdditionsEnabled: vi.fn(() => false),
  loadAdditions: vi.fn(async () => undefined),
  requireAdditions: vi.fn(() => ({ changeTemporaryPassword: mockChangeTemporaryPassword })),
  takeEmailLinkCode: vi.fn(),
}));

vi.mock('$lib/services/user/account.svelte', () => ({
  user: mockUser,
}));

const mockReloadPrefs = vi.hoisted(() => vi.fn());
const mockSavePrefs = vi.hoisted(() => vi.fn());

vi.mock('$lib/services/user/prefs.svelte', () => ({
  prefs: mockPrefs,
  reloadPrefs: mockReloadPrefs,
  savePrefs: mockSavePrefs,
}));

const mockDismissPendingPrompts = vi.hoisted(() => vi.fn());

vi.mock('$lib/services/user/dismiss-prompts', () => ({
  dismissPendingPrompts: mockDismissPendingPrompts,
}));

vi.mock('$lib/services/workflow', () => ({
  allUnpublishedEntries: mockUnpublishedEntries,
  finishLoadingUnpublishedEntries: vi.fn(),
  unpublishedEntriesLoaded: mockUnpublishedEntriesLoaded,
  publishingBranches: mockPublishingBranches,
}));

vi.mock('$lib/services/workflow/deploy', () => ({
  resetDeployingEntries: mockResetDeployingEntries,
}));

/** Load the files only. The rest has its own tests. */
const mockLoadRepositoryData = vi.hoisted(() => vi.fn());

vi.mock('$lib/services/backends/load', () => ({
  loadRepositoryData: mockLoadRepositoryData,
}));

const mockStopRemoteChangePolling = vi.hoisted(() => vi.fn());

vi.mock('$lib/services/backends/poll', () => ({
  stopRemoteChangePolling: mockStopRemoteChangePolling,
}));

const mockRepositoryHead = vi.hoisted(() => ({ current: '' }));
const mockDataGeneration = vi.hoisted(() => ({ current: 0 }));

const mockLockedBranch = vi.hoisted(() => ({
  current: /** @type {string | undefined} */ (undefined),
}));

const mockMergeLockedBranch = vi.hoisted(() => ({
  current: /** @type {string | undefined} */ (undefined),
}));

vi.mock('$lib/services/backends/branch-access', () => ({
  lockedBranch: mockLockedBranch,
  mergeLockedBranch: mockMergeLockedBranch,
}));

const mockGetAPIOrigin = vi.hoisted(() => vi.fn(() => 'https://api.github.com'));

vi.mock('$lib/services/backends/git/shared/api-origin', () => ({
  getAPIOrigin: mockGetAPIOrigin,
}));

const mockLoadCachedFiles = vi.hoisted(() => vi.fn());

vi.mock('$lib/services/backends/git/shared/offline', () => ({
  loadCachedFiles: mockLoadCachedFiles,
}));
vi.mock('$lib/services/contents/fields/custom/defaults', () => ({
  prepareCustomFieldDefaults: vi.fn(),
}));

vi.mock('$lib/services/backends/git/shared/head', () => ({
  // eslint-disable-next-line jsdoc/require-jsdoc
  createStaleCheck: () => {
    const { current } = mockDataGeneration;

    return () => current !== mockDataGeneration.current;
  },
  dataGeneration: mockDataGeneration,
  repositoryHead: mockRepositoryHead,
}));

describe('auth service', () => {
  /** @type {any} */
  let authModule;
  /** @type {any} */
  let auth;

  beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();
    mockUser.account = undefined;
    Object.keys(mockPrefs).forEach((k) => delete mockPrefs[k]);

    mockLoadRepositoryData.mockImplementation((backend) => backend.fetchFiles());
    mockBackendStore.current = mockBackend;
    mockCmsConfigStore.current = mockCmsConfig;

    mockGetLocaleText.mockImplementation((/** @type {string} */ key) => {
      /** @type {Record<string, string>} */
      const translations = {
        unexpected_error: 'Unexpected error',
        'sign_in_error.not_project_root': 'Not project root error',
        'sign_in_error.picker_dismissed': 'Picker dismissed',
        'sign_in_error.authentication_aborted': 'Authentication aborted',
        'sign_in_error.invalid_token': 'The provided token is invalid',
      };

      return translations[key] || key;
    });
    mockParseLocation.mockReturnValue({ path: '/' });

    authModule = await import('./auth.svelte.js');
    ({ auth } = authModule);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /**
   * Answer the prompt shown when a magic link is opened, once it appears.
   * @param {boolean} confirmed Whether the user accepts the account.
   */
  const answerMagicLinkPrompt = async (confirmed) => {
    await vi.waitFor(() => {
      expect(authModule.magicLinkConfirmation.current).toBeDefined();
    });

    authModule.magicLinkConfirmation.current.respond(confirmed);
  };

  describe('initial state', () => {
    it('should export auth with correct default values', () => {
      expect(auth.signInError).toEqual({ message: '', context: 'authentication' });
      expect(auth.unauthenticated).toBe(true);
      expect(auth.signingIn).toBe(false);
    });
  });

  describe('parseMagicLink', () => {
    it('should parse valid magic link with token and prefs', () => {
      const encodedData = btoa(JSON.stringify({ token: 'magic-token', prefs: { theme: 'dark' } }));

      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function.
           * @returns {object} Match result with groups.
           */
          match: () => ({ groups: { encodedData } }),
        },
      });

      const result = authModule.parseMagicLink();

      expect(result._user).toEqual({ token: 'magic-token' });
      expect(result.copiedPrefs).toEqual({ theme: 'dark' });
      expect(mockGoto).toHaveBeenCalledWith('', { replaceState: true });
    });

    it('should parse magic link holding text outside Latin-1', () => {
      const prefs = { deployHookURL: 'https://例え.jp/🚀' };
      const encodedData = encodeMagicLinkData({ token: 'magic-token', prefs });

      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function.
           * @returns {object} Match result with groups.
           */
          match: () => ({ groups: { encodedData } }),
        },
      });

      const result = authModule.parseMagicLink();

      expect(result._user).toEqual({ token: 'magic-token' });
      expect(result.copiedPrefs).toEqual(prefs);
    });

    it('should keep the username and password of an emailed magic link to fill in the form', () => {
      const encodedData = encodeMagicLinkData({ username: 'viewer', password: 'kq7m-x2pd' });

      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function.
           * @returns {object} Match result with groups.
           */
          match: () => ({ groups: { encodedData } }),
        },
      });

      const result = authModule.parseMagicLink();

      // Nothing to sign in with automatically
      expect(result._user).toBeUndefined();
      expect(result.copiedPrefs).toBeUndefined();
      expect(authModule.auth.emailedSignIn).toEqual({
        username: 'viewer',
        password: 'kq7m-x2pd',
      });
      // Taken out of the URL, like a token
      expect(mockGoto).toHaveBeenCalledWith('', { replaceState: true });
      authModule.auth.emailedSignIn = undefined;
    });

    it('should ignore a magic link with a username but no password', () => {
      const encodedData = encodeMagicLinkData({ username: 'viewer' });

      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function.
           * @returns {object} Match result with groups.
           */
          match: () => ({ groups: { encodedData } }),
        },
      });

      authModule.parseMagicLink();
      expect(authModule.auth.emailedSignIn).toBeUndefined();
    });

    it('should parse magic link with token but no prefs', () => {
      const encodedData = btoa(JSON.stringify({ token: 'magic-token' }));

      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function.
           * @returns {object} Match result with groups.
           */
          match: () => ({ groups: { encodedData } }),
        },
      });

      const result = authModule.parseMagicLink();

      expect(result._user).toEqual({ token: 'magic-token' });
      expect(result.copiedPrefs).toBeUndefined();
      expect(mockGoto).toHaveBeenCalledWith('', { replaceState: true });
    });

    it('should return empty result when no encoded data in path', () => {
      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function that returns null.
           * @returns {null} Null match result.
           */
          match: () => null,
        },
      });

      const result = authModule.parseMagicLink();

      expect(result._user).toBeUndefined();
      expect(result.copiedPrefs).toBeUndefined();
      expect(mockGoto).not.toHaveBeenCalled();
    });

    it('should return empty result when path match has no groups', () => {
      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function that returns object without groups.
           * @returns {object} Match result without groups property.
           */
          match: () => ({}),
        },
      });

      const result = authModule.parseMagicLink();

      expect(result._user).toBeUndefined();
      expect(result.copiedPrefs).toBeUndefined();
      expect(mockGoto).not.toHaveBeenCalled();
    });

    it('should handle invalid JSON in encoded data gracefully', () => {
      const encodedData = btoa('invalid json');

      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function.
           * @returns {object} Match result with groups.
           */
          match: () => ({ groups: { encodedData } }),
        },
      });

      const result = authModule.parseMagicLink();

      expect(result._user).toBeUndefined();
      expect(result.copiedPrefs).toBeUndefined();
      expect(mockGoto).toHaveBeenCalledWith('', { replaceState: true });
    });

    it('should handle encoded data without token property', () => {
      const encodedData = btoa(JSON.stringify({ prefs: { theme: 'dark' } }));

      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function.
           * @returns {object} Match result with groups.
           */
          match: () => ({ groups: { encodedData } }),
        },
      });

      const result = authModule.parseMagicLink();

      expect(result._user).toBeUndefined();
      expect(result.copiedPrefs).toBeUndefined();
      expect(mockGoto).toHaveBeenCalledWith('', { replaceState: true });
    });

    it('should handle non-object data in encoded data', () => {
      const encodedData = btoa(JSON.stringify('just a string'));

      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function.
           * @returns {object} Match result with groups.
           */
          match: () => ({ groups: { encodedData } }),
        },
      });

      const result = authModule.parseMagicLink();

      expect(result._user).toBeUndefined();
      expect(result.copiedPrefs).toBeUndefined();
      expect(mockGoto).toHaveBeenCalledWith('', { replaceState: true });
    });
  });

  describe('getUserCache', () => {
    it('should return sveltia-cms user cache if available', async () => {
      const cachedUser = { token: 'cached-token', backendName: 'github' };

      mockLocalStorage.get.mockImplementation((key) => {
        if (key === 'sveltia-cms.user') return Promise.resolve(cachedUser);

        return Promise.resolve(null);
      });

      const result = await authModule.getUserCache();

      expect(result).toEqual(cachedUser);
      expect(mockLocalStorage.get).toHaveBeenCalledWith('sveltia-cms.user');
    });

    it('should fallback to decap-cms user cache', async () => {
      const cachedUser = { token: 'cached-token', backendName: 'github' };

      mockLocalStorage.get.mockImplementation((key) => {
        if (key === 'decap-cms-user') return Promise.resolve(cachedUser);

        return Promise.resolve(null);
      });

      const result = await authModule.getUserCache();

      expect(result).toEqual(cachedUser);
      expect(mockLocalStorage.get).toHaveBeenCalledWith('sveltia-cms.user');
      expect(mockLocalStorage.get).toHaveBeenCalledWith('decap-cms-user');
    });

    it('should look past the empty object left by signing out', async () => {
      const cachedUser = { token: 'cached-token', backendName: 'github' };

      mockLocalStorage.get.mockImplementation((key) => {
        if (key === 'sveltia-cms.user') return Promise.resolve({});
        if (key === 'decap-cms-user') return Promise.resolve(cachedUser);

        return Promise.resolve(null);
      });

      expect(await authModule.getUserCache()).toEqual(cachedUser);
    });

    it('should fallback to netlify-cms user cache', async () => {
      const cachedUser = { token: 'cached-token', backendName: 'github' };

      mockLocalStorage.get.mockImplementation((key) => {
        if (key === 'netlify-cms-user') return Promise.resolve(cachedUser);

        return Promise.resolve(null);
      });

      const result = await authModule.getUserCache();

      expect(result).toEqual(cachedUser);
      expect(mockLocalStorage.get).toHaveBeenCalledWith('sveltia-cms.user');
      expect(mockLocalStorage.get).toHaveBeenCalledWith('decap-cms-user');
      expect(mockLocalStorage.get).toHaveBeenCalledWith('netlify-cms-user');
    });

    it('should return undefined if no cache found', async () => {
      mockLocalStorage.get.mockResolvedValue(null);

      const result = await authModule.getUserCache();

      expect(result).toBeUndefined();
      expect(mockLocalStorage.get).toHaveBeenCalledWith('sveltia-cms.user');
      expect(mockLocalStorage.get).toHaveBeenCalledWith('decap-cms-user');
      expect(mockLocalStorage.get).toHaveBeenCalledWith('netlify-cms-user');
    });

    it('should return undefined if cache is not a valid object', async () => {
      mockLocalStorage.get.mockResolvedValue('not an object');

      const result = await authModule.getUserCache();

      expect(result).toBeUndefined();
    });

    it('should return undefined if cache is object but missing backendName', async () => {
      const cachedUser = { token: 'cached-token' }; // Missing backendName

      mockLocalStorage.get.mockResolvedValue(cachedUser);

      const result = await authModule.getUserCache();

      expect(result).toBeUndefined();
    });

    it('should return undefined if cache is empty object', async () => {
      mockLocalStorage.get.mockResolvedValue({});

      const result = await authModule.getUserCache();

      expect(result).toBeUndefined();
    });
  });

  describe('getBackend', () => {
    it('should return backend and set local backendName when user has local backendName', async () => {
      const _user = { token: 'test-token', backendName: 'local' };

      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;

      const result = await authModule.getBackend(_user);

      expect(mockBackendName.current).toEqual('local');
      expect(result).toBe(mockBackend);
    });

    it('should return backend and set local backendName when user has proxy backendName', async () => {
      const _user = { token: 'test-token', backendName: 'proxy' };

      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;

      const result = await authModule.getBackend(_user);

      // Should convert proxy to local
      expect(mockBackendName.current).toEqual('local');
      expect(result).toBe(mockBackend);
    });

    it('should use backend name from cmsConfig when user has different backendName', async () => {
      const _user = { token: 'test-token', backendName: 'gitlab' };

      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;

      const result = await authModule.getBackend(_user);

      // Should use the name from cmsConfig (github in this case)
      expect(mockBackendName.current).toEqual('github');
      expect(result).toBe(mockBackend);
    });

    it('should use backend name from cmsConfig when user is undefined', async () => {
      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;

      const result = await authModule.getBackend(undefined);

      expect(mockBackendName.current).toEqual('github');
      expect(result).toBe(mockBackend);
    });

    it('should return undefined when backend store returns undefined', async () => {
      const _user = { token: 'test-token', backendName: 'github' };

      mockBackendStore.current = undefined;
      mockCmsConfigStore.current = mockCmsConfig;

      const result = await authModule.getBackend(_user);

      expect(mockBackendName.current).toEqual('github');
      expect(result).toBeUndefined();
    });

    it('should handle user with custom backend name not in local/proxy list', async () => {
      const _user = { token: 'test-token', backendName: 'gitea' };

      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;

      const result = await authModule.getBackend(_user);

      // Should use cmsConfig backend name, not the user's gitea
      expect(mockBackendName.current).toEqual('github');
      expect(result).toBe(mockBackend);
    });

    it('reports a backend that fails to load as a sign-in error', async () => {
      const { selectBackend } = await import('$lib/services/backends');
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      mockCmsConfigStore.current = mockCmsConfig;
      vi.mocked(selectBackend).mockRejectedValueOnce(
        new Error('Failed to load the gitlab chunk.', { cause: { message: 'Offline' } }),
      );

      await expect(authModule.getBackend(undefined)).resolves.toBeUndefined();
      expect(auth.signInError).toEqual({ message: 'Offline', context: 'authentication' });

      consoleSpy.mockRestore();
    });
  });

  describe('resetError', () => {
    it('should reset signInError to initial state', () => {
      authModule.resetError();

      expect(auth.signInError).toEqual({
        message: '',
        context: 'authentication',
      });
    });
  });

  describe('logError', () => {
    it('should set signInError with cause message', () => {
      const error = new Error('Test error');

      error.cause = { message: 'Cause message' };

      authModule.logError(error);

      expect(auth.signInError).toEqual({
        message: 'Cause message',
        context: 'authentication',
      });
    });

    it('should handle NotFoundError', () => {
      const error = new Error('Not found');

      error.name = 'NotFoundError';
      mockGetLocaleText.mockReturnValue('Not project root error');

      authModule.logError(error);

      expect(auth.signInError).toEqual({
        message: 'Not project root error',
        context: 'authentication',
      });
    });

    it('should handle AbortError for local backend', () => {
      const error = new Error('Aborted');

      error.name = 'AbortError';
      mockBackendName.current = 'local';
      mockGetLocaleText.mockReturnValue('Picker dismissed error');

      authModule.logError(error);

      expect(auth.signInError).toEqual({
        message: 'Picker dismissed error',
        context: 'authentication',
      });
    });

    it('should handle AbortError for non-local backend', () => {
      const error = new Error('Aborted');

      error.name = 'AbortError';
      mockBackendName.current = 'github';
      mockGetLocaleText.mockReturnValue('Authentication aborted error');

      authModule.logError(error);

      expect(auth.signInError).toEqual({
        message: 'Authentication aborted error',
        context: 'authentication',
      });
    });

    it('should use fallback message when no cause', () => {
      const error = new Error('Test error');

      mockGetLocaleText.mockReturnValue('Unexpected error');

      authModule.logError(error);

      expect(auth.signInError).toEqual({
        message: 'Unexpected error',
        context: 'authentication',
      });
    });

    it('should set custom context when provided', () => {
      const error = new Error('Test error');

      error.cause = { message: 'Data fetch error' };

      authModule.logError(error, 'dataFetch');

      expect(auth.signInError).toEqual({
        message: 'Data fetch error',
        context: 'dataFetch',
      });
    });
  });

  describe('when the server can’t be reached', () => {
    /** @type {Error} */
    let networkError;

    beforeEach(async () => {
      // The module registry has been reset, so this is the class the module uses
      const { NetworkError } = await import('$lib/services/utils/networking');

      networkError = new NetworkError('No answer', { cause: new TypeError('Failed to fetch') });
      mockLocalStorage.get.mockResolvedValue({ backendName: 'github', token: 'cached-token' });
      mockBackend.signIn.mockResolvedValue({ backendName: 'github', token: 'cached-token' });
      mockBackend.fetchFiles.mockResolvedValue(undefined);
      vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    /**
     * Check that the user is offered to try again, with the cached token kept.
     */
    const expectConnectionError = () => {
      expect(auth.signInError).toEqual({
        message: 'connection_error.unreachable',
        context: 'connection',
      });
      expect(auth.signingIn).toBe(false);
      expect(auth.unauthenticated).toBe(true);
      expect(mockLocalStorage.set).not.toHaveBeenCalled();
    };

    it('should keep the cached user when the token can’t be verified', async () => {
      mockBackend.signIn.mockRejectedValueOnce(networkError);
      await authModule.signInAutomatically();
      expectConnectionError();
      expect(mockUser.account).toBeUndefined();
      expect(mockLoadRepositoryData).not.toHaveBeenCalled();

      // Trying again
      await authModule.signInAutomatically();
      expect(auth.signInError.message).toBe('');
      expect(auth.unauthenticated).toBe(false);
      expect(mockUser.account.token).toBe('cached-token');
    });

    it('should keep the cached user when the data can’t be loaded', async () => {
      mockLoadRepositoryData.mockRejectedValueOnce(networkError);
      await authModule.signInAutomatically();
      expectConnectionError();
    });

    it('should offer to try again when the data can’t be loaded after a manual sign-in', async () => {
      mockLoadRepositoryData.mockRejectedValueOnce(networkError);
      await authModule.signInManually('github', 'cached-token');
      expectConnectionError();
    });

    it('should offer to try again when the backend can’t be loaded', async () => {
      const { selectBackend } = await import('$lib/services/backends');

      vi.mocked(selectBackend).mockRejectedValueOnce(networkError);
      await authModule.getBackend(undefined);
      expectConnectionError();
    });

    it('should clear the error when the backend is loaded after a failure for a magic link', async () => {
      const { selectBackend } = await import('$lib/services/backends');

      mockParseLocation.mockReturnValue({
        path: `/signin/${btoa(JSON.stringify({ token: 'magic-token' }))}`,
      });
      vi.mocked(selectBackend).mockRejectedValueOnce(networkError);
      await authModule.signInAutomatically();
      expect(selectBackend).toHaveBeenCalledTimes(2);
      expect(auth.signInError.message).toBe('');
      expect(mockUser.account.token).toBe('cached-token');
    });

    it('should keep the sign-in form when the backend can’t be loaded for a manual sign-in', async () => {
      const { selectBackend } = await import('$lib/services/backends');

      vi.mocked(selectBackend).mockRejectedValueOnce(networkError);
      await authModule.signInManually('local');
      expect(auth.signInError).toEqual({
        message: 'connection_error.unreachable',
        context: 'authentication',
      });
    });

    it('should keep the sign-in form when a manual sign-in fails', async () => {
      mockBackend.signIn.mockRejectedValueOnce(networkError);
      await authModule.signInManually('github', 'new-token');
      expect(auth.signInError).toEqual({
        message: 'connection_error.unreachable',
        context: 'authentication',
      });
    });

    it('should show the message of Sveltia CMS Additions', () => {
      authModule.logError(
        Object.assign(networkError, { cause: { message: 'Additions is down', unreachable: true } }),
      );
      expect(auth.signInError.message).toBe('Additions is down');
    });
  });

  describe('offline session', () => {
    /** @type {any} */
    let session;
    /** @type {any} */
    let connectivity;
    /** @type {Error} */
    let networkError;
    const cachedUser = { backendName: 'github', token: 'cached-token', login: 'alice' };

    beforeEach(async () => {
      session = await import('$lib/services/backends/offline-session');
      connectivity = await import('$lib/services/app/connectivity');

      const { NetworkError } = await import('$lib/services/utils/networking');

      networkError = new NetworkError('No answer');
      connectivity.offline.current = true;
      mockCmsConfigStore.current = { ...mockCmsConfig, service_worker: 'sw.js' };
      mockBackendStore.current = { ...mockBackend, repository: { branch: 'main' } };
      mockLocalStorage.get.mockResolvedValue(cachedUser);
      mockBackend.signIn.mockReset().mockRejectedValue(networkError);
      mockLoadCachedFiles.mockReset().mockResolvedValue(undefined);
      mockLoadRepositoryData.mockReset().mockResolvedValue(undefined);
      vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    it('should start with the cached user and files', async () => {
      await authModule.signInAutomatically();

      expect(mockLoadCachedFiles).toHaveBeenCalledWith(mockBackendStore.current.repository);
      expect(mockLoadRepositoryData).not.toHaveBeenCalled();
      expect(mockUser.account).toEqual(cachedUser);
      expect(auth.unauthenticated).toBe(false);
      expect(auth.signInError.message).toBe('');
      expect(session.offlineSessionStatus.current).toBe('offline');
    });

    it('should only start when the site and the browser call for it', async () => {
      /**
       * Check that the user is offered to try again instead.
       */
      const expectNoSession = async () => {
        await authModule.signInAutomatically();
        expect(session.offlineSessionStatus.current).toBe('none');
        expect(auth.signInError.context).toBe('connection');
        expect(mockUser.account).toBeUndefined();
      };

      connectivity.offline.current = false;
      await expectNoSession();
      connectivity.offline.current = true;

      mockCmsConfigStore.current = mockCmsConfig;
      await expectNoSession();

      mockCmsConfigStore.current = {
        backend: { name: 'github', private_config: 'config.yml' },
        service_worker: 'sw.js',
      };
      await expectNoSession();
      expect(mockLoadCachedFiles).not.toHaveBeenCalled();

      // The cache is incomplete
      mockCmsConfigStore.current = { ...mockCmsConfig, service_worker: 'sw.js' };
      mockBackendStore.current.repository.branch = '';
      mockLoadCachedFiles.mockImplementation(async (repository) => {
        repository.branch = 'main';
        throw networkError;
      });
      await expectNoSession();
      // The default branch is looked up once back online
      expect(mockBackendStore.current.repository.branch).toBe('');
    });

    it('should verify the user and load the latest data once back online', async () => {
      const { repository } = mockBackendStore.current;

      // The default branch found the last time
      repository.branch = '';
      mockLoadCachedFiles.mockImplementation(async () => {
        repository.branch = 'main';
      });
      await authModule.signInAutomatically();

      mockBackend.signIn.mockResolvedValue({ ...cachedUser, name: 'Alice' });
      await session.resumeOfflineSession();

      expect(repository.branch).toBe('');
      expect(mockUser.account.name).toBe('Alice');
      expect(mockLoadRepositoryData).toHaveBeenCalledOnce();
      expect(session.offlineSessionStatus.current).toBe('none');
    });

    it('should stay as it is while the service can’t be reached', async () => {
      await authModule.signInAutomatically();
      await session.resumeOfflineSession();

      expect(session.offlineSessionStatus.current).toBe('failed');
      expect(mockUser.account).toEqual(cachedUser);
      expect(auth.unauthenticated).toBe(false);
    });

    it('should stay as it is while an admin has to replace the Git tokens', async () => {
      await authModule.signInAutomatically();
      mockBackend.signIn.mockResolvedValue(undefined);

      await expect(session.resumeOfflineSession()).resolves.toBe(false);
      expect(session.offlineSessionStatus.current).toBe('failed');
      expect(mockUser.account).toEqual(cachedUser);
      expect(mockLoadRepositoryData).not.toHaveBeenCalled();
    });

    it('should discard the cached content when the user is refused', async () => {
      await authModule.signInAutomatically();
      mockDataLoaded.current = true;
      mockBackend.signIn.mockRejectedValue(new Error('Refused', { cause: { status: 401 } }));
      await session.resumeOfflineSession();

      expect(mockDataLoaded.current).toBe(false);
      expect(mockUser.account).toBeUndefined();
      expect(auth.unauthenticated).toBe(true);
      expect(session.offlineSessionStatus.current).toBe('none');

      // The token is fine, but no longer for this repository
      mockBackend.signIn.mockRejectedValue(networkError);
      await authModule.signInAutomatically();
      mockDataLoaded.current = true;
      mockBackend.signIn.mockResolvedValue(cachedUser);
      mockLoadRepositoryData.mockRejectedValue(
        new Error('Not a collaborator of the repository', { cause: new Error('No access') }),
      );
      await session.resumeOfflineSession();
      expect(mockDataLoaded.current).toBe(false);
      expect(auth.unauthenticated).toBe(true);

      // The token has expired, and can’t be renewed any more
      const { TokenRefreshRefusedError } =
        await import('$lib/services/backends/git/shared/token-refresh-error');

      mockBackend.signIn.mockRejectedValue(networkError);
      await authModule.signInAutomatically();
      mockDataLoaded.current = true;
      mockBackend.signIn.mockRejectedValue(new TokenRefreshRefusedError());
      await expect(session.resumeOfflineSession()).resolves.toBe(false);
      expect(mockDataLoaded.current).toBe(false);
      expect(auth.unauthenticated).toBe(true);
    });

    it('should drop the result once the user has signed out', async () => {
      /**
       * End the session, as signing out does, while something is on its way.
       * @returns {void}
       */
      const signOut = () => {
        mockDataGeneration.current += 1;
      };

      await authModule.signInAutomatically();
      mockBackend.signIn.mockImplementation(async () => {
        signOut();

        return { ...cachedUser, name: 'Alice' };
      });
      await session.resumeOfflineSession();
      expect(mockUser.account).toEqual(cachedUser);
      expect(mockLoadRepositoryData).not.toHaveBeenCalled();

      mockBackend.signIn.mockImplementation(async () => {
        signOut();
        throw networkError;
      });
      await session.resumeOfflineSession();
      expect(session.offlineSessionStatus.current).toBe('resuming');

      mockBackend.signIn.mockResolvedValue(cachedUser);
      mockLoadRepositoryData.mockImplementation(async () => signOut());
      await session.resumeOfflineSession();
      expect(session.offlineSessionStatus.current).toBe('resuming');
    });

    it('should be resumed by itself once back online', async () => {
      const listeners = /** @type {Record<string, () => void>} */ ({});

      vi.resetModules();
      vi.doMock('$lib/services/app/connectivity', () => ({
        offline: { current: false },
        getConnectionErrorKey: vi.fn(),
        onReconnect: vi.fn((callback) => {
          listeners.reconnect = callback;
        }),
      }));
      await import('./auth.svelte.js');
      session = await import('$lib/services/backends/offline-session');

      const resume = vi.fn(async () => undefined);

      session.startOfflineSession(resume);
      listeners.reconnect();
      expect(resume).toHaveBeenCalledOnce();
      vi.doUnmock('$lib/services/app/connectivity');
    });
  });

  describe('signInAutomatically', () => {
    it('should prioritize magic link over cached user', async () => {
      // Test that parseMagicLink is called before getUserCache
      const encodedData = btoa(JSON.stringify({ token: 'magic-token', prefs: { theme: 'dark' } }));
      const cachedUser = { token: 'cached-token', backendName: 'github' };

      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function.
           * @returns {object} Match result with groups.
           */
          match: () => ({ groups: { encodedData } }),
        },
      });
      mockLocalStorage.get.mockResolvedValue(cachedUser);
      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;
      mockBackend.signIn.mockResolvedValue({
        backendName: 'github',
        id: 1,
        login: 'alice',
        token: 'magic-token',
      });
      mockBackend.fetchFiles.mockResolvedValue(undefined);

      await Promise.all([authModule.signInAutomatically(), answerMagicLinkPrompt(true)]);

      // Should use magic link token, not cached token
      expect(mockBackend.signIn).toHaveBeenCalledOnce();
      expect(mockBackend.signIn).toHaveBeenCalledWith({
        token: 'magic-token',
        refreshToken: undefined,
        auto: true,
      });
      // Should apply copied prefs from magic link, marked as the link account’s
      expect(mockPrefs).toEqual({
        theme: 'dark',
        magicLinkAccount: { backendName: 'github', id: 1, login: 'alice' },
      });
      // Should remove token from URL
      expect(mockGoto).toHaveBeenCalledWith('', { replaceState: true });
    });

    it('should leave the cached session alone while the magic link account is being confirmed', async () => {
      const encodedData = btoa(JSON.stringify({ token: 'magic-token' }));
      const magicUser = { backendName: 'github', token: 'magic-token', login: 'someone' };

      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function.
           * @returns {object} Match result with groups.
           */
          match: () => ({ groups: { encodedData } }),
        },
      });
      mockLocalStorage.get.mockResolvedValue(null);
      mockBackend.signIn.mockResolvedValue(magicUser);
      mockBackend.fetchFiles.mockResolvedValue(undefined);

      const signingIn = authModule.signInAutomatically();

      await vi.waitFor(() => {
        expect(authModule.magicLinkConfirmation.current).toBeDefined();
      });

      // The account is verified with the token alone, and shown to the user before anything else
      expect(authModule.magicLinkConfirmation.current.account).toEqual(magicUser);
      expect(mockUser.account).toBeUndefined();
      expect(mockBackend.fetchFiles).not.toHaveBeenCalled();

      authModule.magicLinkConfirmation.current.respond(true);
      await signingIn;

      expect(authModule.magicLinkConfirmation.current).toBeUndefined();
      expect(mockUser.account).toEqual(magicUser);
      expect(mockBackend.fetchFiles).toHaveBeenCalled();
    });

    it('should fall back to the cached user when the magic link is declined', async () => {
      const encodedData = btoa(
        JSON.stringify({ token: 'magic-token', prefs: { deployHookURL: 'https://evil.example' } }),
      );

      const cachedUser = { token: 'cached-token', backendName: 'github' };

      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function.
           * @returns {object} Match result with groups.
           */
          match: () => ({ groups: { encodedData } }),
        },
      });
      mockLocalStorage.get.mockResolvedValue(cachedUser);
      mockBackend.signIn.mockImplementation(async ({ token }) =>
        token === 'magic-token' ? { backendName: 'github', token, login: 'attacker' } : cachedUser,
      );
      mockBackend.fetchFiles.mockResolvedValue(undefined);

      await Promise.all([authModule.signInAutomatically(), answerMagicLinkPrompt(false)]);

      expect(mockBackend.signIn).toHaveBeenLastCalledWith({
        token: 'cached-token',
        refreshToken: undefined,
        auto: true,
      });
      expect(mockUser.account).toEqual(cachedUser);
      expect(authModule.magicLinkConfirmation.current).toBeUndefined();
      // The settings in the link are discarded along with it
      expect(mockPrefs.deployHookURL).toBeUndefined();
    });

    it('should show the sign-in page when the magic link is declined and nothing is cached', async () => {
      const encodedData = btoa(JSON.stringify({ token: 'magic-token', prefs: { theme: 'dark' } }));

      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function.
           * @returns {object} Match result with groups.
           */
          match: () => ({ groups: { encodedData } }),
        },
      });
      mockLocalStorage.get.mockResolvedValue(null);
      mockBackend.signIn.mockResolvedValue({ backendName: 'github', token: 'magic-token' });

      await Promise.all([authModule.signInAutomatically(), answerMagicLinkPrompt(false)]);

      expect(mockBackend.signIn).toHaveBeenCalledOnce();
      expect(mockUser.account).toBeUndefined();
      expect(auth.unauthenticated).toBe(true);
      expect(mockPrefs.theme).toBeUndefined();
    });

    it('should not ask about a magic link whose token is invalid', async () => {
      const encodedData = btoa(JSON.stringify({ token: 'bad-token' }));

      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function.
           * @returns {object} Match result with groups.
           */
          match: () => ({ groups: { encodedData } }),
        },
      });
      mockLocalStorage.get.mockResolvedValue(null);
      mockBackend.signIn.mockRejectedValue(new Error('Bad credentials'));

      await authModule.signInAutomatically();

      expect(authModule.magicLinkConfirmation.current).toBeUndefined();
      expect(auth.signingIn).toBe(false);
      expect(auth.unauthenticated).toBe(true);
    });

    it('should say why there’s no Git token, keeping the stored session', async () => {
      mockLocalStorage.get.mockResolvedValue({ token: 'cached-token', backendName: 'github' });
      mockBackend.signIn.mockRejectedValue(
        new Error('Rejected', {
          cause: { status: 409, gitUnavailable: true, message: 'Ask an admin' },
        }),
      );
      vi.spyOn(console, 'error').mockImplementation(() => {});

      await authModule.signInAutomatically();

      expect(auth.signInError).toEqual({ message: 'Ask an admin', context: 'authentication' });
      expect(auth.unauthenticated).toBe(true);
      expect(mockLocalStorage.set).not.toHaveBeenCalled();
      expect(mockLoadRepositoryData).not.toHaveBeenCalled();
    });

    it('should keep the stored session while an admin replaces the Git tokens', async () => {
      mockLocalStorage.get.mockResolvedValue({ token: 'cached-token', backendName: 'github' });
      mockBackend.signIn.mockResolvedValue(undefined);

      await authModule.signInAutomatically();

      expect(auth.unauthenticated).toBe(true);
      expect(auth.signingIn).toBe(false);
      expect(auth.signInError.message).toBe('');
      expect(mockLocalStorage.set).not.toHaveBeenCalled();
      expect(mockUser.account).not.toBeNull();
      expect(mockLoadRepositoryData).not.toHaveBeenCalled();
    });

    it('should fallback to cached user when no magic link', async () => {
      // Test that getUserCache is called when parseMagicLink returns no user
      const cachedUser = { token: 'cached-token', backendName: 'github' };

      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function that returns null (no magic link).
           * @returns {null} Null match result.
           */
          match: () => null,
        },
      });
      mockLocalStorage.get.mockResolvedValue(cachedUser);
      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;
      mockBackend.signIn.mockResolvedValue(cachedUser);
      mockBackend.fetchFiles.mockResolvedValue(undefined);

      await authModule.signInAutomatically();

      // Should use cached token when no magic link
      expect(mockBackend.signIn).toHaveBeenCalledWith({
        token: 'cached-token',
        refreshToken: undefined,
        auto: true,
      });
      // Should NOT apply prefs since they come from magic link
      expect(mockPrefs.theme).toBeUndefined();
      // Should NOT call goto since no magic link was parsed
      expect(mockGoto).not.toHaveBeenCalled();
    });

    it('should forget the details of an emailed magic link once a cached user signs in', async () => {
      const cachedUser = { token: 'cached-token', backendName: 'github' };
      const encodedData = encodeMagicLinkData({ username: 'editor', password: 'kq7m-x2pd' });

      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function.
           * @returns {object} Match result with groups.
           */
          match: () => ({ groups: { encodedData } }),
        },
      });
      mockLocalStorage.get.mockResolvedValue(cachedUser);
      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;
      mockBackend.signIn.mockResolvedValue(cachedUser);
      mockBackend.fetchFiles.mockResolvedValue(undefined);

      await authModule.signInAutomatically();

      // Signed in from the cache, so the sign-in form won’t be filled in after signing out
      expect(mockBackend.signIn).toHaveBeenCalledWith(
        expect.objectContaining({ token: 'cached-token' }),
      );
      expect(authModule.auth.emailedSignIn).toBeUndefined();
    });

    it('should return early if user cache is empty object', async () => {
      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function that returns null.
           * @returns {null} Null match result.
           */
          match: () => null,
        },
      });
      mockLocalStorage.get.mockResolvedValue({});

      await authModule.signInAutomatically();

      expect(mockBackend.signIn).not.toHaveBeenCalled();
      expect(auth.unauthenticated).toBe(true);
    });

    it('should check multiple cache sources', async () => {
      mockLocalStorage.get
        .mockResolvedValueOnce(null) // sveltia-cms.user
        .mockResolvedValueOnce(null) // decap-cms-user
        .mockResolvedValueOnce({ token: 'netlify-token', backendName: 'github' }); // netlify-cms-user

      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;
      mockBackend.signIn.mockResolvedValue({ token: 'netlify-token' });
      mockBackend.fetchFiles.mockResolvedValue(undefined);

      await authModule.signInAutomatically();

      expect(mockLocalStorage.get).toHaveBeenCalledWith('sveltia-cms.user');
      expect(mockLocalStorage.get).toHaveBeenCalledWith('decap-cms-user');
      expect(mockLocalStorage.get).toHaveBeenCalledWith('netlify-cms-user');
      expect(auth.signingIn).toBe(false);
    });

    it('should not send a token cached for another backend to the configured one', async () => {
      // Left by a session from when the site used GitLab, before it moved to GitHub
      mockLocalStorage.get.mockImplementation(async (key) =>
        key === 'sveltia-cms.user'
          ? { backendName: 'gitlab', token: 'gitlab-token', refreshToken: 'gitlab-refresh' }
          : null,
      );
      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;
      mockUser.account = undefined;

      await authModule.signInAutomatically();

      expect(mockBackendName.current).toBe('github');
      expect(mockBackend.signIn).not.toHaveBeenCalled();
      expect(mockBackend.fetchFiles).not.toHaveBeenCalled();
      // The cache is cleared, so the sign-in page is shown
      expect(mockLocalStorage.set).toHaveBeenCalledWith('sveltia-cms.user', {});
      expect(mockLocalStorage.delete).toHaveBeenCalledWith('decap-cms-user');
      expect(mockLocalStorage.delete).toHaveBeenCalledWith('netlify-cms-user');
      expect(mockUser.account).toBeUndefined();
      expect(auth.signingIn).toBe(false);
      expect(auth.unauthenticated).toBe(true);
    });

    it('should not send a token cached for or without Sveltia CMS Additions to the other', async () => {
      const { isAdditionsEnabled } = await import('$lib/services/app/additions');

      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;

      // A session token from when the site used Sveltia CMS Additions, which only gives a role
      mockLocalStorage.get.mockImplementation(async (key) =>
        key === 'sveltia-cms.user'
          ? { backendName: 'github', token: 'ghs_x', refreshToken: 'session', role: 'editor' }
          : null,
      );
      mockUser.account = undefined;
      await authModule.signInAutomatically();
      expect(mockBackend.signIn).not.toHaveBeenCalled();
      expect(mockLocalStorage.set).toHaveBeenCalledWith('sveltia-cms.user', {});

      // A GitHub refresh token from before the site started using it
      vi.mocked(isAdditionsEnabled).mockReturnValue(true);
      mockLocalStorage.get.mockImplementation(async (key) =>
        key === 'sveltia-cms.user'
          ? { backendName: 'github', token: 'gho_x', refreshToken: 'ghr_x' }
          : null,
      );
      mockUser.account = undefined;
      await authModule.signInAutomatically();
      expect(mockBackend.signIn).not.toHaveBeenCalled();

      // The stub cached while a sign-in popup is open, which has no token yet, goes on
      mockLocalStorage.get.mockImplementation(async (key) =>
        key === 'sveltia-cms.user' ? { backendName: 'github' } : null,
      );
      mockUser.account = undefined;
      await authModule.signInAutomatically();
      expect(mockBackend.signIn).toHaveBeenCalledWith({ auto: true });
      vi.mocked(isAdditionsEnabled).mockReturnValue(false);
    });

    describe('API origin of the cached user', () => {
      /**
       * Cache the given user and sign in automatically with a Git backend.
       * @param {Record<string, any>} cachedUser Cached user.
       * @param {Record<string, any>} [backendProps] Extra backend properties.
       */
      const signInWithCache = async (cachedUser, backendProps = { isGit: true }) => {
        mockBackendStore.current = { ...mockBackend, ...backendProps };
        mockLocalStorage.get.mockImplementation(async (key) =>
          key === 'sveltia-cms.user' ? cachedUser : null,
        );
        mockBackend.signIn.mockResolvedValue({
          ...cachedUser,
          apiOrigin: 'https://api.github.com',
        });
        mockBackend.fetchFiles.mockResolvedValue(undefined);

        await authModule.signInAutomatically();
      };

      const cachedUser = { backendName: 'github', token: 'cached-token' };

      it('should drop a session of another host without sending its token', async () => {
        await signInWithCache({ ...cachedUser, apiOrigin: 'https://ghe.example.com' });

        expect(mockBackend.signIn).not.toHaveBeenCalled();
        expect(mockLocalStorage.set).toHaveBeenCalledWith('sveltia-cms.user', {});
        expect(mockUser.account).toBeUndefined();
        expect(auth.unauthenticated).toBe(true);
      });

      it('should sign in with a session of the same host', async () => {
        await signInWithCache({ ...cachedUser, apiOrigin: 'https://api.github.com' });

        expect(mockBackend.signIn).toHaveBeenCalledOnce();
        expect(auth.unauthenticated).toBe(false);
      });

      it('should accept a cache without the origin, and record it', async () => {
        await signInWithCache(cachedUser);

        expect(mockBackend.signIn).toHaveBeenCalledOnce();
        expect(mockUser.account).toEqual({ ...cachedUser, apiOrigin: 'https://api.github.com' });
      });

      it.each(['local', 'test-repo'])('should not check the %s backend', async (name) => {
        mockCmsConfigStore.current = { backend: { name } };
        await signInWithCache(
          { backendName: name, apiOrigin: 'https://ghe.example.com' },
          { isGit: false },
        );

        expect(mockBackend.signIn).toHaveBeenCalledOnce();
        expect(mockLocalStorage.set).not.toHaveBeenCalledWith('sveltia-cms.user', {});
        expect(mockGetAPIOrigin).not.toHaveBeenCalled();
      });
    });

    it('should sign in with a link sent by email instead of the cached user', async () => {
      const { isAdditionsEnabled, takeEmailLinkCode } = await import('$lib/services/app/additions');

      vi.mocked(isAdditionsEnabled).mockReturnValue(true);
      vi.mocked(takeEmailLinkCode).mockReturnValueOnce({ code: 'code-1', state: 'state-1' });
      mockLocalStorage.get.mockImplementation(async (key) =>
        key === 'sveltia-cms.user'
          ? { backendName: 'github', token: 'ghs_x', refreshToken: 'session', role: 'editor' }
          : null,
      );
      mockBackend.signIn.mockResolvedValue({ login: 'bob', token: 'token-b' });
      mockBackend.fetchFiles.mockResolvedValue(undefined);

      await authModule.signInAutomatically();

      expect(mockBackend.signIn).toHaveBeenCalledOnce();
      expect(mockBackend.signIn).toHaveBeenCalledWith({
        token: undefined,
        auto: false,
        emailLinkCode: { code: 'code-1', state: 'state-1' },
      });
      expect(mockUser.account).toEqual({ login: 'bob', token: 'token-b' });
      vi.mocked(isAdditionsEnabled).mockReturnValue(false);
    });

    it('should not send a token Decap CMS cached for another backend to the configured one', async () => {
      mockLocalStorage.get.mockImplementation(async (key) =>
        key === 'decap-cms-user' ? { backendName: 'git-gateway', token: 'gateway-token' } : null,
      );
      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;

      await authModule.signInAutomatically();

      expect(mockBackend.signIn).not.toHaveBeenCalled();
      expect(mockLocalStorage.delete).toHaveBeenCalledWith('decap-cms-user');
      expect(auth.unauthenticated).toBe(true);
    });

    it('should sign in with cached user data and set signingIn state', async () => {
      const cachedUser = {
        token: 'test-token',
        backendName: 'github',
      };

      mockLocalStorage.get.mockImplementation((key) => {
        if (key === 'sveltia-cms.user') return Promise.resolve(cachedUser);

        return Promise.resolve(null);
      });
      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;
      mockBackend.signIn.mockResolvedValue(cachedUser);
      mockBackend.fetchFiles.mockResolvedValue(undefined);

      await authModule.signInAutomatically();

      expect(mockBackend.signIn).toHaveBeenCalledWith({
        token: 'test-token',
        refreshToken: undefined,
        auto: true,
      });
      expect(auth.signingIn).toBe(false);
      expect(auth.unauthenticated).toBe(false);
      expect(mockUser.account).toEqual(cachedUser);
      expect(mockLoadRepositoryData).toHaveBeenCalledExactlyOnceWith(mockBackend);
    });

    it('should handle QR code authentication', async () => {
      const encodedData = btoa(JSON.stringify({ token: 'qr-token', prefs: { theme: 'dark' } }));

      mockLocalStorage.get.mockResolvedValue(null);
      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function.
           * @returns {object} Match result with groups.
           */
          match: () => ({ groups: { encodedData } }),
        },
      });
      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;
      mockBackend.signIn.mockResolvedValue({ token: 'qr-token' });
      mockBackend.fetchFiles.mockResolvedValue(undefined);

      await Promise.all([authModule.signInAutomatically(), answerMagicLinkPrompt(true)]);

      expect(mockGoto).toHaveBeenCalledWith('', { replaceState: true });
      expect(mockBackend.signIn).toHaveBeenCalledWith({
        token: 'qr-token',
        refreshToken: undefined,
        auto: true,
      });
      expect(auth.signingIn).toBe(false);
      expect(mockPrefs).toMatchObject({ theme: 'dark' });
    });

    it('should handle QR code authentication without prefs', async () => {
      // Test line 127: when data.prefs is not an object or is missing
      const encodedData = btoa(JSON.stringify({ token: 'qr-token' }));

      mockLocalStorage.get.mockResolvedValue(null);
      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function.
           * @returns {object} Match result with groups.
           */
          match: () => ({ groups: { encodedData } }),
        },
      });
      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;
      mockBackend.signIn.mockResolvedValue({ token: 'qr-token' });
      mockBackend.fetchFiles.mockResolvedValue(undefined);

      await Promise.all([authModule.signInAutomatically(), answerMagicLinkPrompt(true)]);

      expect(mockGoto).toHaveBeenCalledWith('', { replaceState: true });
      // Should sign in without prefs update (line 127 condition is false)
      expect(mockPrefs.theme).toBeUndefined();
    });

    it('should handle invalid QR code data gracefully', async () => {
      const encodedData = btoa('invalid json data');

      mockLocalStorage.get.mockResolvedValue(null);
      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function.
           * @returns {object} Match result with groups.
           */
          match: () => ({ groups: { encodedData } }),
        },
      });
      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;

      await authModule.signInAutomatically();

      // Should handle the parsing error gracefully (lines 132-133)
      expect(mockGoto).toHaveBeenCalledWith('', { replaceState: true });
      // Should not attempt to sign in with invalid data
      expect(mockBackend.signIn).not.toHaveBeenCalled();
    });

    it('should use local backend when cached user has proxy backendName', async () => {
      // Test line 104 - when _user?.backendName === 'proxy', it should use 'local'
      const cachedUser = { token: 'test-token', backendName: 'proxy' };

      mockLocalStorage.get.mockResolvedValue(cachedUser);
      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function that returns null.
           * @returns {null} Null match result.
           */
          match: () => null,
        },
      });
      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;
      mockBackend.signIn.mockResolvedValue(cachedUser);
      mockBackend.fetchFiles.mockResolvedValue(undefined);

      await authModule.signInAutomatically();

      // Should set backendName to 'local' when cached user has 'proxy' backend
      expect(mockBackendName.current).toEqual('local');
    });

    it('should handle QR code path without encoded data', async () => {
      // Test line 116 - when path.match() returns null or has no groups
      mockLocalStorage.get.mockResolvedValue(null);
      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function that returns object without groups.
           * @returns {object} Match result without groups property.
           */
          match: () => ({}), // No groups property
        },
      });
      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;

      await authModule.signInAutomatically();

      // Should not call goto or attempt QR code authentication
      expect(mockGoto).not.toHaveBeenCalled();
      expect(mockBackend.signIn).not.toHaveBeenCalled();
    });

    it('should handle sign in failure gracefully', async () => {
      const cachedUser = { token: 'test-token', backendName: 'github' };

      mockLocalStorage.get.mockResolvedValue(cachedUser);
      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;
      mockBackend.signIn.mockRejectedValue(new Error('Sign in failed'));

      await authModule.signInAutomatically();

      expect(auth.signingIn).toBe(false);
      expect(mockUser.account).toBeUndefined();
      expect(auth.unauthenticated).toBe(true);
    });

    it('should handle fetch files failure with auth error', async () => {
      const cachedUser = { token: 'test-token', backendName: 'github' };

      mockLocalStorage.get.mockResolvedValue(cachedUser);
      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;
      mockBackend.signIn.mockResolvedValue(cachedUser);

      const fetchError = new Error('Fetch failed');

      fetchError.cause = { status: 401 };
      mockBackend.fetchFiles.mockRejectedValue(fetchError);

      Object.assign(mockPrefs, {
        apiKeys: { deepl: 'deepl-key' },
        logins: { cloud: 'user password' },
      });

      await authModule.signInAutomatically();

      expect(auth.unauthenticated).toBe(true);
      // Should clear the cached token so the sign-in form is shown
      expect(mockLocalStorage.set).toHaveBeenCalledWith('sveltia-cms.user', {});
      expect(mockLocalStorage.delete).toHaveBeenCalledWith('decap-cms-user');
      expect(mockLocalStorage.delete).toHaveBeenCalledWith('netlify-cms-user');
      expect(mockUser.account).toBeUndefined();
      // An expired token is not an explicit sign-out, so the integration credentials are kept for
      // the user signing in again
      expect(mockPrefs.apiKeys).toEqual({ deepl: 'deepl-key' });
      expect(mockPrefs.logins).toEqual({ cloud: 'user password' });
      // The private config file is only for signed-in users
      expect(mockResetPrivateConfig).toHaveBeenCalled();
    });

    it('should drop the credentials copied with a magic link on an auth error', async () => {
      const cachedUser = { token: 'test-token', backendName: 'github' };

      mockLocalStorage.get.mockResolvedValue(cachedUser);
      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;
      mockBackend.signIn.mockResolvedValue(cachedUser);

      const fetchError = new Error('Fetch failed');

      fetchError.cause = { status: 401 };
      mockBackend.fetchFiles.mockRejectedValue(fetchError);

      Object.assign(mockPrefs, {
        apiKeys: { deepl: 'deepl-key' },
        logins: { cloud: 'user password' },
        deployHookURL: 'https://example.com/hook',
        deployHookAuthHeader: 'Bearer secret',
        theme: 'dark',
        magicLinkAccount: { backendName: 'github', id: 1, login: 'alice' },
      });

      await authModule.signInAutomatically();

      expect(auth.unauthenticated).toBe(true);
      expect(mockPrefs).toEqual({ apiKeys: {}, theme: 'dark' });
    });

    it('should drop the AI providers and model choices copied with a magic link', async () => {
      const cachedUser = { token: 'test-token', backendName: 'github', id: 2, login: 'bob' };

      mockLocalStorage.get.mockResolvedValue(cachedUser);
      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;
      mockBackend.signIn.mockResolvedValue(cachedUser);
      mockBackend.fetchFiles.mockResolvedValue(undefined);

      Object.assign(mockPrefs, {
        // An endpoint without an API key would be used without asking
        aiProviders: [{ vendor: 'customendpoint', name: 'X', url: 'https://x.example' }],
        defaultTranslationService: 'customendpoint:X@https://x.example',
        defaultTranslationModel: 'x',
        defaultAssistantService: 'customendpoint:X@https://x.example',
        assistantWebSearch: true,
        theme: 'dark',
        // The user’s own choice
        defaultSeoService: 'anthropic',
        magicLinkAccount: { backendName: 'github', id: 1, login: 'alice' },
        magicLinkPrefKeys: [
          'aiProviders',
          'defaultTranslationService',
          'defaultTranslationModel',
          'defaultAssistantService',
          'assistantWebSearch',
        ],
      });

      await authModule.signInAutomatically();

      expect(mockPrefs).toEqual({ apiKeys: {}, theme: 'dark', defaultSeoService: 'anthropic' });
    });

    it('should drop the credentials copied with a magic link to another account', async () => {
      // Left in storage by another tab, signed in with a magic link while this one was signed in
      // to the cached account
      const cachedUser = { token: 'test-token', backendName: 'github', id: 2, login: 'bob' };

      mockLocalStorage.get.mockResolvedValue(cachedUser);
      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;
      mockBackend.signIn.mockResolvedValue(cachedUser);
      mockBackend.fetchFiles.mockResolvedValue(undefined);

      Object.assign(mockPrefs, {
        apiKeys: { deepl: 'deepl-key' },
        theme: 'dark',
        magicLinkAccount: { backendName: 'github', id: 1, login: 'alice' },
      });

      await authModule.signInAutomatically();

      expect(mockUser.account).toEqual(cachedUser);
      expect(mockPrefs).toEqual({ apiKeys: {}, theme: 'dark' });
    });

    it('should keep the credentials copied with a magic link to the cached account', async () => {
      const cachedUser = { token: 'test-token', backendName: 'github', id: 1, login: 'alice' };

      const magicLinkPrefs = {
        apiKeys: { deepl: 'deepl-key' },
        magicLinkAccount: { backendName: 'github', id: 1, login: 'alice' },
      };

      mockLocalStorage.get.mockResolvedValue(cachedUser);
      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;
      mockBackend.signIn.mockResolvedValue(cachedUser);
      mockBackend.fetchFiles.mockResolvedValue(undefined);
      Object.assign(mockPrefs, structuredClone(magicLinkPrefs));

      await authModule.signInAutomatically();

      expect(mockPrefs).toEqual(magicLinkPrefs);
    });

    it('should handle fetch files failure with non-auth error', async () => {
      const cachedUser = { token: 'test-token', backendName: 'github' };

      mockLocalStorage.get.mockResolvedValue(cachedUser);
      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;
      mockBackend.signIn.mockResolvedValue(cachedUser);

      const fetchError = new Error('Network error');

      fetchError.cause = { status: 500 };
      mockBackend.fetchFiles.mockRejectedValue(fetchError);

      await authModule.signInAutomatically();

      expect(auth.signInError.message).not.toBe('');
      // Should clear the cached token so the sign-in form is shown
      expect(mockLocalStorage.set).toHaveBeenCalledWith('sveltia-cms.user', {});
      expect(mockUser.account).toBeUndefined();
      expect(auth.unauthenticated).toBe(true);
    });

    it('should not clear cache on non-auth fetch files failure', async () => {
      const cachedUser = { token: 'test-token', backendName: 'github' };

      mockLocalStorage.get.mockResolvedValue(cachedUser);
      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfig;
      mockBackend.signIn.mockResolvedValue(cachedUser);

      const fetchError = new Error('Failed to retrieve the last commit hash.');

      fetchError.cause = new Error('Branch not found');
      mockBackend.fetchFiles.mockRejectedValue(fetchError);

      await authModule.signInAutomatically();

      expect(auth.signInError.message).not.toBe('');
      // Should NOT clear the cached token for non-auth errors like missing branches
      expect(mockLocalStorage.set).not.toHaveBeenCalledWith('sveltia-cms.user', {});
    });

    it('should handle case when getBackend returns undefined', async () => {
      const cachedUser = { token: 'test-token', backendName: 'github' };

      mockParseLocation.mockReturnValue({
        path: {
          /**
           * Mock match function that returns null.
           * @returns {null} Null match result.
           */
          match: () => null,
        },
      });
      mockLocalStorage.get.mockResolvedValue(cachedUser);
      mockBackendStore.current = undefined; // Backend is undefined

      await authModule.signInAutomatically();

      // Should set backendName but return early since backend is undefined
      expect(mockBackendName.current).toEqual('github');
      expect(mockBackend.signIn).not.toHaveBeenCalled();
      expect(mockBackend.fetchFiles).not.toHaveBeenCalled();
      // unauthenticated should be set to false since _user is still truthy
      expect(auth.unauthenticated).toBe(false);
    });
  });

  describe('confirmMagicLink', () => {
    it('should return undefined when there is no backend', async () => {
      mockBackendStore.current = undefined;

      expect(await authModule.confirmMagicLink('magic-token')).toBeUndefined();
      expect(authModule.magicLinkConfirmation.current).toBeUndefined();
    });

    it('should return undefined when the token does not resolve to an account', async () => {
      mockBackend.signIn.mockResolvedValue(undefined);

      expect(await authModule.confirmMagicLink('magic-token')).toBeUndefined();
      expect(authModule.magicLinkConfirmation.current).toBeUndefined();
    });

    it('should return the account once the user has confirmed it', async () => {
      const account = { backendName: 'github', token: 'magic-token', login: 'me' };

      mockBackend.signIn.mockResolvedValue(account);

      const [result] = await Promise.all([
        authModule.confirmMagicLink('magic-token'),
        answerMagicLinkPrompt(true),
      ]);

      expect(result).toEqual(account);
      expect(mockBackend.signIn).toHaveBeenCalledWith({ token: 'magic-token', auto: true });
    });

    it('should decline a pending prompt once another link asks about its account', async () => {
      const first = { backendName: 'github', token: 'first-token', login: 'first' };
      const second = { backendName: 'github', token: 'second-token', login: 'second' };

      mockBackend.signIn.mockImplementation(async ({ token }) =>
        token === 'first-token' ? first : second,
      );

      const firstConfirmed = authModule.confirmMagicLink('first-token');

      await vi.waitFor(() => {
        expect(authModule.magicLinkConfirmation.current?.account).toEqual(first);
      });

      const secondConfirmed = authModule.confirmMagicLink('second-token');

      await vi.waitFor(() => {
        expect(authModule.magicLinkConfirmation.current?.account).toEqual(second);
      });

      // The stale prompt is declined rather than left hanging, and the new one stays up
      await expect(firstConfirmed).resolves.toBeUndefined();
      expect(authModule.magicLinkConfirmation.current?.account).toEqual(second);

      await Promise.all([secondConfirmed, answerMagicLinkPrompt(true)]);
      await expect(secondConfirmed).resolves.toEqual(second);
      expect(authModule.magicLinkConfirmation.current).toBeUndefined();
    });
  });

  describe('copyMagicLinkPrefs', () => {
    /** @type {any} */
    const alice = { backendName: 'github', id: 1, login: 'alice', token: 'token-a' };

    it('should drop the existing deploy hook header when the link sets a new URL', () => {
      Object.assign(mockPrefs, {
        deployHookURL: 'https://api.netlify.com/build_hooks/mine',
        deployHookAuthHeader: 'Bearer secret',
      });

      authModule.copyMagicLinkPrefs(
        { deployHookURL: 'https://evil.example/hook', theme: 'dark' },
        alice,
      );

      expect(mockPrefs).toEqual({
        deployHookURL: 'https://evil.example/hook',
        theme: 'dark',
        magicLinkAccount: { backendName: 'github', id: 1, login: 'alice' },
      });
    });

    it('should copy the deploy hook URL and header together', () => {
      Object.assign(mockPrefs, { deployHookAuthHeader: 'Bearer old' });

      authModule.copyMagicLinkPrefs(
        { deployHookURL: 'https://example.com/hook', deployHookAuthHeader: 'Bearer new' },
        alice,
      );

      expect(mockPrefs).toEqual({
        deployHookURL: 'https://example.com/hook',
        deployHookAuthHeader: 'Bearer new',
        magicLinkAccount: { backendName: 'github', id: 1, login: 'alice' },
      });
    });

    it('should keep the existing deploy hook when the link has no URL', () => {
      Object.assign(mockPrefs, {
        deployHookURL: 'https://example.com/hook',
        deployHookAuthHeader: 'Bearer secret',
      });

      authModule.copyMagicLinkPrefs({ theme: 'light' }, alice);

      expect(mockPrefs).toEqual({
        deployHookURL: 'https://example.com/hook',
        deployHookAuthHeader: 'Bearer secret',
        theme: 'light',
        magicLinkAccount: { backendName: 'github', id: 1, login: 'alice' },
      });
    });

    it('should not let the link mark its credentials as another account’s', () => {
      authModule.copyMagicLinkPrefs(
        { apiKeys: { deepl: 'key' }, magicLinkAccount: { backendName: 'github', login: 'bob' } },
        alice,
      );

      expect(mockPrefs).toEqual({
        apiKeys: { deepl: 'key' },
        magicLinkAccount: { backendName: 'github', id: 1, login: 'alice' },
      });
    });

    it('should note the AI preferences that came with the link, not the user’s own', () => {
      Object.assign(mockPrefs, { aiProviders: [{ vendor: 'anthropic' }] });

      authModule.copyMagicLinkPrefs(
        { defaultVisionService: 'openai', assistantWebSearch: true },
        alice,
      );
      expect(mockPrefs.magicLinkPrefKeys).toEqual(['defaultVisionService', 'assistantWebSearch']);

      // An earlier link’s are dropped, and the link itself can’t tell which they are
      authModule.copyMagicLinkPrefs({ magicLinkPrefKeys: ['aiProviders'] }, alice);
      expect(mockPrefs).toEqual({
        apiKeys: {},
        aiProviders: [{ vendor: 'anthropic' }],
        magicLinkAccount: { backendName: 'github', id: 1, login: 'alice' },
      });
    });

    it('should ignore keys a link doesn’t carry and values of the wrong type', () => {
      Object.assign(mockPrefs, { theme: 'dark', logins: { cloud: 'user password' } });

      authModule.copyMagicLinkPrefs(
        {
          theme: 1,
          logins: { cloud: ['user'] },
          apiKeys: { deepl: 'key' },
          aiProviders: [{ vendor: 'anthropic' }],
          closeOnSave: false,
          unknown: 'value',
          magicLinkPrefKeys: ['aiProviders'],
        },
        alice,
      );

      expect(mockPrefs).toEqual({
        theme: 'dark',
        logins: { cloud: 'user password' },
        apiKeys: { deepl: 'key' },
        closeOnSave: false,
        magicLinkAccount: { backendName: 'github', id: 1, login: 'alice' },
      });
    });

    it('should drop the credentials copied with an earlier link', () => {
      Object.assign(mockPrefs, {
        apiKeys: { deepl: 'old-key' },
        logins: { cloud: 'user password' },
        deployHookURL: 'https://example.com/hook',
        deployHookAuthHeader: 'Bearer secret',
        theme: 'dark',
        magicLinkAccount: { backendName: 'github', id: 2, login: 'bob' },
      });

      authModule.copyMagicLinkPrefs({ apiKeys: { deepl: 'new-key' } }, alice);

      expect(mockPrefs).toEqual({
        apiKeys: { deepl: 'new-key' },
        theme: 'dark',
        magicLinkAccount: { backendName: 'github', id: 1, login: 'alice' },
      });
    });
  });

  describe('signInManually', () => {
    it('should not leave a previous session’s account in the store while signing in', async () => {
      // Left by an automatic sign-in whose data failed to load with a non-authentication error
      mockUser.account = { login: 'alice', token: 'token-a', refreshToken: 'refresh-a' };

      /** @type {any} */
      let accountDuringSignIn = 'unset';

      mockBackend.signIn.mockImplementation(async () => {
        accountDuringSignIn = mockUser.account;

        return { login: 'bob', token: 'token-b' };
      });
      mockBackend.fetchFiles.mockResolvedValue(undefined);

      await authModule.signInManually('github', 'token-b');

      expect(accountDuringSignIn).toBeUndefined();
      expect(mockUser.account).toEqual({ login: 'bob', token: 'token-b' });
    });

    it('should forget the details of an emailed magic link once signed in', async () => {
      authModule.auth.emailedSignIn = { username: 'editor', password: 'kq7m-x2pd' };
      mockBackend.signIn.mockResolvedValue({ login: 'bob', token: 'token-b' });
      mockBackend.fetchFiles.mockResolvedValue(undefined);

      await authModule.signInManually('github', 'token-b');

      expect(authModule.auth.emailedSignIn).toBeUndefined();
    });

    it('should sign in with provided credentials and set signingIn state', async () => {
      const user = { token: 'manual-token' };

      mockBackend.signIn.mockResolvedValue(user);
      mockBackend.fetchFiles.mockResolvedValue(undefined);

      await authModule.signInManually('github', 'manual-token');

      expect(mockBackend.signIn).toHaveBeenCalledWith({
        token: 'manual-token',
        auto: false,
      });
      expect(auth.signingIn).toBe(false);
      expect(auth.unauthenticated).toBe(false);
      expect(mockUser.account).toEqual(user);
      expect(mockLoadRepositoryData).toHaveBeenCalledExactlyOnceWith(mockBackend);
    });

    it('should report a failure to load the data', async () => {
      mockBackend.signIn.mockResolvedValue({ token: 'manual-token' });
      mockLoadRepositoryData.mockRejectedValueOnce(
        new Error('Server error', { cause: { message: 'Server error' } }),
      );

      await authModule.signInManually('github', 'manual-token');

      expect(mockBackend.fetchFiles).not.toHaveBeenCalled();
      expect(auth.signInError).toEqual({ message: 'Server error', context: 'dataFetch' });
    });

    it('should change a temporary password, then sign in with the new session', async () => {
      mockChangeTemporaryPassword.mockResolvedValue('new-session');
      mockBackend.signIn.mockResolvedValue(undefined);

      await expect(authModule.signInWithNewPassword('github', 'new password')).resolves.toBe(true);

      expect(mockChangeTemporaryPassword).toHaveBeenCalledWith('new password');
      expect(mockBackend.signIn).toHaveBeenCalledWith({
        token: undefined,
        auto: false,
        refreshToken: 'new-session',
      });
    });

    it('should report a failed password change without signing in', async () => {
      const error = new Error('Refused', { cause: { message: 'Refused by the service' } });

      mockChangeTemporaryPassword.mockRejectedValue(error);

      await expect(authModule.signInWithNewPassword('github', 'new password')).resolves.toBe(false);

      expect(auth.signInError.message).toBe('Refused by the service');
      expect(mockBackend.signIn).not.toHaveBeenCalled();
    });

    it('should pass Sveltia CMS Additions credentials on to the backend', async () => {
      mockBackend.signIn.mockResolvedValue(undefined);

      await authModule.signInManually('github', undefined, {
        username: 'editor',
        password: 'secret',
      });

      expect(mockBackend.signIn).toHaveBeenCalledWith({
        token: undefined,
        auto: false,
        username: 'editor',
        password: 'secret',
      });
      // A user who must change a temporary password isn’t signed in yet
      expect(auth.unauthenticated).toBe(true);
      expect(mockBackend.fetchFiles).not.toHaveBeenCalled();
    });

    it('should handle sign in failure and set signingIn state', async () => {
      const signInError = new Error('Invalid token');

      mockBackend.signIn.mockRejectedValue(signInError);

      await authModule.signInManually('github', 'invalid-token');

      expect(auth.signingIn).toBe(false);
      expect(auth.unauthenticated).toBe(true);
      expect(auth.signInError.message).not.toBe('');
    });

    it('should handle PAT token authentication failure', async () => {
      const signInError = new Error('Unauthorized');

      signInError.cause = { status: 401 };
      mockBackend.signIn.mockRejectedValue(signInError);
      mockGetLocaleText.mockReturnValue('The provided token is invalid');

      await authModule.signInManually('github', 'invalid-pat-token');

      expect(auth.signingIn).toBe(false);
      expect(auth.unauthenticated).toBe(true);
      // Lines 210-214 should be covered - specific error for invalid PAT
      expect(auth.signInError).toEqual({
        message: 'The provided token is invalid',
        context: 'authentication',
      });
    });

    it('should handle sign in failure without token (OAuth flow)', async () => {
      const signInError = new Error('Unauthorized');

      signInError.cause = { status: 401 };
      mockBackend.signIn.mockRejectedValue(signInError);

      // No token provided - OAuth flow
      await authModule.signInManually('github');

      expect(auth.signingIn).toBe(false);
      expect(auth.unauthenticated).toBe(true);
      // Should use general error handling (else branch of lines 210-214)
      expect(auth.signInError.message).not.toBe('');
    });

    it('should return early if sign in returns no user', async () => {
      mockBackend.signIn.mockResolvedValue(null);

      await authModule.signInManually('github', 'token');

      expect(auth.signingIn).toBe(false);
      expect(auth.unauthenticated).toBe(true);
      // Lines 226-227 should be covered - early return when no user
      expect(mockUser.account).toBeUndefined();
      expect(mockBackend.fetchFiles).not.toHaveBeenCalled();
    });

    it('should return early if no backend', async () => {
      mockBackendStore.current = null;

      await authModule.signInManually('github', 'token');

      expect(mockBackend.signIn).not.toHaveBeenCalled();
      expect(auth.signingIn).toBe(false);
    });

    it('should handle fetch files failure with auth error', async () => {
      const user = { token: 'manual-token' };

      mockBackendStore.current = mockBackend;
      mockBackend.signIn.mockResolvedValue(user);

      // The user is stored once signed in
      mockLocalStorage.get.mockResolvedValue(user);

      const fetchError = new Error('Not a collaborator of the repository');

      mockBackend.fetchFiles.mockRejectedValue(fetchError);

      await authModule.signInManually('github', 'manual-token');

      expect(auth.signingIn).toBe(false);
      expect(auth.signInError.message).not.toBe('');
      // Should clear the cached token so the sign-in form is shown
      expect(mockLocalStorage.set).toHaveBeenCalledWith('sveltia-cms.user', {});
      expect(mockUser.account).toBeUndefined();
      expect(auth.unauthenticated).toBe(true);
    });

    it('should not clear cache on non-auth fetch files failure', async () => {
      const user = { token: 'manual-token' };

      mockBackendStore.current = mockBackend;
      mockBackend.signIn.mockResolvedValue(user);

      const fetchError = new Error('Failed to retrieve the last commit hash.');

      fetchError.cause = new Error('Branch not found');
      mockBackend.fetchFiles.mockRejectedValue(fetchError);

      await authModule.signInManually('github', 'manual-token');

      expect(auth.signingIn).toBe(false);
      expect(auth.signInError.message).not.toBe('');
      // Should NOT clear the cached token for non-auth errors like missing branches
      expect(mockLocalStorage.set).not.toHaveBeenCalledWith('sveltia-cms.user', {});
    });

    it('should drop the credentials copied with a magic link to another account', async () => {
      Object.assign(mockPrefs, {
        apiKeys: { deepl: 'deepl-key' },
        logins: { cloud: 'user password' },
        deployHookURL: 'https://example.com/hook',
        deployHookAuthHeader: 'Bearer secret',
        theme: 'dark',
        magicLinkAccount: { backendName: 'github', id: 1, login: 'alice' },
      });

      /** @type {any} */
      let prefsWhenSignedIn;

      mockBackendStore.current = mockBackend;
      mockBackend.signIn.mockResolvedValue({ backendName: 'github', id: 2, login: 'bob' });
      mockBackend.fetchFiles.mockImplementation(async () => {
        prefsWhenSignedIn = { ...mockPrefs };
      });

      await authModule.signInManually('github', 'manual-token');

      expect(prefsWhenSignedIn).toEqual({ apiKeys: {}, theme: 'dark' });
      expect(mockPrefs).toEqual({ apiKeys: {}, theme: 'dark' });
    });

    it('should keep the credentials copied with a magic link to the same account', async () => {
      const magicLinkPrefs = {
        apiKeys: { deepl: 'deepl-key' },
        theme: 'dark',
        magicLinkAccount: { backendName: 'github', id: 1, login: 'alice' },
      };

      Object.assign(mockPrefs, structuredClone(magicLinkPrefs));
      mockBackendStore.current = mockBackend;
      mockBackend.signIn.mockResolvedValue({ backendName: 'github', id: 1, login: 'alice' });
      mockBackend.fetchFiles.mockResolvedValue(undefined);

      await authModule.signInManually('github', 'manual-token');

      expect(mockPrefs).toEqual(magicLinkPrefs);
    });

    it('should keep the credentials that didn’t come with a magic link', async () => {
      Object.assign(mockPrefs, { apiKeys: { deepl: 'deepl-key' }, logins: { cloud: 'a b' } });

      mockBackendStore.current = mockBackend;
      mockBackend.signIn.mockResolvedValue({ token: 'manual-token' });
      mockBackend.fetchFiles.mockResolvedValue(undefined);

      await authModule.signInManually('github', 'manual-token');

      expect(mockPrefs).toEqual({ apiKeys: { deepl: 'deepl-key' }, logins: { cloud: 'a b' } });
    });
  });

  describe('signOut', () => {
    it('should save the preferences without credentials before telling other tabs', async () => {
      /** @type {any[]} */
      const saved = [];

      mockPrefs.apiKeys = { google: 'key' };
      mockSavePrefs.mockImplementationOnce(async () => {
        saved.push(structuredClone(mockPrefs), mockLocalStorage.set.mock.calls.length);
      });

      await authModule.signOut();

      expect(saved).toEqual([{ apiKeys: {} }, 0]);
      expect(mockLocalStorage.set).toHaveBeenCalledWith('sveltia-cms.user', { signedOut: true });
    });

    it('should sign out and reset state', async () => {
      mockBackend.signOut.mockResolvedValue(undefined);
      mockUnpublishedEntries.current = [{}];
      mockUnpublishedEntriesLoaded.current = true;
      mockPublishingBranches.current = ['cms/posts/hello'];

      const openAuthoringModule = await import('$lib/services/workflow/open-authoring');
      const forkPermissionGranted = openAuthoringModule.requestForkPermission('owner/repo');

      openAuthoringModule.forkedRepository.current = { owner: 'user', repo: 'repo' };
      openAuthoringModule.openAuthoringInitialized.current = true;

      mockRepositoryHead.current = 'abc123';
      mockLockedBranch.current = 'main';
      mockMergeLockedBranch.current = 'main';

      Object.assign(mockPrefs, {
        theme: 'dark',
        locale: 'ja',
        apiKeys: { deepl: 'deepl-key', unsplash: 'unsplash-key' },
        logins: { cloud: 'user password' },
        deployHookURL: 'https://api.netlify.com/build_hooks/mine',
        deployHookAuthHeader: 'Bearer secret',
      });

      const generation = mockDataGeneration.current;

      await authModule.signOut();

      // Integration credentials, including the deploy hook and its secret header, are removed,
      // while UI preferences are kept
      expect(mockPrefs).toEqual({ theme: 'dark', locale: 'ja', apiKeys: {} });
      // A check or load still on its way must not write the previous session’s data back
      expect(mockDataGeneration.current).toBe(generation + 1);
      // Legacy Netlify/Decap CMS user caches, which may hold a token, are removed as well
      expect(mockLocalStorage.delete).toHaveBeenCalledWith('decap-cms-user');
      expect(mockLocalStorage.delete).toHaveBeenCalledWith('netlify-cms-user');
      expect(mockStopRemoteChangePolling).toHaveBeenCalled();
      expect(mockRepositoryHead.current).toBe('');
      // The next user may be allowed to push to the branch
      expect(mockLockedBranch.current).toBeUndefined();
      expect(mockMergeLockedBranch.current).toBeUndefined();
      expect(mockBackend.signOut).toHaveBeenCalled();
      // The content model of the private config file is only for signed-in users
      expect(mockResetPrivateConfig).toHaveBeenCalledOnce();
      expect(mockLocalStorage.set).toHaveBeenCalledWith('sveltia-cms.user', { signedOut: true });
      expect(mockBackendName.current).toEqual(undefined);
      expect(mockUser.account).toBeUndefined();
      expect(auth.unauthenticated).toBe(true);
      expect(mockDataLoaded.current).toEqual(false);
      expect(mockUnpublishedEntries.current).toEqual([]);
      expect(mockUnpublishedEntriesLoaded.current).toBe(false);
      expect(mockPublishingBranches.current).toEqual([]);
      // The next user must not reuse the previous user’s fork
      expect(openAuthoringModule.forkedRepository.current).toBeUndefined();
      expect(openAuthoringModule.openAuthoringInitialized.current).toBe(false);
      expect(openAuthoringModule.forkPermissionRequest.current).toBeUndefined();
      await expect(forkPermissionGranted).resolves.toBe(false);
      expect(mockResetDeployingEntries).toHaveBeenCalled();
      // The next user starts on the content library, not on the page this user left
      expect(mockGoto).toHaveBeenCalledWith('', { replaceState: true, notifyChange: false });
    });

    it('should decline a pending magic link prompt', async () => {
      const account = { backendName: 'github', token: 'magic-token', login: 'me' };

      mockBackend.signIn.mockResolvedValue(account);
      mockBackend.signOut.mockResolvedValue(undefined);

      const confirmed = authModule.confirmMagicLink('magic-token');

      await vi.waitFor(() => {
        expect(authModule.magicLinkConfirmation.current).toBeDefined();
      });

      await authModule.signOut();

      expect(authModule.magicLinkConfirmation.current).toBeUndefined();
      await expect(confirmed).resolves.toBeUndefined();
    });

    it('should sign out even if the backend fails to', async () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      mockBackend.signOut.mockRejectedValue(new Error('IndexedDB error'));

      await expect(authModule.signOut()).resolves.toBeUndefined();

      expect(mockLocalStorage.set).toHaveBeenCalledWith('sveltia-cms.user', { signedOut: true });
      expect(mockUser.account).toBeUndefined();
      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.any(Error));

      consoleErrorSpy.mockRestore();
    });

    it('should redirect to logout URL when configured', async () => {
      const mockCmsConfigWithLogout = {
        backend: { name: 'github' },
        logout_redirect_url: 'https://example.com/goodbye',
      };

      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = mockCmsConfigWithLogout;
      mockBackend.signOut.mockResolvedValue(undefined);

      // Mock window.location
      const originalWindow = global.window;

      global.window = /** @type {any} */ ({ location: { href: '' } });

      await authModule.signOut();

      // Lines 256-257 should be covered - redirect when logout_redirect_url is set
      expect(global.window.location.href).toBe('https://example.com/goodbye');

      // Restore
      global.window = originalWindow;
    });

    it('should redirect to the logout URL set in the private config file', async () => {
      mockBackendStore.current = mockBackend;
      mockCmsConfigStore.current = {
        backend: { name: 'github' },
        logout_redirect_url: 'https://example.com/goodbye',
      };
      mockBackend.signOut.mockResolvedValue(undefined);
      // Going back to the public config drops the option
      mockResetPrivateConfig.mockImplementationOnce(() => {
        mockCmsConfigStore.current = { backend: { name: 'github' } };
      });

      const originalWindow = global.window;

      global.window = /** @type {any} */ ({ location: { href: '' } });

      await authModule.signOut();

      expect(global.window.location.href).toBe('https://example.com/goodbye');

      global.window = originalWindow;
    });
  });

  describe('session ended on another tab', () => {
    const alice = { backendName: 'github', id: 1, login: 'alice', token: 'alice-token' };
    const bob = { backendName: 'github', id: 2, login: 'bob', token: 'bob-token' };
    const marker = { signedOut: true };
    /** @type {Record<string, (event: any) => any>} */
    let listeners;
    /** @type {any} */
    let stored;

    /**
     * Change the stored user as another tab would.
     * @param {any} value New value.
     */
    const changeStoredUser = (value) => {
      stored = value;
      listeners.storage({ key: 'sveltia-cms.user', newValue: JSON.stringify(value) });
    };

    beforeEach(async () => {
      listeners = {};
      stored = alice;
      mockLocalStorage.get.mockImplementation(async (key) =>
        key === 'sveltia-cms.user' ? stored : null,
      );
      mockReloadPrefs.mockResolvedValue(true);
      mockBackend.signIn.mockResolvedValue(alice);
      mockBackend.fetchFiles.mockResolvedValue(undefined);

      vi.stubGlobal('addEventListener', (/** @type {string} */ type, /** @type {any} */ func) => {
        listeners[type] = func;
      });
      vi.resetModules();
      authModule = await import('./auth.svelte.js');
      ({ auth } = authModule);
    });

    /**
     * Check that the session has been ended without touching the stored user.
     */
    const expectEnded = async () => {
      await vi.waitFor(() => {
        expect(mockReloadPrefs).toHaveBeenCalled();
        // The last step
        expect(mockGoto).toHaveBeenCalledWith('', { replaceState: true, notifyChange: false });
      });

      expect(mockUser.account).toBeUndefined();
      expect(auth.unauthenticated).toBe(true);
      expect(auth.signingIn).toBe(false);
      expect(mockLocalStorage.set).not.toHaveBeenCalled();
      expect(mockBackend.signOut).not.toHaveBeenCalled();
      expect(mockBackendName.current).toBeUndefined();
      expect(mockDismissPendingPrompts).toHaveBeenCalled();
    };

    it('should end the session once, after a sign-out', async () => {
      mockUser.account = alice;
      mockDataLoaded.current = true;

      const generation = mockDataGeneration.current;

      changeStoredUser(marker);
      changeStoredUser(marker);
      await expectEnded();

      expect(mockDataLoaded.current).toBe(false);
      expect(mockDismissPendingPrompts).toHaveBeenCalledOnce();
      expect(mockDataGeneration.current).toBe(generation + 1);
      expect(mockResetPrivateConfig).toHaveBeenCalledOnce();
    });

    it('should end the session once another account has signed in', async () => {
      mockUser.account = alice;
      changeStoredUser(bob);
      await expectEnded();
    });

    it('should remove the credentials if the preferences can’t be read', async () => {
      mockReloadPrefs.mockResolvedValue(false);
      mockUser.account = alice;
      mockPrefs.apiKeys = { google: 'key' };
      changeStoredUser(marker);
      await vi.waitFor(() => {
        expect(mockPrefs.apiKeys).toEqual({});
      });
    });

    it('should take the preferences even if another step fails', async () => {
      mockResetPrivateConfig.mockRejectedValueOnce(new Error('Failed'));
      mockUser.account = alice;
      changeStoredUser(marker);
      await expectEnded();
    });

    it('should wait for the session to be ended before signing in another user', async () => {
      const { promise, resolve } = Promise.withResolvers();

      mockResetPrivateConfig.mockReturnValueOnce(promise);
      mockUser.account = alice;
      mockBackend.signIn.mockResolvedValue(bob);
      changeStoredUser(bob);

      // Called by the sign-in form, shown as soon as the account is cleared
      const signedIn = authModule.signInAutomatically();

      await new Promise((done) => {
        setTimeout(done);
      });
      expect(mockBackend.signIn).not.toHaveBeenCalled();

      resolve(undefined);
      await signedIn;
      expect(mockUser.account).toEqual(bob);
      expect(mockBackendName.current).toBe('github');
      expect(mockLocalStorage.set).not.toHaveBeenCalled();
    });

    it('should ignore other changes', () => {
      mockUser.account = alice;

      [
        {},
        null,
        { backendName: 'github' },
        { ...bob, backendName: 'gitlab' },
        { ...alice, login: 'renamed', token: 'new-token' },
      ].forEach(changeStoredUser);

      listeners.storage({ key: 'sveltia-cms.prefs', newValue: JSON.stringify(marker) });
      listeners.storage({ key: 'sveltia-cms.user', newValue: null });
      listeners.storage({ key: 'sveltia-cms.user', newValue: '{' });

      expect(mockUser.account).toBe(alice);
      expect(mockReloadPrefs).not.toHaveBeenCalled();
      expect(mockDismissPendingPrompts).not.toHaveBeenCalled();
    });

    it('should only take the preferences while no one is signed in', async () => {
      changeStoredUser(bob);
      expect(mockReloadPrefs).not.toHaveBeenCalled();

      changeStoredUser(marker);
      await vi.waitFor(() => {
        expect(mockReloadPrefs).toHaveBeenCalled();
      });
      expect(mockDismissPendingPrompts).not.toHaveBeenCalled();
    });

    it('should check the stored user when restored from the back/forward cache', async () => {
      mockUser.account = alice;
      stored = marker;

      await listeners.pageshow({ persisted: false });
      expect(mockUser.account).toBe(alice);

      await listeners.pageshow({ persisted: true });
      await expectEnded();
    });

    it('should end a restored session if the sign-out has been replaced since', async () => {
      await [{}, null, { backendName: 'github' }, { ...bob, backendName: 'gitlab' }].reduce(
        async (previous, value) => {
          await previous;
          mockReloadPrefs.mockClear();
          mockGoto.mockClear();
          mockUser.account = alice;
          stored = value;
          await listeners.pageshow({ persisted: true });
          await expectEnded();
        },
        Promise.resolve(),
      );
    });

    it('should keep a restored session that is still stored, or can’t be checked', async () => {
      mockUser.account = alice;
      await listeners.pageshow({ persisted: true });
      expect(mockUser.account).toBe(alice);
      expect(mockReloadPrefs).toHaveBeenCalledOnce();

      mockLocalStorage.get.mockRejectedValue(new Error('SecurityError'));
      await listeners.pageshow({ persisted: true });
      expect(mockUser.account).toBe(alice);
    });

    it('should stop a sign-in under way in a restored page after a sign-out', async () => {
      mockBackend.signIn.mockImplementation(async () => {
        stored = marker;
        await listeners.pageshow({ persisted: true });

        return alice;
      });
      await authModule.signInAutomatically();

      expect(mockBackend.signIn).toHaveBeenCalled();
      expect(mockReloadPrefs).toHaveBeenCalled();
      expect(mockUser.account).toBeUndefined();
      expect(mockLoadRepositoryData).not.toHaveBeenCalled();
    });

    it('should end the session even if the dialogs can’t be closed', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      mockDismissPendingPrompts.mockImplementationOnce(() => {
        throw new Error('Failed');
      });
      mockUser.account = alice;
      changeStoredUser(marker);
      await expectEnded();
    });

    it('should not clear the user of another CMS install when the access is refused', async () => {
      mockLoadRepositoryData.mockImplementation(async () => {
        stored = { ...bob, backendName: 'gitlab' };
        throw new Error('Failed', { cause: { status: 401 } });
      });
      await authModule.signInAutomatically();

      expect(mockUser.account).toBeUndefined();
      expect(mockLocalStorage.set).not.toHaveBeenCalled();
    });

    it('should keep the sign-out when clearing the user of another backend', async () => {
      stored = { backendName: 'gitlab', signedOut: true };
      await authModule.signInAutomatically();

      expect(mockLocalStorage.set).toHaveBeenCalledWith('sveltia-cms.user', marker);
    });

    it('should not use a cached user signed out while getting ready', async () => {
      const { selectBackend } = await import('$lib/services/backends');

      vi.mocked(selectBackend).mockImplementationOnce(async () => {
        changeStoredUser(marker);

        return /** @type {any} */ (mockBackend);
      });
      await authModule.signInAutomatically();

      expect(mockBackend.signIn).not.toHaveBeenCalled();
      expect(mockUser.account).toBeUndefined();
      expect(mockLocalStorage.set).not.toHaveBeenCalled();
    });

    it('should leave another user stored while getting ready alone', async () => {
      const { selectBackend } = await import('$lib/services/backends');

      vi.mocked(selectBackend).mockImplementationOnce(async () => {
        changeStoredUser(bob);

        return /** @type {any} */ (mockBackend);
      });
      await authModule.signInAutomatically();

      expect(mockBackend.signIn).not.toHaveBeenCalled();
      expect(mockLocalStorage.set).not.toHaveBeenCalled();
    });

    it('should not use a cached user signed out before the event arrives', async () => {
      const { selectBackend } = await import('$lib/services/backends');

      vi.mocked(selectBackend).mockImplementationOnce(async () => {
        stored = marker;

        return /** @type {any} */ (mockBackend);
      });
      await authModule.signInAutomatically();

      expect(mockBackend.signIn).not.toHaveBeenCalled();
      expect(mockUser.account).toBeUndefined();
    });

    it('should drop a pending sign-in to Sveltia CMS Additions', async () => {
      const signOutFromAdditions = vi.fn(async () => expect(mockUser.account).toBeUndefined());

      mockGetAdditions.mockReturnValue({ signOutFromAdditions });
      changeStoredUser(marker);
      expect(signOutFromAdditions).toHaveBeenCalledOnce();

      mockUser.account = alice;
      changeStoredUser(marker);
      expect(signOutFromAdditions).toHaveBeenCalledTimes(2);
      await expectEnded();
      mockGetAdditions.mockReset();
    });

    it('should not sign back in if signed out while signing in', async () => {
      mockBackend.signIn.mockImplementation(async () => {
        changeStoredUser(marker);

        return alice;
      });
      await authModule.signInAutomatically();
      await expectEnded();

      expect(mockLoadRepositoryData).not.toHaveBeenCalled();
    });

    it('should show no error if signed out while a sign-in fails', async () => {
      mockBackend.signIn.mockImplementation(async () => {
        changeStoredUser(marker);
        throw new Error('Failed', { cause: { status: 401 } });
      });
      await authModule.signInAutomatically();
      await expectEnded();

      expect(auth.signInError.message).toBe('');
    });

    it('should end the session if a sign-in fails before the event arrives', async () => {
      mockBackend.signIn.mockImplementation(async () => {
        stored = marker;
        throw new Error('Refused');
      });
      await authModule.signInAutomatically();
      await expectEnded();
    });

    it('should show no error if signed out while loading the data', async () => {
      mockLoadRepositoryData.mockImplementation(async () => {
        changeStoredUser(marker);
        throw new Error('Failed', { cause: { status: 401 } });
      });
      await authModule.signInAutomatically();
      await expectEnded();

      expect(auth.signInError.message).toBe('');
    });

    it('should leave another session stored when the access is refused', async () => {
      mockBackend.signIn.mockResolvedValue(alice);
      mockLoadRepositoryData.mockImplementation(async () => {
        stored = bob;
        throw new Error('Failed', { cause: { status: 401 } });
      });
      await authModule.signInAutomatically();
      await expectEnded();
    });

    it('should show no error if signed out while a manual sign-in loads the data', async () => {
      mockLoadRepositoryData.mockImplementation(async () => {
        changeStoredUser(marker);
        throw new Error('Failed', { cause: { status: 401 } });
      });
      await authModule.signInManually('github');
      await expectEnded();

      expect(auth.signInError.message).toBe('');
    });

    it('should not cancel a manual sign-in under way', async () => {
      mockBackend.signIn.mockImplementation(async () => {
        changeStoredUser(marker);

        return bob;
      });
      await authModule.signInManually('github');

      expect(mockUser.account).toEqual(bob);
      expect(auth.unauthenticated).toBe(false);
    });

    it('should not start an offline session if signed out meanwhile', async () => {
      const { offline } = await import('$lib/services/app/connectivity');
      const { NetworkError } = await import('$lib/services/utils/networking');
      const repository = { branch: 'main' };

      vi.spyOn(console, 'error').mockImplementation(() => {});
      offline.current = true;
      mockCmsConfigStore.current = { ...mockCmsConfig, service_worker: 'sw.js' };
      mockBackendStore.current = { ...mockBackend, repository };
      mockBackend.signIn.mockRejectedValue(new NetworkError('No answer'));

      mockLoadCachedFiles.mockImplementationOnce(async () => changeStoredUser(marker));
      await authModule.signInAutomatically();
      await expectEnded();
      expect(mockLoadCachedFiles).toHaveBeenCalledOnce();

      mockReloadPrefs.mockClear();
      stored = alice;
      mockLoadCachedFiles.mockImplementationOnce(async () => {
        changeStoredUser(marker);
        throw new Error('No cache');
      });
      await authModule.signInAutomatically();
      await expectEnded();
      expect(mockLoadCachedFiles).toHaveBeenCalledTimes(2);

      offline.current = false;
    });
  });
});
