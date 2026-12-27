import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { backendName } from '$lib/services/backends';
import { user } from '$lib/services/user/account.svelte';
import { openNewTab } from '$lib/services/utils/window';
import {
  addReviewComment,
  loadReviewActivity,
  replyToComment,
  replyToThread,
  resolveComment,
  resolveThread,
} from '$lib/services/workflow/operations';
import { buildReviewBody } from '$lib/services/workflow/reviews/records';
import { reviewActivities } from '$lib/services/workflow/reviews/state';
import { initTestConfig } from '$lib/test/config';
import { createItem, reviewConfig, setActivity } from '$lib/test/review-ui';

import ReviewTimeline from './review-timeline.svelte';

vi.mock('$lib/services/workflow/operations', () => ({
  addReviewComment: vi.fn(),
  loadReviewActivity: vi.fn(),
  replyToComment: vi.fn(),
  replyToThread: vi.fn(),
  resolveComment: vi.fn(),
  resolveThread: vi.fn(),
}));
vi.mock('$lib/services/utils/window', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  openNewTab: vi.fn(),
}));

const pullRequest = /** @type {any} */ ({ number: 7, branch: 'cms/posts/hello', headSHA: 'abc' });

const all = /** @type {any} */ ({
  canComment: true,
  canRequestChanges: true,
  canApprove: true,
  canRequestReviewers: true,
  isAuthor: false,
});

const readonly = /** @type {any} */ ({ ...all, canComment: false });

const comments = [
  {
    id: 'c1',
    path: 'content/posts/hello.md',
    locale: '_default',
    field: 'title',
    label: 'Title',
    body: 'Too short',
  },
  { id: 'c2', path: 'content/posts/hello.md', label: 'Whole entry', body: 'Nice' },
];

const review = createItem('r1', {
  verdict: 'changes_requested',
  dismissed: true,
  commitSHA: 'old',
  body: buildReviewBody({
    verdict: 'changes_requested',
    commit: 'old',
    summary: 'Please **fix**',
    comments,
  }),
});

const thread = {
  id: 't1',
  path: 'content/posts/hello.md',
  line: 3,
  resolved: false,
  canReply: true,
  canResolve: true,
  comments: [createItem('t1c', { body: 'Typo here', url: 'https://example.com/t1' })],
};

/**
 * Render the timeline.
 * @param {object} [props] Props to override.
 * @returns {Promise<any>} Result.
 */
const renderTimeline = (props = {}) =>
  render(ReviewTimeline, { pullRequest, permissions: all, ...props });

/**
 * Get a button by its exact name.
 * @param {string} name Name.
 * @returns {any} Locator.
 */
const button = (name) => page.getByRole('button', { name, exact: true });

