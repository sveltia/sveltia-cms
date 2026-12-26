import { describe, expect, test, vi } from 'vitest';

import { checkForRemoteChanges } from '$lib/services/backends/refresh';

import { tryCheckForRemoteChanges } from './remote-check';

vi.mock('$lib/services/backends/refresh', () => ({ checkForRemoteChanges: vi.fn() }));

describe('tryCheckForRemoteChanges()', () => {
  test('passes the options on', async () => {
    vi.mocked(checkForRemoteChanges).mockResolvedValue(undefined);

    await expect(tryCheckForRemoteChanges({ maxAge: 10 })).resolves.toBe(true);
    expect(checkForRemoteChanges).toHaveBeenCalledWith({ maxAge: 10 });
  });

  test('logs a failure instead of throwing it', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = new Error('Offline');

    vi.mocked(checkForRemoteChanges).mockRejectedValue(error);

    await expect(tryCheckForRemoteChanges()).resolves.toBe(false);
    expect(consoleSpy).toHaveBeenCalledWith('Failed to check the repository for changes.', error);
    consoleSpy.mockRestore();
  });
});
