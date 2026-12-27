import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { allAssets } from '$lib/services/assets/state';
import { user } from '$lib/services/user/account.svelte';
import { moveAssetRequest } from '$lib/services/workflow/asset-requests';
import { submitRequestReview } from '$lib/services/workflow/operations';
import { ReviewDraft } from '$lib/services/workflow/reviews/draft.svelte';
import { buildReviewBody } from '$lib/services/workflow/reviews/records';
import { requestDrafts, resetReviews } from '$lib/services/workflow/reviews/state';
import { initTestConfig } from '$lib/test/config';
import { createItem, setActivity } from '$lib/test/review-ui';
import { getShownToastText, waitForToastsToHide } from '$lib/test/toast';

import AssetReviewDialog from './asset-review-dialog.svelte';

vi.mock('$lib/services/workflow/asset-requests', () => ({ moveAssetRequest: vi.fn() }));
vi.mock('$lib/services/workflow/operations', () => ({
  addReviewComment: vi.fn(),
  fetchReviewerCandidates: vi.fn(),
  loadReviewActivity: vi.fn(),
  replyToComment: vi.fn(),
  replyToThread: vi.fn(),
  resolveComment: vi.fn(),
  resolveThread: vi.fn(),
  setReviewerRequest: vi.fn(),
  submitRequestReview: vi.fn(),
}));

const BRANCH = 'cms/=assets/aaaa1111';

/** @type {any} */
const request = {
  number: 7,
  branch: BRANCH,
  status: 'pending_review',
  headSHA: 'abc',
  author: { login: 'ada', name: 'Ada' },
  updatedDate: new Date('2026-12-20'),
  files: [
    { path: 'static/a.png' },
    { path: 'static/b.pdf', deleted: true },
    { path: '.sveltia/media/static/c.png.json', text: '{"alt":"Cat"}' },
    { path: '.sveltia/media/static/d.png.json' },
  ],
};

/**
 * Create an asset.
 * @param {string} path Path.
 * @param {string} [branch] Workflow branch.
 * @returns {any} Asset.
 */
const createAsset = (path, branch) => ({
  path,
  name: path.split('/').pop(),
  kind: 'document',
  size: 1,
  ...(branch ? { workflow: { branch } } : {}),
});

/**
 * Get a button of the dialog by its exact name.
 * @param {string} name Name.
 * @returns {any} Locator.
 */
const button = (name) =>
  page.getByRole('dialog', { name: 'Review' }).getByRole('button', { name, exact: true });

describe('AssetReviewDialog', () => {
  beforeEach(async () => {
    await initTestConfig({ publish_mode: 'editorial_workflow' });
    resetReviews();
    setActivity();
    user.account = /** @type {any} */ ({ login: 'bob' });
    allAssets.current = [
      createAsset('static/a.png', BRANCH),
      createAsset('static/a.png'),
      createAsset('static/b.pdf'),
    ];
    vi.mocked(submitRequestReview).mockImplementation(async ({ move }) => {
      await move('pending_publish', { reviewBody: 'Good' });
    });
  });

  afterEach(async () => {
    await waitForToastsToHide();
    allAssets.current = [];
  });

  test('lists what is changed, with the kind and a comment button for each', async () => {
    await render(AssetReviewDialog, { open: true, request });

    const list = page.getByRole('list', { name: 'Changes' });

    await expect.element(list.getByText('a.png', { exact: true })).toBeVisible();
    await expect.element(list.getByText('Uploaded')).toBeVisible();
    await expect.element(list.getByText('Deleted')).toBeVisible();
    await expect.element(list.getByText('Metadata changed').first()).toBeVisible();
    await expect.element(button('Comment on \u2068a.png\u2069')).toBeVisible();
    await expect.element(button('Comment on \u2068d.png\u2069')).toBeVisible();
    await list.getByText(/Metadata of.*c\.png/).click();
    await expect.element(list.getByText('{"alt":"Cat"}')).toBeVisible();
    await list.getByText(/Metadata of.*d\.png/).click();
    await expect.element(list.getByText(/contents aren’t available/)).toBeVisible();
    await button('Comment on \u2068a.png\u2069').click();
    await expect
      .element(page.getByRole('textbox', { name: 'Comment on \u2068a.png\u2069' }))
      .toBeVisible();
  });

  test('goes to the file a comment is on, if it’s still changed', async () => {
    setActivity({
      reviews: [
        createItem('r1', {
          verdict: 'commented',
          body: buildReviewBody({
            verdict: 'commented',
            commit: 'abc',
            summary: '',
            comments: [
              { id: 'c1', path: 'static/b.pdf', label: 'b.pdf', body: 'Keep it' },
              { id: 'c2', path: 'static/gone.png', label: 'gone.png', body: 'Where' },
            ],
          }),
        }),
      ],
    });
    await render(AssetReviewDialog, { open: true, request });

    await expect.element(button('Go to \u2068gone.png\u2069')).not.toBeInTheDocument();
    await button('Go to \u2068b.pdf\u2069').click();
    await vi.waitFor(() =>
      expect(document.activeElement?.getAttribute('data-path')).toBe('static/b.pdf'),
    );
  });

  test('approves, moving the files, and closes', async () => {
    await render(AssetReviewDialog, { open: true, request });
    await button('Approve').click();

    await vi.waitFor(() =>
      expect(moveAssetRequest).toHaveBeenCalledWith(request, 'pending_publish', {
        reviewBody: 'Good',
      }),
    );
    await expect.poll(() => getShownToastText()).toContain('Your review has been submitted.');
    await expect.element(page.getByRole('dialog', { name: 'Review' })).not.toBeInTheDocument();
  });

  test('drops the comments on files no longer changed once the latest are shown', async () => {
    const draft = new ReviewDraft();

    draft.edit({ path: 'static/gone.png', label: 'gone.png' });
    draft.comments['static/gone.png'].text = 'Old';
    draft.save('static/gone.png');
    requestDrafts.set(BRANCH, { draft, headSHA: 'old' });
    await render(AssetReviewDialog, { open: true, request });

    await button('Show Latest Changes').click();
    expect(Object.keys(draft.comments)).toEqual([]);
  });

  test('shows nothing without a request', async () => {
    await render(AssetReviewDialog, { open: true });

    await expect.element(page.getByRole('dialog', { name: 'Review' })).toBeVisible();
    await expect.element(page.getByRole('list', { name: 'Changes' })).not.toBeInTheDocument();
  });
});
