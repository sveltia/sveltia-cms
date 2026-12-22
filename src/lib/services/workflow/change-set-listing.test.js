import { afterEach, describe, expect, test, vi } from 'vitest';

import { changeSet } from '$lib/services/backends/branch-selection';
import { repositoryHead } from '$lib/services/backends/git/shared/head';
import {
  keepNewerRequests,
  takeChangeSetRequests,
} from '$lib/services/workflow/change-set-listing';
import { changeSetRequests, resetSeenHeads } from '$lib/services/workflow/change-set-state';

vi.mock('$lib/services/workflow/branch', () => ({
  /**
   * @param branch
   */
  getChangeSetId: vi.fn((/** @type {string} */ name) => name.split('cms/=changes/')[1]),
}));

const set = /** @type {any} */ ({ branch: 'cms/=changes/a', headSHA: '1', files: [] });
const other = /** @type {any} */ ({ branch: 'cms/posts/hello' });

afterEach(() => {
  changeSet.current = undefined;
  changeSetRequests.current = [];
  repositoryHead.current = '';
  resetSeenHeads();
});

describe('takeChangeSetRequests()', () => {
  test('records the sets and tells whether they have changed', () => {
    expect(takeChangeSetRequests([set, other])).toEqual({ listed: [set, other], changed: true });
    expect(changeSetRequests.current).toEqual([set]);
    expect(takeChangeSetRequests([set, other]).changed).toBe(false);
  });

  test('leaves the other requests out while a set is worked on', () => {
    changeSet.current = { id: 'a', branch: set.branch };

    expect(takeChangeSetRequests([set, other]).listed).toEqual([]);
  });
});

describe('keepNewerRequests()', () => {
  const workflow = /** @type {any} */ ({ fetchBranchHead: vi.fn() });

  test('takes the listing when it shows the recorded head', async () => {
    const current = [set];

    expect(
      await keepNewerRequests({ openRequests: [set, other], current, before: current, workflow }),
    ).toEqual([set, other]);
    expect(workflow.fetchBranchHead).not.toHaveBeenCalled();
  });

  test('keeps a record the branch still points at', async () => {
    const newer = { ...set, headSHA: '2' };
    const current = [newer];

    workflow.fetchBranchHead.mockResolvedValue('2');

    expect(
      await keepNewerRequests({ openRequests: [set], current, before: current, workflow }),
    ).toEqual([newer]);
  });

  test('takes the listing when the branch can’t be read', async () => {
    const current = [{ ...set, headSHA: '2' }];
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    workflow.fetchBranchHead.mockRejectedValue(new Error('Not found'));

    expect(
      await keepNewerRequests({ openRequests: [set], current, before: current, workflow }),
    ).toEqual([set]);
    expect(consoleError).toHaveBeenCalledOnce();
    consoleError.mockRestore();
  });
});
