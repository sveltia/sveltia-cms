import { createRawSnippet } from 'svelte';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { backend } from '$lib/services/backends';
import { user } from '$lib/services/user/account.svelte';
import { submitRequestReview } from '$lib/services/workflow/operations';
import { branchAuthors } from '$lib/services/workflow/reviews/branch-author';
import { ReviewDraft } from '$lib/services/workflow/reviews/draft.svelte';
import { requestDrafts, resetReviews } from '$lib/services/workflow/reviews/state';
import { initTestConfig } from '$lib/test/config';
import { setActivity } from '$lib/test/review-ui';

import RequestReview from './request-review.svelte';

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

const BRANCH = 'cms/=changes/spring';

vi.mock('$lib/services/backends', async (importOriginal) => ({
  ...(await importOriginal()),
  backend: { current: undefined },
}));

const move = vi.fn();
const onSubmitted = vi.fn();

const children = createRawSnippet(() => ({
  /**
   * Render a stand-in for the list of changes.
   * @returns {string} Markup.
   */
  render: () => '<p>The changes</p>',
}));

/**
 * Create a pull request.
 * @param {object} [extra] Extra properties.
 * @returns {any} Pull request.
 */
const createRequest = (extra = {}) => ({
  number: 7,
  branch: BRANCH,
  headSHA: 'abc',
  status: 'pending_review',
  files: [{ path: 'a.md' }],
  author: { login: 'ada', name: 'Ada' },
  updatedDate: new Date('2026-12-20'),
  ...extra,
});

/**
 * Render the review.
 * @param {object} [extra] Other props.
 * @returns {Promise<{ props: any, unmount: () => void }>} Props and unmounter.
 */
const renderReview = async (extra = {}) => {
  const props = $state({
    pullRequest: createRequest(),
    move,
    paths: ['a.md'],
    children,
    onSubmitted,
    ...extra,
  });

  const { unmount } = await render(RequestReview, props);

  return { props, unmount };
};

/**
 * Get a button by its exact name.
 * @param {string} name Name.
 * @returns {any} Locator.
 */
const button = (name) => page.getByRole('button', { name, exact: true });
/**
 * Get the Summary field.
 * @returns {any} Locator.
 */
const summaryBox = () => page.getByRole('textbox', { name: 'Summary' });

describe('RequestReview', () => {
  beforeEach(async () => {
    await initTestConfig({ publish_mode: 'editorial_workflow' });
    resetReviews();
    setActivity();
    user.account = /** @type {any} */ ({ login: 'bob' });
    vi.mocked(submitRequestReview).mockResolvedValue(undefined);
  });

  afterEach(() => {
    /** @type {any} */ (backend).current = undefined;
    branchAuthors.current = {};
  });

  test('shows the changes, the form and the conversation, and approves', async () => {
    await renderReview();

    await expect.element(page.getByText('The changes')).toBeVisible();
    await expect.element(page.getByRole('region', { name: 'Review' })).toBeVisible();
    await expect.element(page.getByText('Requested Reviewers')).toBeVisible();
    await expect.element(button('Comment')).toBeDisabled();
    await button('Approve').click();

    await vi.waitFor(() => expect(onSubmitted).toHaveBeenCalled());
    expect(submitRequestReview).toHaveBeenCalledWith(
      expect.objectContaining({
        verdict: 'approved',
        reviewedHeadSHA: 'abc',
        move,
        summary: '',
        comments: [],
        isBranchAuthor: false,
      }),
    );
  });

  test('keeps what has been written after leaving, and clears it once sent', async () => {
    const first = await renderReview();

    await userEvent.fill(summaryBox(), 'Looks fine');
    first.unmount();
    await renderReview();

    await expect.element(summaryBox()).toHaveValue('Looks fine');
    await button('Comment').click();
    await vi.waitFor(() => expect(onSubmitted).toHaveBeenCalled());
    await expect.element(summaryBox()).toHaveValue('');
    expect(requestDrafts.get(BRANCH)?.draft.summary).toBe('');
  });

  test('warns when the files have changed, and takes the latest on request', async () => {
    const draft = new ReviewDraft();

    draft.edit({ path: 'gone.md', label: 'Gone' });
    draft.comments['gone.md'].text = 'Old';
    draft.save('gone.md');
    draft.edit({ path: 'a.md', label: 'A' });
    draft.comments['a.md'].text = 'Kept';
    draft.save('a.md');
    requestDrafts.set(BRANCH, { draft, headSHA: 'old' });
    await renderReview();

    await expect.element(page.getByText(/files have been changed/)).toBeVisible();
    await expect.element(button('Approve')).toBeDisabled();
    await button('Show Latest Changes').click();
    await expect.element(button('Approve')).toBeEnabled();
    expect(Object.keys(draft.comments)).toEqual(['a.md']);
    expect(requestDrafts.get(BRANCH)?.headSHA).toBe('abc');
  });

  test('takes the latest commit when nothing has been written', async () => {
    requestDrafts.set(BRANCH, { draft: new ReviewDraft(), headSHA: 'old' });

    const { props } = await renderReview();

    await expect.element(page.getByText(/files have been changed/)).not.toBeInTheDocument();
    props.pullRequest = createRequest({ headSHA: 'def' });
    await expect.element(page.getByText(/files have been changed/)).toBeVisible();
  });

  test('keeps the text when sending fails, and starts afresh after a sent one', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    vi.mocked(submitRequestReview).mockRejectedValueOnce(
      new Error('Sent, but not moved.', { cause: { reviewSubmitted: true } }),
    );

    const first = await renderReview();

    await userEvent.fill(summaryBox(), 'Fix it');
    await button('Request Changes').click();
    await expect.element(page.getByText('Sent, but not moved.')).toBeVisible();
    await expect.element(button('Request Changes')).toBeDisabled();
    expect(onSubmitted).not.toHaveBeenCalled();
    first.unmount();
    await renderReview();
    await expect.element(summaryBox()).toHaveValue('');
    consoleError.mockRestore();
  });

  test('offers no verdicts while disabled, and no form to those who only read', async () => {
    const { props } = await renderReview({ disabled: true });

    await expect.element(button('Approve')).toBeDisabled();
    props.pullRequest = createRequest({ status: 'pending_deletion' });
    // A pending deletion can only be read
    await expect.element(page.getByRole('region', { name: 'Review' })).not.toBeInTheDocument();
    props.pullRequest = createRequest({ number: undefined });
    await expect.element(page.getByRole('region', { name: 'Review' })).not.toBeInTheDocument();
  });

  test('looks up the commits for a session posting through the bot account', async () => {
    const fetchPullRequestCommits = vi.fn(async () => ({
      headSHA: 'abc',
      commits: [{ sha: 'abc', authorEmails: ['ada@example.com'] }],
      complete: true,
    }));

    await initTestConfig({
      publish_mode: 'editorial_workflow',
      backend: { name: 'github', repo: 'me/site', auth_type: 'additions', base_url: 'https://a' },
    });
    /** @type {any} */ (backend).current = { workflow: { fetchPullRequestCommits } };
    user.account = /** @type {any} */ ({ login: 'bot', email: 'me@example.com' });
    await renderReview();

    await vi.waitFor(() => expect(fetchPullRequestCommits).toHaveBeenCalledOnce());
    await expect.element(button('Approve')).toBeEnabled();
  });
});
