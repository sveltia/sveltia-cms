import { describe, expect, test } from 'vitest';

import { removeByBranch, upsertByBranch } from './branch-list.js';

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
