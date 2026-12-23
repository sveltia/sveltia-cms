import { beforeAll, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { loadChunk } from '$lib/services/app/dependencies';
import { settingsChunk } from '$lib/services/app/settings-loader';
import { backendName } from '$lib/services/backends';
import { user } from '$lib/services/user/account.svelte';
import { env } from '$lib/services/user/env.svelte';

import AccountButton from './account-button.svelte';

vi.mock('$lib/services/app/dependencies', { spy: true });

describe('AccountButton', () => {
  // The chunk is compiled from source on first import, which can take a while on a busy machine
  beforeAll(async () => {
    await settingsChunk.load();
  }, 30000);

  test('shows the user’s avatar and opens the account menu', async () => {
    backendName.current = 'github';
    user.account = /** @type {any} */ ({
      backendName: 'github',
      login: 'octocat',
      avatarURL: 'https://example.com/avatar.png',
    });

    const { container } = await render(AccountButton, {});

    expect(container.querySelector('img.avatar')).toHaveAttribute(
      'src',
      'https://example.com/avatar.png',
    );
    await page.getByRole('button', { name: 'Show Account Menu' }).click();
    await expect.element(page.getByRole('menu', { name: 'Account' })).toBeVisible();

    // Closing the settings dialog returns the focus to the button
    env.isSmallScreen = false;
    await page.getByRole('menuitem', { name: 'Settings' }).click();

    const dialog = page.getByRole('dialog', { name: 'Settings' });

    await expect.element(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull();
    await expect
      .poll(() => document.activeElement?.getAttribute('aria-label'))
      .toBe('Show Account Menu');
  });

  test('returns the focus to the button once the shortcuts dialog is closed', async () => {
    backendName.current = 'github';
    user.account = /** @type {any} */ ({ backendName: 'github', login: 'octocat' });
    env.hasMouse = true;

    await render(AccountButton, {});
    await page.getByRole('button', { name: 'Show Account Menu' }).click();
    await page.getByRole('menuitem', { name: 'Keyboard Shortcuts' }).click();

    const dialog = page.getByRole('dialog', { name: 'Keyboard Shortcuts' });

    await expect.element(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect.poll(() => document.querySelector('[role="dialog"]')).toBeNull();
    await expect
      .poll(() => document.activeElement?.getAttribute('aria-label'))
      .toBe('Show Account Menu');
  });

  test('opens the settings dialog even if it arrives after the menu is gone', async () => {
    backendName.current = 'github';
    user.account = /** @type {any} */ ({ backendName: 'github', login: 'octocat' });
    env.isSmallScreen = false;

    const chunk = await settingsChunk.load();
    const { promise, resolve } = Promise.withResolvers();

    settingsChunk.reset();
    vi.mocked(loadChunk).mockReturnValueOnce(promise);
    await render(AccountButton, {});
    await page.getByRole('button', { name: 'Show Account Menu' }).click();
    await page.getByRole('menuitem', { name: 'Settings' }).click();
    await expect.poll(() => document.querySelector('[role="menu"]')).toBeNull();

    resolve(chunk);
    await expect.element(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  });

  test('shows a generic icon without an avatar', async () => {
    backendName.current = 'github';
    user.account = /** @type {any} */ ({ backendName: 'github', login: 'octocat' });

    const { container } = await render(AccountButton, {});

    expect(container.querySelector('img')).toBeNull();
    await expect
      .element(page.getByRole('button', { name: 'Show Account Menu' }))
      .toHaveTextContent('account_circle');
  });

  test('is labelled as the local workflow with a local repository', async () => {
    backendName.current = 'local';

    await render(AccountButton, {});
    await expect
      .element(page.getByRole('button', { name: 'Show Account Menu' }))
      .toHaveTextContent('Local arrow_drop_down');
  });
});
