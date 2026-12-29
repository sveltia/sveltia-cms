import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { highlightEditorField } from '$lib/services/contents/editor/fields';
import { user } from '$lib/services/user/account.svelte';
import { allUnpublishedEntries } from '$lib/services/workflow';
import { loadReviewActivity } from '$lib/services/workflow/operations';
import { loadBranchAuthor } from '$lib/services/workflow/reviews/branch-author';
import { buildReviewBody } from '$lib/services/workflow/reviews/records';
import { reviewActivities } from '$lib/services/workflow/reviews/state';
import { initTestConfig, setEntries } from '$lib/test/config';
import { renderWithDraft } from '$lib/test/draft';
import {
  addEntry,
  createDraft,
  createItem,
  publishedEntry,
  reviewConfig,
  setActivity,
} from '$lib/test/review-ui';

import ReviewPanelBody from './review-panel-body.svelte';

vi.mock('$lib/services/workflow/operations', () => ({
  loadReviewActivity: vi.fn(async () => undefined),
  submitEntryReview: vi.fn(),
}));
vi.mock('$lib/services/workflow/reviews/branch-author', () => ({
  isAssumedBranchAuthor: vi.fn(() => false),
  loadBranchAuthor: vi.fn(),
}));
vi.mock('$lib/services/contents/editor/fields', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  highlightEditorField: vi.fn(),
}));

const review = createItem('r1', {
  verdict: 'commented',
  body: buildReviewBody({
    verdict: 'commented',
    comments: [
      {
        id: 'c1',
        path: publishedEntry.locales._default.path,
        locale: '_default',
        field: 'title',
        label: 'Title',
        body: 'Too short',
      },
      {
        id: 'c2',
        path: publishedEntry.locales._default.path,
        locale: '_default',
        field: 'gone',
        label: 'Gone',
        body: 'Removed',
      },
    ],
  }),
});

/**
 * Get a button by its exact name.
 * @param {string} name Name.
 * @returns {any} Locator.
 */
const button = (name) => page.getByRole('button', { name, exact: true });

/**
 * Render the panel.
 * @param {object} [options] Options.
 * @param {any} [options.entry] Entry.
 * @param {Record<string, any>} [options.props] Props.
 * @returns {Promise<any>} Draft state.
 */
const renderPanel = async ({ entry = addEntry(), props = {} } = {}) => {
  const { entryDraft } = await renderWithDraft(ReviewPanelBody, {
    draft: createDraft(entry),
    props,
  });

  return entryDraft;
};

describe('ReviewPanelBody', () => {
  beforeEach(async () => {
    await initTestConfig(reviewConfig);
    setEntries([publishedEntry]);
    user.account = /** @type {any} */ ({ login: 'bob' });
    reviewActivities.current = {};
    setActivity({ reviews: [review] });
  });

  test('offers to review, ask others and follow the conversation', async () => {
    await renderPanel();

    await expect.element(button('Review')).toBeEnabled();
    await expect.element(button('Request Review')).toBeVisible();
    await expect.element(page.getByText('Too short')).toBeVisible();
    expect(loadReviewActivity).toHaveBeenCalled();
    expect(loadBranchAuthor).toHaveBeenCalled();

    await button('Review').click();

    const dialog = page.getByRole('dialog', { name: 'Review' });

    await expect.element(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect.element(dialog).not.toBeInTheDocument();
  });

  test('disables the button while there are unsaved changes', async () => {
    const entryDraft = await renderPanel();

    entryDraft.current.currentValues._default.title = 'Changed';

    await expect.element(button('Review')).toBeDisabled();
    await expect
      .element(button('Review'))
      .toHaveAccessibleDescription('Save your changes before reviewing.');
  });

  test('jumps to the field of a comment that is still there', async () => {
    const onSelectField = vi.fn();

    await renderPanel({ props: { onSelectField } });
    await button('Go to \u2068Title\u2069').click();

    expect(onSelectField).toHaveBeenCalledWith({ locale: '_default', keyPath: 'title' });
    expect(button('Go to \u2068Gone\u2069').query()).toBeNull();
  });

  test('highlights the field in the editor by default', async () => {
    await renderPanel();
    await button('Go to \u2068Title\u2069').click();

    expect(highlightEditorField).toHaveBeenCalledWith({ locale: '_default', keyPath: 'title' });
  });

  test('has no button for a pending deletion', async () => {
    await renderPanel({ entry: addEntry({ status: 'pending_deletion' }) });

    await expect.element(page.getByText('Too short')).toBeVisible();
    expect(button('Review').query()).toBeNull();
    expect(button('Request Review').query()).toBeNull();
  });

  test('says there’s nothing to review without a pull request', async () => {
    const entry = addEntry();

    await renderPanel({ entry });
    allUnpublishedEntries.current = [];

    await expect.element(page.getByText('There’s nothing to review.')).toBeVisible();
    await renderPanel({ entry: addEntry({ pullRequest: { number: undefined } }) });
    expect(button('Review').query()).toBeNull();
  });

  test('renders nothing without a draft', async () => {
    await renderWithDraft(ReviewPanelBody, { draft: /** @type {any} */ (null) });

    await expect.element(page.getByText('There’s nothing to review.')).toBeVisible();
  });
});
