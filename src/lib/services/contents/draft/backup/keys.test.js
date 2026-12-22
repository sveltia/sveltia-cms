import { afterEach, describe, expect, it } from 'vitest';

import { branchSelection, changeSet } from '$lib/services/backends/branch-selection';
import {
  getBackupSlug,
  getKeyWithoutBranch,
  getNewDraftKey,
  isBackupKeyOnCurrentBranch,
  parseBackupKey,
} from '$lib/services/contents/draft/backup/keys';
import { createMockForkPullRequest } from '$lib/test/factories';

describe('draft/backup/keys', () => {
  afterEach(() => {
    branchSelection.current = { branch: undefined, overridden: false };
  });

  describe('branches', () => {
    const collection = /** @type {any} */ ({ name: 'posts' });
    const originalEntry = /** @type {any} */ ({ subPath: 'hello' });

    it('should leave the key of the configured branch as it was', () => {
      expect(getBackupSlug({ collection, originalEntry })).toBe('hello');
      expect(isBackupKeyOnCurrentBranch('hello')).toBe(true);
      expect(isBackupKeyOnCurrentBranch('hello?_branch=staging')).toBe(false);
    });

    it('should tell the branch in the key of another branch', () => {
      branchSelection.current = { branch: 'release/2.0', overridden: true };

      const key = getBackupSlug({ collection, originalEntry });

      expect(key).toBe('hello?_branch=release%2F2.0');
      expect(isBackupKeyOnCurrentBranch(key)).toBe(true);
      expect(isBackupKeyOnCurrentBranch('hello')).toBe(false);
      expect(isBackupKeyOnCurrentBranch('hello?_branch=staging')).toBe(false);
    });

    it('should give the key without the given branch', () => {
      expect(getKeyWithoutBranch('hello?_branch=release%2F2.0', 'release/2.0')).toBe('hello');
      expect(getKeyWithoutBranch('hello?_branch=staging', 'main')).toBeUndefined();
      expect(getKeyWithoutBranch('hello', 'main')).toBeUndefined();
    });

    it('should tell the change set in the key', () => {
      changeSet.current = { id: 'a', branch: 'cms/=changes/a' };

      const key = getBackupSlug({ collection, originalEntry });

      expect(key).toBe('hello?_branch=cms%2F%3Dchanges%2Fa');
      expect(isBackupKeyOnCurrentBranch(key)).toBe(true);
      changeSet.current = undefined;
      expect(isBackupKeyOnCurrentBranch(key)).toBe(false);
    });

    it('should parse the key with the branch left out', () => {
      expect(parseBackupKey('hello?_branch=staging')).toEqual({
        subPath: 'hello',
        pullRequestNumber: undefined,
      });
      expect(parseBackupKey('hello?_pr=12?_branch=staging')).toEqual({
        subPath: 'hello',
        pullRequestNumber: 12,
      });
      expect(parseBackupKey('?_draft=1b2c?_branch=staging')).toEqual({ draftId: '1b2c' });
    });
  });

  describe('getBackupSlug()', () => {
    it('keys the backup of an entry from a contributor’s pull request apart', () => {
      const collection = /** @type {any} */ ({ name: 'posts' });

      /**
       * Create an entry with the given pull request.
       * @param {any} [pullRequest] Pull request.
       * @returns {any} Entry.
       */
      const entry = (pullRequest) => ({
        subPath: '2024/hello',
        ...(pullRequest ? { workflow: { pullRequest } } : {}),
      });

      expect(getBackupSlug({ collection, originalEntry: entry() })).toBe('2024/hello');
      expect(
        getBackupSlug({ collection, originalEntry: entry({ branch: 'cms/posts/2024%2Fhello' }) }),
      ).toBe('2024/hello');
      expect(
        getBackupSlug({
          collection,
          originalEntry: entry(createMockForkPullRequest({ slug: '2024%2Fhello' })),
        }),
      ).toBe('2024/hello?_pr=7');
      expect(getBackupSlug({ collection, fileName: 'site' })).toBe('site');
    });
  });

  describe('parseBackupKey()', () => {
    it('takes apart the keys made for each kind of draft', () => {
      const collection = /** @type {any} */ ({ name: 'posts' });
      /**
       * Make the key of a draft, then take it apart.
       * @param {any} draft Parts of the draft.
       * @returns {any} Parts of the key.
       */
      const roundTrip = (draft) => parseBackupKey(getBackupSlug({ collection, ...draft }));

      expect(roundTrip({ id: 'abc' })).toEqual({ draftId: 'abc' });
      expect(parseBackupKey(getNewDraftKey(1700000000000))).toEqual({ draftId: '1700000000000' });
      // Unlikely, but an entry without a path can still be opened
      expect(parseBackupKey('')).toEqual({ subPath: '' });
      expect(roundTrip({ fileName: 'site' })).toEqual({ subPath: 'site' });
      expect(roundTrip({ originalEntry: { subPath: '2024/hello' } })).toEqual({
        subPath: '2024/hello',
      });
      expect(
        roundTrip({
          originalEntry: {
            subPath: '2024/hello',
            workflow: { pullRequest: createMockForkPullRequest({ slug: '2024%2Fhello' }) },
          },
        }),
      ).toEqual({ subPath: '2024/hello', pullRequestNumber: 7 });
    });
  });
});
