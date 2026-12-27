import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { createLocalizedError } from '$lib/services/backends/git/shared/errors';
import { fetchReviewerCandidates, setReviewerRequest } from '$lib/services/workflow/operations';
import { initTestConfig } from '$lib/test/config';
import { reviewConfig, reviewer, setActivity } from '$lib/test/review-ui';

import ReviewRequests from './review-requests.svelte';

vi.mock('$lib/services/workflow/operations', () => ({
  fetchReviewerCandidates: vi.fn(),
  setReviewerRequest: vi.fn(),
}));

const pullRequest = /** @type {any} */ ({ number: 7, branch: 'cms/posts/hello' });

const others = [
  { login: 'kim', name: 'Kim' },
  { login: 'jane', name: 'Jane Doe' },
  { login: 'lee', name: 'lee' },
];

/**
 * Render the list.
 * @param {boolean} [canRequest] Whether the user can ask.
 * @returns {Promise<any>} Result.
 */
const renderRequests = (canRequest = true) => render(ReviewRequests, { pullRequest, canRequest });
/**
 * Get the menu button.
 * @returns {any} Locator.
 */
const menuButton = () => page.getByRole('button', { name: 'Request Review' });

describe('ReviewRequests', () => {
  beforeEach(async () => {
    await initTestConfig(reviewConfig);
    setActivity({ requestedReviewers: [reviewer] });
    vi.mocked(fetchReviewerCandidates).mockResolvedValue(others);
    vi.mocked(setReviewerRequest).mockResolvedValue(undefined);
  });

  test('lists who has been asked', async () => {
    await renderRequests(false);

    await expect.element(page.getByText('Jane Doe')).toBeVisible();
    expect(page.getByRole('button').elements()).toHaveLength(0);

    setActivity();
    await expect.element(page.getByText('No one has been asked to review.')).toBeVisible();
  });

  test('asks someone who hasn’t been asked', async () => {
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(fetchReviewerCandidates).mockReturnValue(/** @type {any} */ (promise));
    await renderRequests();
    await menuButton().click();
    await expect.element(page.getByRole('menuitem', { name: 'Loading…' })).toBeDisabled();
    // A second read isn’t started while one is under way
    await userEvent.keyboard('{Escape}');
    await menuButton().click();
    expect(fetchReviewerCandidates).toHaveBeenCalledOnce();
    resolve(others);

    await expect.element(page.getByRole('menuitem', { name: 'Kim (kim)' })).toBeVisible();
    await expect.element(page.getByRole('menuitem', { name: 'lee' })).toBeVisible();
    expect(page.getByRole('menuitem', { name: /Jane/ }).query()).toBeNull();

    await page.getByRole('menuitem', { name: 'lee' }).click();
    expect(setReviewerRequest).toHaveBeenCalledWith(pullRequest, others[2], true);
  });

  test('reads who can be asked when the menu is opened with the keyboard', async () => {
    await renderRequests();
    await menuButton().element().focus();
    await userEvent.keyboard('a{ArrowDown}');

    await expect.poll(() => fetchReviewerCandidates).toHaveBeenCalledOnce();
    await expect.element(page.getByRole('menuitem', { name: 'lee' })).toBeVisible();
  });

  test('says when there’s no one else', async () => {
    vi.mocked(fetchReviewerCandidates).mockResolvedValue([reviewer]);
    await renderRequests();
    await menuButton().click();

    await expect
      .element(page.getByRole('menuitem', { name: 'There is no one else to ask.' }))
      .toBeDisabled();
  });

  test('withdraws a request', async () => {
    await renderRequests();
    await page.getByRole('button', { name: /Remove/ }).click();

    expect(setReviewerRequest).toHaveBeenCalledWith(pullRequest, reviewer, false);
  });

  test('shows why it failed, with what the service said', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    vi.mocked(fetchReviewerCandidates).mockRejectedValue(
      new Error('x', { cause: { message: 'Forbidden by rule' } }),
    );
    await renderRequests();
    await menuButton().click();

    await expect
      .element(page.getByRole('menuitem', { name: /Couldn’t load the list/ }))
      .toBeDisabled();
    await userEvent.keyboard('{Escape}');
    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent(/Couldn’t load the list of people\. Forbidden by rule/);

    vi.mocked(setReviewerRequest).mockRejectedValue(
      createLocalizedError('x', 'workflow.review.not_allowed'),
    );
    await page.getByRole('button', { name: /Remove/ }).click();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('You can’t do that with this review.');
    consoleError.mockRestore();
  });
});
