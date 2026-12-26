import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { backendName } from '$lib/services/backends';
import { switchBranch } from '$lib/services/backends/branch-list';
import { branchSelection } from '$lib/services/backends/branch-selection';
import { cmsConfig } from '$lib/services/config';

import BranchSection from './branch-section.svelte';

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

describe('BranchSection', () => {
  beforeEach(() => {
    backendName.current = 'github';
    cmsConfig.current = /** @type {any} */ ({
      backend: { name: 'github', repo: 'a/b', branch: 'main', other_branches: true },
    });
    branchSelection.current = { branch: 'main', overridden: false };
    fetchBranches.mockResolvedValue(['dev', 'main']);
    mockRepository.branch = 'main';
  });

  test('is hidden when branch switching is off', async () => {
    cmsConfig.current = /** @type {any} */ ({ backend: { name: 'github', repo: 'a/b' } });

    const { container } = await render(BranchSection, {});

    expect(container.querySelector('h3')).toBeNull();
  });

  test('lists the branches and switches', async () => {
    await render(BranchSection, {});

    await expect
      .element(page.getByRole('menuitemradio', { name: 'main' }))
      .toHaveAttribute('aria-checked', 'true');
    await page.getByRole('menuitemradio', { name: 'dev' }).click();
    expect(switchBranch).toHaveBeenCalledWith('dev');
  });

  test('does not reload for the current branch', async () => {
    await render(BranchSection, {});
    await page.getByRole('menuitemradio', { name: 'main' }).click();

    expect(switchBranch).not.toHaveBeenCalled();
  });

  test('says the branches are loading', async () => {
    fetchBranches.mockReturnValue(new Promise(() => {}));
    await render(BranchSection, {});

    await expect.element(page.getByRole('menuitem', { name: 'Loading branches…' })).toBeVisible();
  });

  test('falls back to the repository’s branch when none is selected', async () => {
    branchSelection.current = { branch: undefined, overridden: false };
    await render(BranchSection, {});

    await expect
      .element(page.getByRole('menuitemradio', { name: 'main' }))
      .toHaveAttribute('aria-checked', 'true');
  });

  test('shows a message when the branches can’t be fetched', async () => {
    fetchBranches.mockRejectedValue(new Error('offline'));
    await render(BranchSection, {});

    await expect.element(page.getByRole('menuitem', { name: 'No branches found.' })).toBeVisible();
  });
});
