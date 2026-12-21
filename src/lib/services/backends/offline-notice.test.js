import { afterEach, describe, expect, test, vi } from 'vitest';

import { offline, offlineNoticeDismissed } from '$lib/services/app/connectivity';
import { getOfflineNotice } from '$lib/services/backends/offline-notice';
import { offlineSessionStatus } from '$lib/services/backends/offline-session';

const mockBackend = vi.hoisted(() => ({ current: /** @type {any} */ (undefined) }));

vi.mock('$lib/services/backends', () => ({ backend: mockBackend }));
vi.mock('@sveltia/i18n', () => ({
  _: vi.fn((key, options) => (options ? `${key}:${options.values.service}` : key)),
}));

afterEach(() => {
  offline.current = false;
  offlineNoticeDismissed.current = false;
  offlineSessionStatus.current = 'none';
  mockBackend.current = undefined;
});

describe('getOfflineNotice()', () => {
  test('says nothing while online', () => {
    expect(getOfflineNotice()).toBeUndefined();
  });

  test('tells what can be saved while offline, until dismissed', () => {
    offline.current = true;
    mockBackend.current = { isGit: true, label: 'GitHub' };
    expect(getOfflineNotice()).toEqual({
      status: 'warning',
      message: 'offline_notice.remote',
      dismissible: true,
      canRetry: false,
    });

    mockBackend.current = { isGit: false, label: 'Test' };
    expect(getOfflineNotice()?.message).toBe('offline_notice.local');

    offlineNoticeDismissed.current = true;
    expect(getOfflineNotice()).toBeUndefined();
  });

  test('follows a session started offline until it’s been resumed', () => {
    mockBackend.current = { isGit: true, label: 'GitHub' };
    offline.current = true;
    offlineSessionStatus.current = 'offline';
    expect(getOfflineNotice()?.message).toBe('offline_notice.cached');

    // Back online, the notice can’t be dismissed, as nothing can be saved yet
    offline.current = false;
    offlineNoticeDismissed.current = true;
    offlineSessionStatus.current = 'resuming';
    expect(getOfflineNotice()).toEqual({
      status: 'info',
      message: 'offline_notice.resuming:GitHub',
      dismissible: false,
      canRetry: false,
    });

    offlineSessionStatus.current = 'failed';
    expect(getOfflineNotice()).toEqual({
      status: 'warning',
      message: 'offline_notice.failed:GitHub',
      dismissible: false,
      canRetry: true,
    });
  });
});
