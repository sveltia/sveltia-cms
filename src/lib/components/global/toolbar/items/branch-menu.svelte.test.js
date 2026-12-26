import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { backendName } from '$lib/services/backends';
import { switchBranch } from '$lib/services/backends/branch-list';
import { branchSelection } from '$lib/services/backends/branch-selection';
import { cmsConfig } from '$lib/services/config';
import { env } from '$lib/services/user/env.svelte';

import BranchMenu from './branch-menu.svelte';

const { fetchBranches, mockRepository } = vi.hoisted(() => ({
  fetchBranches: vi.fn(),
  mockRepository: { branch: 'main' },
}));

vi.mock('$lib/services/backends/git/services', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  gitBackendServices: { github: { fetchBranches, repository: mockRepository } },
}));
vi.mock('$lib/services/backends/branch-list', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  switchBranch: vi.fn(),
}));

describe('BranchMenu', () => {
  beforeEach(() => {
    backendName.current = 'github';
    env.isSmallScreen = false;
    cmsConfig.current = /** @type {any} */ ({
      backend: { name: 'github', repo: 'a/b', branch: 'main', other_branches: true },
    });
    branchSelection.current = { branch: 'main', overridden: false };
    fetchBranches.mockResolvedValue(['dev', 'main']);
    mockRepository.branch = 'main';
  });

  test('is hidden when branch switching is off', async () => {
    cmsConfig.current = /** @type {any} */ ({ backend: { name: 'github', repo: 'a/b' } });

    const { container } = await render(BranchMenu, {});

    expect(container.querySelector('button')).toBeNull();
  });

  test('lists the branches and switches', async () => {
    await render(BranchMenu, {});
    await page.getByRole('button', { name: 'Switch Branch' }).click();

    await expect
      .element(page.getByRole('menuitemradio', { name: 'main' }))
      .toHaveAttribute('aria-checked', 'true');
    await page.getByRole('menuitemradio', { name: 'dev' }).click();
    expect(switchBranch).toHaveBeenCalledWith('dev');
  });

  test('does not reload for the current branch', async () => {
    await render(BranchMenu, {});
    await page.getByRole('button', { name: 'Switch Branch' }).click();
    await page.getByRole('menuitemradio', { name: 'main' }).click();

    expect(switchBranch).not.toHaveBeenCalled();
  });

  test('does not reload for the current branch', async () => {
    await render(BranchMenu, {});
    await page.getByRole('button', { name: 'Switch Branch' }).click();
    await page.getByRole('menuitemradio', { name: 'main' }).click();

    expect(switchBranch).not.toHaveBeenCalled();
  });

  test('shows a message when the branches can’t be fetched', async () => {
    fetchBranches.mockRejectedValue(new Error('offline'));
    await render(BranchMenu, {});
    await page.getByRole('button', { name: 'Switch Branch' }).click();

    await expect.element(page.getByRole('menuitem', { name: 'No branches found.' })).toBeVisible();
  });

  test('is hidden on a small screen', async () => {
    env.isSmallScreen = true;

    const { container } = await render(BranchMenu, {});

    expect(container.querySelector('button')).toBeNull();
  });

  test('stays on a small screen while another branch is open', async () => {
    env.isSmallScreen = true;
    branchSelection.current = { branch: 'dev', overridden: true };
    await render(BranchMenu, {});

    await expect.element(page.getByRole('button', { name: 'Switch Branch' })).toBeVisible();
  });

  test('marks a branch other than the configured one', async () => {
    branchSelection.current = { branch: 'dev', overridden: true };
    await render(BranchMenu, {});

    const button = page.getByRole('button', { name: 'Switch Branch' });

    await expect.element(button).toHaveClass('overridden');
    await expect.element(button).toMatchTextContent('dev');
  });

  test('shows the repository’s branch, or a label, when none is selected', async () => {
    branchSelection.current = { branch: undefined, overridden: false };

    await render(BranchMenu, {});

    await expect
      .element(page.getByRole('button', { name: 'Switch Branch' }))
      .toMatchTextContent('main');
  });

  test('shows a label when no branch is known', async () => {
    branchSelection.current = { branch: undefined, overridden: false };
    mockRepository.branch = '';
    await render(BranchMenu, {});

    await expect
      .element(page.getByRole('button', { name: 'Switch Branch' }))
      .toMatchTextContent('Branch');
  });

  test('fetches the branches once', async () => {
    await render(BranchMenu, {});

    const button = page.getByRole('button', { name: 'Switch Branch' });

    await button.click();
    await expect.element(page.getByRole('menuitemradio', { name: 'dev' })).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.element(page.getByRole('menuitemradio', { name: 'dev' })).not.toBeInTheDocument();
    await button.click();
    await expect.element(page.getByRole('menuitemradio', { name: 'dev' })).toBeVisible();
    expect(fetchBranches).toHaveBeenCalledOnce();
  });

  test('says when there are no branches', async () => {
    fetchBranches.mockResolvedValue([]);
    branchSelection.current = { branch: undefined, overridden: false };
    cmsConfig.current = /** @type {any} */ ({
      backend: { name: 'github', repo: 'a/b', other_branches: true },
    });
    await render(BranchMenu, {});
    await page.getByRole('button', { name: 'Switch Branch' }).click();

    await expect.element(page.getByRole('menuitem', { name: 'No branches found.' })).toBeVisible();
  });
});
