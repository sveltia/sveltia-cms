import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getAdditions } from '$lib/services/app/additions';
import { isTakenBack, isUnscheduledByMove } from '$lib/services/workflow/schedule';

vi.mock('$lib/services/app/additions', () => ({ getAdditions: vi.fn() }));

const getEntrySchedule = vi.fn();
/**
 * Create an unpublished entry.
 * @param {string} status Status.
 * @returns {any} Entry.
 */
const createEntry = (status) => ({ workflow: { status, pullRequest: { number: 7 } } });

beforeEach(() => {
  vi.mocked(getAdditions).mockReturnValue(/** @type {any} */ ({ getEntrySchedule }));
  getEntrySchedule.mockReturnValue({ status: 'pending' });
});

describe('isTakenBack', () => {
  test.each([
    ['pending_publish', 'pending_review', true],
    ['pending_publish', 'draft', true],
    ['pending_review', 'draft', true],
    ['draft', 'draft', false],
    ['draft', 'pending_publish', false],
    // A removal isn’t a stage
    ['pending_publish', 'pending_deletion', false],
    ['pending_deletion', 'draft', false],
  ])('tells whether %s to %s goes back: %s', (from, to, expected) => {
    expect(isTakenBack(/** @type {any} */ (from), /** @type {any} */ (to))).toBe(expected);
  });
});

describe('isUnscheduledByMove', () => {
  test.each(['draft', 'pending_review'])(
    'is true for a scheduled entry taken back to %s',
    (status) => {
      expect(isUnscheduledByMove(createEntry('pending_publish'), /** @type {any} */ (status))).toBe(
        true,
      );
    },
  );

  test('is true for an entry scheduled from an earlier stage', () => {
    expect(isUnscheduledByMove(createEntry('pending_review'), 'draft')).toBe(true);
  });

  test('is false for a move forward', () => {
    expect(isUnscheduledByMove(createEntry('draft'), 'pending_publish')).toBe(false);
  });

  test('is false for an entry that isn’t scheduled, or once its schedule is done', () => {
    getEntrySchedule.mockReturnValueOnce(undefined).mockReturnValueOnce({ status: 'failed' });

    expect(isUnscheduledByMove(createEntry('pending_publish'), 'draft')).toBe(false);
    expect(isUnscheduledByMove(createEntry('pending_publish'), 'draft')).toBe(false);
  });

  test('is false without Sveltia CMS Additions', () => {
    vi.mocked(getAdditions).mockReturnValue(undefined);

    expect(isUnscheduledByMove(createEntry('pending_publish'), 'draft')).toBe(false);
  });
});
