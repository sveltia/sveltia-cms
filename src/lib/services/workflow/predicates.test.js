import { describe, expect, test } from 'vitest';

import { getWorkflowFileEntries, isUnpublishedEntry } from '$lib/services/workflow/predicates';

describe('isUnpublishedEntry()', () => {
  test('tells an unpublished entry from a published one', () => {
    const entry = /** @type {any} */ ({ id: 'a', slug: 'a', subPath: 'a', locales: {} });

    expect(isUnpublishedEntry(entry)).toBe(false);
    expect(isUnpublishedEntry({ ...entry, workflow: undefined })).toBe(false);
    expect(isUnpublishedEntry({ ...entry, workflow: { status: 'draft' } })).toBe(true);
  });

  test('accepts a missing entry', () => {
    expect(isUnpublishedEntry(undefined)).toBe(false);
    expect(isUnpublishedEntry(null)).toBe(false);
  });
});

describe('getWorkflowFileEntries()', () => {
  const file = /** @type {any} */ ({ id: 'file' });

  test('lists the companion files the pull request holds', () => {
    const entry = /** @type {any} */ ({
      workflow: { companionFiles: [{ entry: file }, { entry: undefined }] },
    });

    expect(getWorkflowFileEntries(entry)).toEqual([file]);
  });

  test('returns nothing for an entry without any', () => {
    expect(getWorkflowFileEntries(/** @type {any} */ ({ workflow: {} }))).toEqual([]);
    expect(getWorkflowFileEntries(/** @type {any} */ ({ id: 'a' }))).toEqual([]);
  });
});
