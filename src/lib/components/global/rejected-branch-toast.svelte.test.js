import { tick } from 'svelte';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { branchSelection } from '$lib/services/backends/branch-selection';
import { waitForToastsToHide } from '$lib/test/toast';

import RejectedBranchToast from './rejected-branch-toast.svelte';

describe('RejectedBranchToast', () => {
  test('shows nothing when the requested branch is available', async () => {
    branchSelection.current = { branch: 'main', overridden: false };

    const { container } = await render(RejectedBranchToast, {});

    await tick();
    expect(container.children).toHaveLength(0);
  });

  test('tells that the requested branch isn’t available', async () => {
    branchSelection.current = { branch: 'main', overridden: false, rejected: 'secret' };
    await render(RejectedBranchToast, {});

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(
        'The branch “\u2068secret\u2069” isn’t available, so the default branch is used instead.',
      );
    await waitForToastsToHide();
  }, 20000);

  test('shows again for another rejected branch', async () => {
    branchSelection.current = { branch: 'main', overridden: false };
    await render(RejectedBranchToast, {});

    branchSelection.current = { branch: 'main', overridden: false, rejected: 'other' };
    await expect.element(page.getByRole('alert')).toMatchTextContent(/other/);
    await waitForToastsToHide();
  }, 20000);
});
