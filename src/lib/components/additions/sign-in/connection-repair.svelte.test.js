import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { additionsAuth } from '$lib/services/additions/auth.svelte';
import { loadRepairConnection, repairConnection } from '$lib/services/additions/connection-repair';
import { cmsConfig } from '$lib/services/config';
import { logError, signInManually, signOut } from '$lib/services/user/auth.svelte';

import ConnectionRepair from './connection-repair.svelte';

vi.mock('$lib/services/additions/connection-repair', () => ({
  loadRepairConnection: vi.fn(),
  repairConnection: vi.fn(),
}));
vi.mock('$lib/services/user/auth.svelte', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  logError: vi.fn(),
  signInManually: vi.fn(),
  signOut: vi.fn(),
}));

/**
 * Fill in both tokens.
 */
const fillTokens = async () => {
  await page.getByLabelText('Editor Token', { exact: true }).fill('new-editor-token');
  await page.getByLabelText('Viewer Token', { exact: true }).fill('new-viewer-token');
};

describe('ConnectionRepair', () => {
  beforeEach(() => {
    cmsConfig.current = /** @type {any} */ ({
      backend: {
        name: 'gitlab',
        repo: 'acme/site',
        auth_type: 'additions',
        base_url: 'https://additions.example',
      },
    });
    additionsAuth.connectionRepair = { sessionToken: 'session-1' };
    vi.mocked(loadRepairConnection)
      .mockReset()
      .mockResolvedValue(
        /** @type {any} */ ({ url: 'https://git.example', repository: 'acme/website' }),
      );
    vi.mocked(repairConnection).mockReset();
  });

  test('replaces the tokens, then signs in with the same session', async () => {
    await render(ConnectionRepair, { backendName: 'gitlab' });

    await expect
      .element(page.getByRole('heading', { name: 'New GitLab Tokens Needed' }))
      .toBeInTheDocument();
    await expect
      .element(page.getByRole('textbox', { name: 'Project' }))
      .toHaveValue('acme/website');

    const replace = page.getByRole('button', { name: 'Replace Connection' });

    await expect.element(replace).toHaveAttribute('aria-disabled', 'true');
    await fillTokens();
    await replace.click();

    await expect
      .poll(() => vi.mocked(signInManually).mock.calls)
      .toEqual([['gitlab', undefined, { refreshToken: 'session-1' }]]);
    expect(repairConnection).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://git.example',
        project: 'acme/website',
        editor_token: 'new-editor-token',
        viewer_token: 'new-viewer-token',
      }),
    );
    await expect.element(page.getByLabelText('Editor Token', { exact: true })).toHaveValue('');
  });

  test('keeps the form on a refused token', async () => {
    vi.mocked(repairConnection).mockRejectedValue(
      new Error('Refused', { cause: { message: 'GitLab doesn’t accept it' } }),
    );
    await render(ConnectionRepair, { backendName: 'gitlab' });
    await fillTokens();
    await page.getByRole('button', { name: 'Replace Connection' }).click();

    await expect.element(page.getByRole('alert')).toHaveTextContent('GitLab doesn’t accept it');
    expect(signInManually).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  test('reports why on the sign-in page once the repair ends', async () => {
    const error = new Error('Ended', { cause: { status: 401 } });

    vi.mocked(loadRepairConnection).mockImplementation(async () => {
      additionsAuth.connectionRepair = undefined;
      throw error;
    });
    await render(ConnectionRepair, { backendName: 'gitlab' });

    await expect.poll(() => vi.mocked(logError).mock.calls).toEqual([[error]]);
  });

  test('tries signing in again, or signs out', async () => {
    await render(ConnectionRepair, { backendName: 'gitlab' });
    await page.getByRole('button', { name: 'Try Signing In Again' }).click();

    expect(signInManually).toHaveBeenCalledWith('gitlab', undefined, {
      refreshToken: 'session-1',
    });

    await page.getByRole('button', { name: 'Sign Out' }).click();
    expect(signOut).toHaveBeenCalledOnce();
  });
});
