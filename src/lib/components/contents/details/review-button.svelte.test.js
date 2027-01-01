import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { user } from '$lib/services/user/account.svelte';
import { env } from '$lib/services/user/env.svelte';
import { workflowServices } from '$lib/services/workflow/backend';
import { loadReviewActivity } from '$lib/services/workflow/operations';
import {
  isAssumedBranchAuthor,
  loadBranchAuthor,
} from '$lib/services/workflow/reviews/branch-author';
import { initTestConfig, setEntries } from '$lib/test/config';
import { renderWithDraft } from '$lib/test/draft';
import { addEntry, createDraft, publishedEntry, reviewConfig } from '$lib/test/review-ui';

import ReviewButton from './review-button.svelte';

vi.mock('$lib/services/workflow/operations', () => ({
  loadReviewActivity: vi.fn(async () => undefined),
  submitEntryReview: vi.fn(),
}));
vi.mock('$lib/services/workflow/reviews/branch-author', () => ({
  isAssumedBranchAuthor: vi.fn(() => false),
  loadBranchAuthor: vi.fn(),
}));

/**
 * Get the button.
 * @returns {any} Locator.
 */
const button = () => page.getByRole('button', { name: 'Review', exact: true });

/**
 * Render the button.
 * @param {Record<string, any>} [props] Props.
 * @returns {Promise<any>} Result.
 */
const renderButton = async (props = {}) => {
  const entry = props.entry ?? addEntry();

  return renderWithDraft(ReviewButton, { draft: createDraft(entry), props: { entry, ...props } });
};

describe('ReviewButton', () => {
  beforeEach(async () => {
    await initTestConfig(reviewConfig);
    setEntries([publishedEntry]);
    user.account = /** @type {any} */ ({ login: 'bob' });
    env.isSmallScreen = false;
    vi.mocked(loadReviewActivity).mockResolvedValue(undefined);
  });

  test('reads the reviews and opens the dialog', async () => {
    await renderButton();

    expect(loadReviewActivity).toHaveBeenCalled();
    expect(loadBranchAuthor).toHaveBeenCalled();
    expect(page.getByRole('dialog').query()).toBeNull();

    await button().click();

    const dialog = page.getByRole('dialog', { name: 'Review' });

    await expect.element(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
  });

  test('has no button on a small screen, but opens the dialog on request', async () => {
    env.isSmallScreen = true;

    const onClose = vi.fn();
    const { component } = await renderButton({ onClose });

    expect(button().query()).toBeNull();
    expect(component.isOffered()).toBe(true);
    component.open();

    const dialog = page.getByRole('dialog', { name: 'Review' });

    await expect.element(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  test('is disabled with unsaved changes', async () => {
    await renderButton({ modified: true });

    await expect.element(button()).toBeDisabled();
    await expect.element(button()).toHaveAttribute('title', 'Save your changes before reviewing.');
  });

  test('isn’t offered to the author', async () => {
    vi.mocked(isAssumedBranchAuthor).mockReturnValue(true);
    await renderButton({
      entry: addEntry({ pullRequest: { author: { login: 'bob', name: 'Bob' } } }),
    });

    expect(button().query()).toBeNull();
    vi.mocked(isAssumedBranchAuthor).mockReturnValue(false);
  });

  test('logs a failure to read the reviews or load the dialog', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const load = vi.spyOn(workflowServices, 'load').mockRejectedValueOnce(new Error('No chunk'));

    vi.mocked(loadReviewActivity).mockRejectedValueOnce(new Error('No chunk'));
    await renderButton();
    await expect.poll(() => consoleError).toHaveBeenCalledOnce();
    await button().click();
    await expect.poll(() => consoleError).toHaveBeenCalledTimes(2);
    expect(page.getByRole('dialog').query()).toBeNull();
    load.mockRestore();
    consoleError.mockRestore();
  });

  test('reads nothing without a pull request number', async () => {
    await renderButton({ entry: addEntry({ pullRequest: { number: undefined } }) });

    expect(loadReviewActivity).not.toHaveBeenCalled();
    expect(button().query()).toBeNull();
  });
});
