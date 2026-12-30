import { describe, expect, test } from 'vitest';

import { applyMovedRequest, removeByBranch, upsertByBranch } from './branch-list.js';

/**
 * Get the branch of an item.
 * @param {{ branch: string }} item Item.
 * @returns {string} Branch.
 */
const getBranch = ({ branch }) => branch;

describe('workflow/branch-list', () => {
  test('appends an item of a new branch', () => {
    const a = { branch: 'a', n: 1 };
    const b = { branch: 'b', n: 2 };

    expect(upsertByBranch([a], b, getBranch)).toEqual([a, b]);
  });

  test('replaces the item of a known branch in place', () => {
    const a = { branch: 'a', n: 1 };
    const b = { branch: 'b', n: 2 };
    const a2 = { branch: 'a', n: 3 };

    expect(upsertByBranch([a, b], a2, getBranch)).toEqual([a2, b]);
  });

  test('removes the items of a branch', () => {
    const a = { branch: 'a' };
    const b = { branch: 'b' };

    expect(removeByBranch([a, b], 'a', getBranch)).toEqual([b]);
  });
});

describe('applyMovedRequest()', () => {
  const latest = /** @type {any} */ ({
    branch: 'a',
    status: 'draft',
    headSHA: 'new',
    files: [{ path: 'new.md' }],
    title: 'Title',
  });

  const other = /** @type {any} */ ({ branch: 'b' });
  const updated = /** @type {any} */ ({ branch: 'a', number: 2, headSHA: 'old', files: [] });

  test('takes the update, but keeps the head and files of the list', () => {
    expect(applyMovedRequest([latest, other], 'a', updated, 'pending_review')).toEqual([
      { ...latest, number: 2, status: 'pending_review' },
      other,
    ]);
  });

  test('takes the head of the update when the item has none', () => {
    const item = /** @type {any} */ ({ branch: 'a', files: [] });

    expect(applyMovedRequest([item], 'a', updated, 'pending_review')[0].headSHA).toBe('old');
  });

  test('doesn’t add back an item that has been removed', () => {
    expect(applyMovedRequest([other], 'a', updated, 'pending_review')).toEqual([other]);
  });
});
