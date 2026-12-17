import { afterEach, describe, expect, test, vi } from 'vitest';

import {
  endOfflineSession,
  ensureVerifiedSession,
  offlineSessionStatus,
  resumeOfflineSession,
  startOfflineSession,
} from '$lib/services/backends/offline-session';
import { NetworkError } from '$lib/services/utils/networking';

afterEach(() => {
  endOfflineSession();
});

describe('offline session', () => {
  test('does nothing for a session started online', async () => {
    await expect(resumeOfflineSession()).resolves.toBe(true);
    await expect(ensureVerifiedSession()).resolves.toBeUndefined();
    expect(offlineSessionStatus.current).toBe('none');
  });

  test('is resumed once at a time', async () => {
    const { promise, resolve } = Promise.withResolvers();

    const resume = vi.fn(async () => {
      await promise;
      endOfflineSession();

      return true;
    });

    startOfflineSession(resume);
    expect(offlineSessionStatus.current).toBe('offline');

    const attempts = Promise.all([resumeOfflineSession(), ensureVerifiedSession()]);

    expect(offlineSessionStatus.current).toBe('resuming');
    resolve(undefined);
    await attempts;
    expect(resume).toHaveBeenCalledOnce();
    expect(offlineSessionStatus.current).toBe('none');
  });

  test('refuses a commit until it’s been resumed, and tries again each time', async () => {
    const resume = vi.fn(async () => {
      offlineSessionStatus.current = 'failed';

      return false;
    });

    startOfflineSession(resume);
    await expect(ensureVerifiedSession()).rejects.toBeInstanceOf(NetworkError);

    resume.mockResolvedValue(true);
    await expect(ensureVerifiedSession()).resolves.toBeUndefined();
    expect(resume).toHaveBeenCalledTimes(2);
  });

  test('refuses a commit waiting for it when the user turns out to be refused', async () => {
    startOfflineSession(async () => {
      // The session is over, but not because it’s been verified
      endOfflineSession();

      return false;
    });
    await expect(ensureVerifiedSession()).rejects.toBeInstanceOf(NetworkError);
  });
});
