import { afterEach, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { branchSelection } from '$lib/services/backends/branch-selection';
import { env } from '$lib/services/user/env.svelte';

import OtherBranchInfobar from './other-branch-infobar.svelte';

describe('OtherBranchInfobar', () => {
  afterEach(() => {
    env.isSmallScreen = false;
    branchSelection.current = { branch: undefined, overridden: false };
  });

  test('names the branch on a small screen', async () => {
    env.isSmallScreen = true;
    branchSelection.current = { branch: 'staging', overridden: true };
    await render(OtherBranchInfobar, {});

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/working on the .{0,4}staging.{0,4} branch/);
  });

  test('shows nothing on a large screen', async () => {
    branchSelection.current = { branch: 'staging', overridden: true };

    const { container } = await render(OtherBranchInfobar, {});

    expect(container.querySelector('.infobar')).toBeNull();
  });

  test('shows nothing on the configured branch', async () => {
    env.isSmallScreen = true;
    branchSelection.current = { branch: 'main', overridden: false };

    const { container } = await render(OtherBranchInfobar, {});

    expect(container.querySelector('.infobar')).toBeNull();
  });
});
