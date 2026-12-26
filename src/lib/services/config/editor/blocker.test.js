import { beforeEach, describe, expect, test, vi } from 'vitest';

import { branchSelection } from '$lib/services/backends/branch-selection';

import { getConfigEditBlocker } from './blocker';

const {
  mockBackend,
  mockLockedBranch,
  mockUser,
  mockGetPublicRawConfig,
  mockConfigSource,
  mockOpenAuthoring,
} = vi.hoisted(() => ({
  mockBackend: { current: /** @type {any} */ (undefined) },
  mockLockedBranch: { current: /** @type {any} */ (undefined) },
  mockUser: { account: /** @type {any} */ (undefined) },
  mockGetPublicRawConfig: vi.fn(),
  mockConfigSource: { files: /** @type {any[]} */ ([]), manual: false },
  mockOpenAuthoring: { current: false },
}));

vi.mock('$lib/services/backends', () => ({ backend: mockBackend }));
vi.mock('$lib/services/backends/branch-access', () => ({ lockedBranch: mockLockedBranch }));
vi.mock('$lib/services/user/account.svelte', () => ({ user: mockUser }));
vi.mock('$lib/services/config/init', () => ({ getPublicRawConfig: mockGetPublicRawConfig }));
vi.mock('$lib/services/config/source', () => ({ configSource: mockConfigSource }));
vi.mock('$lib/services/workflow/open-authoring', () => ({ openAuthoring: mockOpenAuthoring }));

describe('getConfigEditBlocker()', () => {
  beforeEach(() => {
    mockConfigSource.files = [{ url: 'https://example.com/admin/config.yml' }];
    mockConfigSource.manual = false;
    mockGetPublicRawConfig.mockReturnValue({ backend: { name: 'github' } });
    mockBackend.current = { fetchFileText: vi.fn() };
    mockLockedBranch.current = undefined;
    mockOpenAuthoring.current = false;
    mockUser.account = { backendName: 'github' };
    branchSelection.current = { branch: undefined, overridden: false };
  });

  test('allows editing a single file', () => {
    expect(getConfigEditBlocker()).toBeUndefined();

    mockUser.account = { role: 'admin' };

    expect(getConfigEditBlocker()).toBeUndefined();
  });

  test('blocks a configuration given with CMS.init()', () => {
    mockConfigSource.manual = true;

    expect(getConfigEditBlocker()).toBe('manual_config');
  });

  test('blocks a configuration from several files, or none', () => {
    mockConfigSource.files = [{}, {}];

    expect(getConfigEditBlocker()).toBe('multiple_files');

    mockConfigSource.files = [];

    expect(getConfigEditBlocker()).toBe('multiple_files');
  });

  test('blocks a configuration with a private file', () => {
    mockGetPublicRawConfig.mockReturnValue({ backend: { private_config: 'cms.yml' } });

    expect(getConfigEditBlocker()).toBe('private_config');
  });

  test('blocks a backend that can’t read a file', () => {
    mockGetPublicRawConfig.mockReturnValue(undefined);
    mockBackend.current = {};

    expect(getConfigEditBlocker()).toBe('no_file_access');

    mockBackend.current = undefined;

    expect(getConfigEditBlocker()).toBe('no_file_access');
  });

  test('blocks a user who can’t write', () => {
    mockUser.account = { role: 'editor' };

    expect(getConfigEditBlocker()).toBe('read_only');

    mockUser.account = undefined;
    mockLockedBranch.current = { branch: 'main' };

    expect(getConfigEditBlocker()).toBe('read_only');

    // An Open Authoring contributor commits to a fork
    mockLockedBranch.current = undefined;
    mockOpenAuthoring.current = true;

    expect(getConfigEditBlocker()).toBe('read_only');
  });

  test('blocks editing on a branch other than the configured one', () => {
    branchSelection.current = { branch: 'staging', overridden: true };

    expect(getConfigEditBlocker()).toBe('other_branch');
  });
});
