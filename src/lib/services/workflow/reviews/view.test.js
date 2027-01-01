import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createLocalizedError } from '$lib/services/backends/git/shared/errors';
import { PUBLISH_REFUSED } from '$lib/services/backends/git/shared/publish-refusal';
import { submitEntryReview } from '$lib/services/workflow/operations';
import { resetReviews, reviewActivities, reviewStates } from '$lib/services/workflow/reviews/state';
import {
  createReviewRevision,
  getAuthorLabel,
  getChangesRequestedMessage,
  getFieldName,
  getFieldTarget,
  getHostMessage,
  getLocalePath,
  getReviewErrorMessage,
  getReviewVisibility,
  getWholePath,
  submitFromEditor,
  VERDICTS,
} from '$lib/services/workflow/reviews/view';
import { getStageOfEntry, getStagesOfEntry } from '$lib/services/workflow/stages';
import { canMoveToStatus } from '$lib/services/workflow/validate';

vi.mock('@sveltia/i18n', () => ({
  _: vi.fn((key, options) => (options ? `${key} ${JSON.stringify(options.values)}` : key)),
}));
vi.mock('$lib/services/contents/i18n', () => ({
  getLocaleName: vi.fn(() => 'French'),
  getListFormatter: vi.fn(() => ({
    /**
     * Join the items.
     * @param {string[]} list Items.
     * @returns {string} List.
     */
    format: (list) => list.join(', '),
  })),
}));
vi.mock('$lib/services/workflow/errors', () => ({
  getWorkflowErrorMessage: vi.fn((ex, fallback) => fallback),
}));
vi.mock('$lib/services/workflow/operations', () => ({ submitEntryReview: vi.fn() }));
vi.mock('$lib/services/workflow/stages', () => ({
  getStageOfEntry: vi.fn(),
  getStagesOfEntry: vi.fn(),
}));
vi.mock('$lib/services/workflow/validate', () => ({ canMoveToStatus: vi.fn() }));

