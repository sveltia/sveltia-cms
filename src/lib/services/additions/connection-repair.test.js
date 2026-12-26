import { beforeEach, describe, expect, test, vi } from 'vitest';

import { fetchAdditions } from '$lib/services/additions/api';
import { additionsAuth } from '$lib/services/additions/auth.svelte';
import { loadRepairConnection, repairConnection } from '$lib/services/additions/connection-repair';

vi.mock('$lib/services/additions/api', () => ({ fetchAdditions: vi.fn() }));
vi.mock('$lib/services/additions/auth.svelte', () => ({
  additionsAuth: { connectionRepair: undefined },
}));
vi.mock('$lib/services/app/additions', () => ({ getAdditionsProvider: vi.fn(() => 'gitlab') }));

/**
 * Make the next request fail with the given status.
 * @param {number} status Status.
 */
const fail = (status) => {
  vi.mocked(fetchAdditions).mockRejectedValueOnce(new Error('Refused', { cause: { status } }));
};

describe('connection repair', () => {
  beforeEach(() => {
    additionsAuth.connectionRepair = { sessionToken: 'session-1' };
    vi.mocked(fetchAdditions).mockResolvedValue({ status: 'ok' });
  });

  test('reads the connection with the admin’s session', async () => {
    await expect(loadRepairConnection()).resolves.toEqual({ status: 'ok' });
    expect(fetchAdditions).toHaveBeenCalledWith('/v1/settings/gitlab', {
      method: undefined,
      body: undefined,
      token: 'session-1',
    });
  });

  test('replaces the connection', async () => {
    const connection = /** @type {any} */ ({ project: 'acme/site' });

    await repairConnection(connection);

    expect(fetchAdditions).toHaveBeenCalledWith('/v1/settings/gitlab', {
      method: 'PUT',
      body: connection,
      token: 'session-1',
    });
  });

  test('keeps the repair after a refused token', async () => {
    fail(400);

    await expect(loadRepairConnection()).rejects.toThrow('Refused');
    expect(additionsAuth.connectionRepair).toBeDefined();
  });

  test.each([401, 403])('gives up the repair on %i', async (status) => {
    fail(status);

    await expect(loadRepairConnection()).rejects.toThrow('Refused');
    expect(additionsAuth.connectionRepair).toBeUndefined();
  });
});