describe('ReviewTimeline', () => {
  beforeEach(async () => {
    await initTestConfig(reviewConfig);
    user.account = /** @type {any} */ ({ login: 'bob' });
    backendName.current = 'github';
    reviewActivities.current = {};
    vi.mocked(loadReviewActivity).mockResolvedValue(undefined);
  });

  test('reads the activity and shows the states of loading', async () => {
    await renderTimeline({ permissions: readonly });

    expect(loadReviewActivity).toHaveBeenCalledWith(pullRequest, { force: false });

    reviewActivities.current = { 7: { status: 'loading' } };
    await expect.element(page.getByRole('status')).toHaveTextContent('Loading…');
    await expect.element(button('Refresh')).toBeDisabled();

    setActivity();
    await expect.element(page.getByRole('status')).toHaveTextContent('No reviews or comments yet.');

    await button('Refresh').click();
    expect(loadReviewActivity).toHaveBeenCalledWith(pullRequest, { force: true });

    setActivity({}, 'error');
    await expect
      .element(page.getByText('Couldn’t load the reviews.', { exact: false }))
      .toBeVisible();

    vi.mocked(loadReviewActivity).mockRejectedValueOnce(new Error('No chunk'));

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await button('Try Again').click();
    await expect.poll(() => consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
    expect(page.getByRole('textbox').query()).toBeNull();
  });

  test('lists reviews, comments and threads', async () => {
    setActivity({
      reviews: [review],
      comments: [
        createItem('g1', { body: 'General note', date: new Date('2026-12-21') }),
        createItem('g0', { body: 'Undated note', date: undefined, author: undefined }),
      ],
      threads: [thread],
    });

    const getFieldHandler = vi.fn((comment) => (comment.field ? vi.fn() : undefined));

    await renderTimeline({ getFieldHandler });

    await expect.element(page.getByText('Changes requested', { exact: false })).toBeVisible();
    await expect.element(page.getByText('Outdated')).toBeVisible();
    await expect.element(page.getByText('Dismissed')).toBeVisible();
    await expect.element(page.getByText('General note')).toBeVisible();
    await expect.element(page.getByText(/content\/posts\/hello\.md.*, line/)).toBeVisible();
    await expect.element(page.getByText('fix', { exact: true })).toBeVisible();
    await expect.element(button('Go to \u2068Title\u2069')).toBeVisible();
    await expect.element(page.getByText('Whole entry', { exact: true })).toBeVisible();
    expect(button('Go to \u2068Whole entry\u2069').query()).toBeNull();
    await expect.element(page.getByRole('list').first()).toBeVisible();
  });

  test('jumps to a field', async () => {
    const jump = vi.fn();

    setActivity({ reviews: [review] });
    await renderTimeline({ getFieldHandler: vi.fn(() => jump) });

    await button('Go to \u2068Title\u2069').click();
    expect(jump).toHaveBeenCalledOnce();
  });

  test('replies to and resolves a field comment', async () => {
    setActivity({ reviews: [review] });
    await renderTimeline();

    await button('Reply').first().click();

    const box = page.getByRole('textbox', { name: 'Your reply' });

    await expect.element(box).toHaveFocus();
    await button('Cancel').click();
    await expect.element(box).not.toBeInTheDocument();

    await button('Reply').first().click();
    await box.fill('Done');
    await button('Reply').first().click();
    expect(replyToComment).toHaveBeenCalledWith(pullRequest, 'c1', 'Done');
    await expect.element(box).not.toBeInTheDocument();

    await button('Resolve').first().click();
    expect(resolveComment).toHaveBeenCalledWith(
      pullRequest,
      expect.objectContaining({ id: 'c1' }),
      true,
    );

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    vi.mocked(resolveComment).mockRejectedValueOnce(new Error('x'));
    await button('Resolve').first().click();
    await expect
      .element(page.getByText('Couldn’t post the comment.', { exact: false }))
      .toBeVisible();
    consoleError.mockRestore();
  });

  test('collapses a resolved field comment, which can be reopened', async () => {
    setActivity({
      reviews: [review],
      comments: [
        createItem('g2', {
          body: '<!-- sveltia-cms:resolve {"to":"c1","resolved":true} -->\nResolved: Title',
          date: new Date('2026-12-21'),
        }),
        createItem('g3', {
          body: '<!-- sveltia-cms:reply {"to":"c1"} -->\nI replied',
          date: new Date('2026-12-21'),
        }),
      ],
    });

    await renderTimeline({ getFieldHandler: vi.fn(() => vi.fn()) });

    const disclosure = button('Resolved: \u2068Title\u2069');

    await expect.element(disclosure).toHaveAttribute('aria-expanded', 'false');
    await disclosure.click();
    await expect.element(page.getByText('I replied')).toBeVisible();
    await expect.element(button('Go to \u2068Title\u2069')).toBeVisible();
    await button('Reopen').click();
    expect(resolveComment).toHaveBeenCalledWith(
      pullRequest,
      expect.objectContaining({ id: 'c1' }),
      false,
    );
  });

  test('shows a resolved comment without a link', async () => {
    setActivity({
      reviews: [review],
      comments: [
        createItem('g2', {
          body: '<!-- sveltia-cms:resolve {"to":"c1","resolved":true} -->\nResolved: Title',
          date: new Date('2026-12-21'),
        }),
      ],
    });
    await renderTimeline({ permissions: readonly });

    await button('Resolved: \u2068Title\u2069').click();
    await expect.element(page.getByText('Too short')).toBeVisible();
    expect(button('Go to \u2068Title\u2069').query()).toBeNull();
    expect(button('Reply').query()).toBeNull();
  });

  test('replies to and resolves a thread', async () => {
    setActivity({ threads: [thread] });
    await renderTimeline();

    await page.getByRole('textbox', { name: 'Your reply' }).fill('Fixed');
    await button('Reply').click();
    expect(replyToThread).toHaveBeenCalledWith(pullRequest, 't1', 'Fixed');

    await button('Resolve').click();
    expect(resolveThread).toHaveBeenCalledWith(pullRequest, 't1', true);

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    vi.mocked(resolveThread).mockRejectedValueOnce(new Error('x'));
    await button('Resolve').click();
    await expect
      .element(page.getByText('Couldn’t post the comment.', { exact: false }))
      .toBeVisible();
    consoleError.mockRestore();
  });

  test('links to the service for a thread that can’t be replied to', async () => {
    setActivity({
      threads: [
        { ...thread, resolved: true, canReply: false, line: undefined, path: undefined },
        { ...thread, id: 't2', canReply: false, canResolve: false, comments: [createItem('t2c')] },
      ],
    });
    backendName.current = undefined;
    await renderTimeline();

    await button('Resolved thread').click();
    await expect.element(button('Reopen')).toBeVisible();
    // The second thread has no URL to go to, and only one button
    expect(page.getByRole('link').elements()).toHaveLength(1);
    await page.getByRole('link').click();
    expect(openNewTab).toHaveBeenCalledWith('https://example.com/t1');
  });

  test('shows the location of a thread without a line', async () => {
    setActivity({ threads: [{ ...thread, line: undefined }] });
    await renderTimeline({ permissions: readonly });

    await expect.element(page.getByText('content/posts/hello.md')).toBeVisible();
    expect(button('Resolve').query()).toBeNull();
    expect(page.getByRole('textbox').query()).toBeNull();
  });

  test('adds a comment, keeping the text after a failure', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    setActivity();
    await renderTimeline();

    const box = page.getByRole('textbox', { name: 'Add a comment' });
    const add = button('Add Comment');

    await expect.element(add).toBeDisabled();
    await box.fill('Hi');
    vi.mocked(addReviewComment).mockRejectedValueOnce(new Error('x'));
    await add.click();
    await expect
      .element(page.getByText('Couldn’t post the comment.', { exact: false }))
      .toBeVisible();
    await expect.element(box).toHaveValue('Hi');

    await add.click();
    await expect.element(box).toHaveValue('');
    expect(addReviewComment).toHaveBeenCalledWith(pullRequest, 'Hi');
    consoleError.mockRestore();
  });
});
