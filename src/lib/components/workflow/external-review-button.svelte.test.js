import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { user } from '$lib/services/user/account.svelte';
import { openNewTab } from '$lib/services/utils/window';
import { forkedRepository } from '$lib/services/workflow/open-authoring';

import ExternalReviewButton from './external-review-button.svelte';

vi.mock('$lib/services/backends', () => ({
  backend: { current: { repository: { label: 'GitHub' } } },
}));
vi.mock('$lib/services/utils/window', () => ({ openNewTab: vi.fn() }));

const url = 'https://example.com/pull/1';
const pullRequest = /** @type {any} */ ({ url, author: { login: 'alice' } });

describe('ExternalReviewButton', () => {
  beforeEach(() => {
    forkedRepository.current = undefined;
    user.account = /** @type {any} */ ({ login: 'bob' });
  });

  afterEach(() => {
    forkedRepository.current = undefined;
    user.account = undefined;
  });

  test('asks someone other than the author to review the pull request', async () => {
    await render(ExternalReviewButton, { pullRequest });
    await page.getByRole('button', { name: /^Review on/ }).click();
    expect(openNewTab).toHaveBeenCalledExactlyOnceWith(url);
  });

  test('offers the author to view it', async () => {
    user.account = /** @type {any} */ ({ login: 'alice' });
    await render(ExternalReviewButton, { pullRequest, iconic: true });
    await expect.element(page.getByRole('button', { name: /^View on/ })).toBeVisible();
  });

  test('offers an Open Authoring contributor to view it', async () => {
    forkedRepository.current = /** @type {any} */ ({ owner: 'me', repo: 'site' });
    await render(ExternalReviewButton, { pullRequest, disabled: true });
    await expect.element(page.getByRole('button', { name: /^View on/ })).toBeDisabled();
  });
});
