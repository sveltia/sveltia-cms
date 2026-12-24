import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getUnpublishedEntryById } from '$lib/services/workflow';

import { getUnmovedEntry } from './recheck';

vi.mock('$lib/services/workflow', () => ({ getUnpublishedEntryById: vi.fn() }));

/**
 * Create an unpublished entry.
 * @param {string} status Workflow status.
 * @returns {any} Entry.
 */
const createEntry = (status) => ({ id: 'a', workflow: { status } });

describe('getUnmovedEntry()', () => {
  const entry = createEntry('draft');

  beforeEach(() => {
    vi.mocked(getUnpublishedEntryById).mockReturnValue(undefined);
  });

  test('returns the entry as it is now', () => {
    const current = createEntry('draft');

    vi.mocked(getUnpublishedEntryById).mockReturnValue(current);
    expect(getUnmovedEntry(entry)).toBe(current);
    expect(getUnpublishedEntryById).toHaveBeenCalledWith('a');
  });

  test('returns nothing for an entry that’s gone', () => {
    expect(getUnmovedEntry(entry)).toBeUndefined();
  });

  test('returns nothing for an entry that has changed stage', () => {
    vi.mocked(getUnpublishedEntryById).mockReturnValue(createEntry('pending_review'));
    expect(getUnmovedEntry(entry)).toBeUndefined();
  });
});
