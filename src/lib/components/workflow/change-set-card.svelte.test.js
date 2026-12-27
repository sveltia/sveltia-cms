import { afterEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { switchChangeSet } from '$lib/services/backends/branch-selection';
import { changeSetRequests } from '$lib/services/workflow/change-set-state';
import { forkedRepository } from '$lib/services/workflow/open-authoring';
import { resetReviews } from '$lib/services/workflow/reviews/state';
import { createReview, setReviews } from '$lib/test/reviews';

import ChangeSetCard from './change-set-card.svelte';

vi.mock('$lib/services/backends/branch-selection', async (importOriginal) => ({
  ...(await importOriginal()),
  switchChangeSet: vi.fn(),
}));

const request = /** @type {any} */ ({
  branch: 'cms/=changes/spring-3f2a9c',
  title: 'Spring',
  status: 'draft',
  files: [{ path: 'a.md' }, { path: 'b.md' }],
  author: { name: 'Alex' },
  updatedDate: new Date(),
});

describe('ChangeSetCard', () => {
  afterEach(() => {
    changeSetRequests.current = [];
    globalThis.history.replaceState(null, '', globalThis.location.pathname);
  });

  test('shows the change set and opens it', async () => {
    changeSetRequests.current = [request];
    await render(ChangeSetCard, { request });

    await expect.element(page.getByText('Spring', { exact: true })).toBeVisible();
    await expect.element(page.getByText('2 files')).toBeVisible();
    await expect.element(page.getByText('Alex')).toBeVisible();
    await page.getByRole('button', { name: 'Open \u2068Spring\u2069' }).click();

    expect(switchChangeSet).toHaveBeenCalledWith('spring-3f2a9c');
  });

  test('names a contributor’s set without a pull request as it was created', async () => {
    const draft = { ...request, title: 'Update the post' };

    forkedRepository.current = { owner: 'contributor', repo: 'site' };
    changeSetRequests.current = [draft];
    await render(ChangeSetCard, { request: draft });

    await expect.element(page.getByText('spring-3f2a9c', { exact: true })).toBeVisible();
    forkedRepository.current = undefined;
  });

  test('leaves out an unknown author', async () => {
    await render(ChangeSetCard, { request: { ...request, author: undefined } });

    await expect.element(page.getByText('Alex')).not.toBeInTheDocument();
  });

  test('shows what its reviews add up to', async () => {
    setReviews(3, [createReview('Ann', 'changes_requested')]);
    await render(ChangeSetCard, { request: { ...request, number: 3 } });

    await expect.element(page.getByText(/Changes requested/)).toBeVisible();
    resetReviews();
  });
});