describe('workflow/reviews/view', () => {
  beforeEach(() => {
    vi.mocked(getStageOfEntry).mockReturnValue('pending_review');
    vi.mocked(getStagesOfEntry).mockReturnValue(['draft', 'pending_review', 'pending_publish']);
    vi.mocked(canMoveToStatus).mockResolvedValue(true);
  });

  test('has an icon and label for each verdict', () => {
    expect(Object.keys(VERDICTS)).toEqual(['approved', 'changes_requested', 'commented']);
  });

  test('labels the author', () => {
    expect(getAuthorLabel(undefined)).toBe('workflow.review.unknown_author');
    expect(getAuthorLabel({ name: 'Jane', login: 'jane' })).toBe('Jane');
    expect(getAuthorLabel({ name: 'Jane', login: 'jane', via: 'bot' })).toBe(
      'workflow.review.author_via {"name":"Jane","login":"bot"}',
    );
  });

  test('says who asked for changes', () => {
    expect(
      getChangesRequestedMessage({ names: ['Jane', ''], updatedSince: false, locale: 'en' }),
    ).toBe('workflow.review.changes_requested_by {"names":"Jane, workflow.review.unknown_author"}');
    expect(getChangesRequestedMessage({ names: ['Jane'], updatedSince: true, locale: 'en' })).toBe(
      'workflow.review.changes_requested_by_updated {"names":"Jane"}',
    );
  });

  test('finds the field of a comment only if it can be shown', () => {
    const draft = /** @type {any} */ ({
      currentLocales: { en: true, fr: false },
      currentValues: { en: { title: 'A', 'list.0.name': 'B' }, fr: { title: 'A' } },
      originalEntry: { locales: { en: { path: 'a.md' }, fr: { path: 'a.md' } } },
    });

    const comment = { path: 'a.md', locale: 'en', field: 'title' };

    expect(getFieldTarget(draft, comment)).toEqual({ locale: 'en', keyPath: 'title' });
    expect(getFieldTarget(draft, { ...comment, field: 'list.0' })).toEqual({
      locale: 'en',
      keyPath: 'list.0',
    });
    expect(getFieldTarget(draft, { ...comment, field: 'gone' })).toBeUndefined();
    expect(getFieldTarget(draft, { ...comment, path: 'other.md' })).toBeUndefined();
    expect(getFieldTarget(draft, { ...comment, locale: 'fr' })).toBeUndefined();
    expect(getFieldTarget(draft, { path: 'a.md' })).toBeUndefined();
    expect(getFieldTarget(draft, { path: 'a.md', locale: 'en' })).toBeUndefined();
    expect(getFieldTarget(undefined, comment)).toBeUndefined();
    expect(
      getFieldTarget({ ...draft, originalEntry: undefined, currentValues: {} }, comment),
    ).toBeUndefined();
  });

  test('names a field with its language, and keeps the path of the locale', () => {
    expect(getFieldName('Title', 'fr', ['en'])).toBe('Title');
    expect(getFieldName('Title', 'fr', ['en', 'fr'])).toBe('Title (French)');

    const entry = /** @type {any} */ ({ locales: { en: { path: 'a.md' } } });

    expect(getLocalePath(entry, 'en', 'b.md')).toBe('a.md');
    expect(getLocalePath(entry, 'fr', 'b.md')).toBe('b.md');
  });

  test('gets the path of a comment on a whole file', () => {
    const entry = /** @type {any} */ ({
      locales: { en: { path: 'en.md' }, fr: { path: 'fr.md' } },
    });

    expect(getWholePath(entry, 'fr')).toBe('fr.md');
    // Without the default locale
    expect(getWholePath(entry, 'de')).toBe('en.md');
  });

  test('wraps an entry in a revision', () => {
    const entry = /** @type {any} */ ({ id: 'a' });

    expect(createReviewRevision(entry)).toEqual({
      entry,
      files: {},
      deleted: false,
      unparsable: false,
    });
  });

  test('gets the message of a failure', () => {
    const moved = new Error('Moved failed', { cause: { reviewSubmitted: true } });

    expect(getReviewErrorMessage(moved, 'x')).toBe('Moved failed');
    expect(getReviewErrorMessage(new Error(PUBLISH_REFUSED), 'x')).toBe('x');
    expect(getReviewErrorMessage(undefined, 'y')).toBe('y');
  });

  test('gets what the service said', () => {
    expect(getHostMessage(new Error('a', { cause: { message: 'Not allowed' } }))).toBe(
      'Not allowed',
    );
    expect(getHostMessage(createLocalizedError('a', 'b'))).toBe('');
    expect(getHostMessage(new Error('a', { cause: { status: 1 } }))).toBe('');
    expect(getHostMessage(undefined)).toBe('');
  });

  describe('submitFromEditor', () => {
    const args = /** @type {any} */ ({ entry: {}, draft: {}, reviewedHeadSHA: 'abc' });

    test('submits the review', async () => {
      await submitFromEditor({ ...args, verdict: 'approved', summary: 'OK' });

      expect(canMoveToStatus).toHaveBeenCalled();
      expect(submitEntryReview).toHaveBeenCalledWith({
        entry: {},
        verdict: 'approved',
        reviewedHeadSHA: 'abc',
        summary: 'OK',
      });
    });

    test('refuses to approve an incomplete entry that would move', async () => {
      vi.mocked(canMoveToStatus).mockResolvedValue(false);

      await expect(submitFromEditor({ ...args, verdict: 'approved' })).rejects.toThrow(
        'The entry is incomplete.',
      );
      expect(submitEntryReview).not.toHaveBeenCalled();
    });

    test('doesn’t check an entry that stays where it is', async () => {
      vi.mocked(getStageOfEntry).mockReturnValue('pending_publish');
      await submitFromEditor({ ...args, verdict: 'approved' });
      vi.mocked(getStageOfEntry).mockReturnValue('draft');
      vi.mocked(getStagesOfEntry).mockReturnValue(['draft', 'pending_review']);
      await submitFromEditor({ ...args, verdict: 'approved' });
      await submitFromEditor({ ...args, verdict: 'commented' });

      expect(canMoveToStatus).not.toHaveBeenCalled();
      expect(submitEntryReview).toHaveBeenCalledTimes(3);
    });
  });
});

describe('getReviewVisibility()', () => {
  const pullRequest = /** @type {any} */ ({ number: 1 });
  const base = { reviews: [], requestedReviewers: [] };

  beforeEach(() => {
    resetReviews();
  });

  test('goes by the state, and the activity once loaded', () => {
    expect(getReviewVisibility(pullRequest)).toBe('unknown');

    reviewStates.current = { 1: { ...base, isPublic: true } };
    expect(getReviewVisibility(pullRequest)).toBe('public');

    reviewActivities.current = { 1: { status: 'loading' } };
    expect(getReviewVisibility(pullRequest)).toBe('public');

    reviewActivities.current = {
      1: { status: 'loaded', activity: { ...base, comments: [], threads: [], isPublic: false } },
    };
    expect(getReviewVisibility(pullRequest)).toBe('private');
    expect(getReviewVisibility({ ...pullRequest, number: undefined })).toBe('unknown');
  });
});
