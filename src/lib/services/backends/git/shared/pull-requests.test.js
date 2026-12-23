import { describe, expect, test } from 'vitest';

import {
  getPullRequestDescription,
  PULL_REQUEST_DESCRIPTION,
} from '$lib/services/backends/git/shared/pull-request-helpers';
import { getDeletionGroup } from '$lib/services/backends/git/shared/pull-requests';

describe('getDeletionGroup()', () => {
  const RECORD = '<!-- sveltia-cms:deletion-group=group-1 -->';
  /**
   * Get the deletion group recorded in the given description.
   * @param {string | undefined} description Description.
   * @returns {string | undefined} Deletion group ID.
   */
  const read = (description) => getDeletionGroup(/** @type {any} */ ({ number: 1, description }));

  test('reads the group back from the description', () => {
    expect(read(getPullRequestDescription('group-1'))).toBe('group-1');
    expect(read(PULL_REQUEST_DESCRIPTION)).toBeUndefined();
    expect(read('')).toBeUndefined();
    // An Open Authoring draft, which has no pull request to carry a description
    expect(read(undefined)).toBeUndefined();
    // Anything but a plain ID isn’t taken as one
    expect(read('<!-- sveltia-cms:deletion-group=a b -->')).toBeUndefined();
  });

  test('reads the first record of a description carrying more than one', () => {
    expect(read(`Edited\n\n${RECORD}\n\n<!-- sveltia-cms:deletion-group=group-2 -->`)).toBe(
      'group-1',
    );
  });
});
