import { describe, expect, it } from 'vitest';

import {
  getBackupSlug,
  getNewDraftKey,
  parseBackupKey,
} from '$lib/services/contents/draft/backup/keys';
import { createMockForkPullRequest } from '$lib/test/factories';

describe('draft/backup/keys', () => {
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
