import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { backendName } from '$lib/services/backends';
import { user } from '$lib/services/user/account.svelte';
import { unpublishedEntriesLoaded } from '$lib/services/workflow';
import { assetRequests } from '$lib/services/workflow/asset-branch';
import { changeSetRequests } from '$lib/services/workflow/change-set-state';
import { openReviewNotification } from '$lib/services/workflow/reviews/notifications';
import { reviewStates } from '$lib/services/workflow/reviews/state';
import { initTestConfig } from '$lib/test/config';
import { addEntry, author, reviewConfig, reviewer } from '$lib/test/review-ui';
import { createReview } from '$lib/test/reviews';

import NotificationsButton from './notifications-button.svelte';

vi.mock('$lib/services/workflow/reviews/notifications', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  openReviewNotification: vi.fn(),
}));

/**
 * Create the pull request of a change set or of asset files.
 * @param {number} number Number.
 * @param {string} branch Branch.
 * @returns {any} Pull request.
 */
const createRequest = (number, branch) => ({
  number,
  branch,
  title: 'Spring Launch',
  headSHA: 'abc',
  status: 'pending_review',
  author: reviewer,
  files: [{ path: 'a.png' }, { path: 'b.png' }],
  updatedDate: new Date(),
});

describe('NotificationsButton', () => {
  beforeEach(async () => {
    await initTestConfig(reviewConfig);
    backendName.current = 'github';
    user.account = /** @type {any} */ ({ login: author.login });
    unpublishedEntriesLoaded.current = true;
    reviewStates.current = {};
    assetRequests.current = [];
    changeSetRequests.current = [];
    addEntry();
  });

  test('says there are no notifications', async () => {
    await render(NotificationsButton, {});

    const button = page.getByRole('button', { name: 'Show Notifications', exact: true });

    await button.click();
    await expect.element(page.getByRole('menu', { name: 'Notifications' })).toBeVisible();
    await expect
      .element(page.getByRole('menuitem', { name: 'You have no notifications.' }))
      .toBeDisabled();
  });

  test('lists the changes and reviews requested, and opens one', async () => {
    await initTestConfig({
      ...reviewConfig,
      publish_mode: { type: 'editorial_workflow', change_sets: true },
    });
    assetRequests.current = [createRequest(8, 'cms/=assets/1')];
    changeSetRequests.current = [createRequest(9, 'cms/=changes/spring-3f2a')];

    const requestedReviewers = [{ login: author.login, name: author.name }];

    reviewStates.current = {
      7: { reviews: [createReview('Jane', 'changes_requested')], requestedReviewers: [] },
      8: { reviews: [], requestedReviewers },
      9: { reviews: [], requestedReviewers },
    };

    await render(NotificationsButton, {});
    await page.getByRole('button', { name: /^Show Notifications \(.*3.*\)$/ }).click();

    const items = page.getByRole('menuitem');

    await expect.element(items.nth(0)).toMatchTextContent(/Changes requested by .*Jane/);
    await expect.element(items.nth(0)).toMatchTextContent(/Hello there/);
    await expect.element(items.nth(1)).toMatchTextContent(/Your review is requested/);
    await expect.element(items.nth(1)).toMatchTextContent(/2.* files/);
    await expect.element(items.nth(2)).toMatchTextContent(/Spring Launch/);

    await items.nth(0).click();
    expect(openReviewNotification).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'changes_requested-7' }),
    );
  });

  test('is not shown without a review stage', async () => {
    await initTestConfig({ ...reviewConfig, publish_mode: 'simple' });

    const { container } = await render(NotificationsButton, {});

    expect(container.querySelector('button')).toBeNull();
  });
});
