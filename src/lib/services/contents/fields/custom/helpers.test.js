import { beforeEach, describe, expect, it, vi } from 'vitest';

import { buildPreviewData } from '$lib/services/api/preview-data';

import { getPreviewData } from './helpers';

vi.mock('$lib/services/api/preview-data', () => ({
  buildPreviewData: vi.fn(({ draft, locale }) => ({ entryMap: { draft, locale } })),
}));

describe('contents/fields/custom/helpers', () => {
  describe('getPreviewData', () => {
    /** @type {any} */
    const draft = { collectionName: 'posts', currentValues: { en: { title: 'Hello' } } };

    beforeEach(() => {
      vi.mocked(buildPreviewData).mockClear();
    });

    it('computes the data once for several fields in the same microtask', () => {
      // Two custom controls and/or previews rendering in response to the same change
      const first = getPreviewData({ draft, locale: 'en' });
      const second = getPreviewData({ draft, locale: 'en' });

      expect(buildPreviewData).toHaveBeenCalledOnce();
      expect(second).toBe(first);
    });

    it('recomputes the data after the microtask, so values never go stale', async () => {
      getPreviewData({ draft, locale: 'en' });

      // The draft is mutated in place, so the cache must not survive the current microtask
      await Promise.resolve();

      getPreviewData({ draft, locale: 'en' });

      expect(buildPreviewData).toHaveBeenCalledTimes(2);
    });

    it('builds the data from snapshots of the values, not from the value maps', () => {
      getPreviewData({ draft, locale: 'en' });

      const [{ draft: passedDraft }] = /** @type {any[]} */ (
        vi.mocked(buildPreviewData).mock.lastCall
      );

      expect(passedDraft.collectionName).toBe('posts');
      expect(passedDraft.currentValues).toEqual({ en: { title: 'Hello' } });
      expect(passedDraft.currentValues.en).not.toBe(draft.currentValues.en);
    });

    it('does not share the data between locales', () => {
      getPreviewData({ draft, locale: 'en' });
      getPreviewData({ draft, locale: 'fr' });

      expect(buildPreviewData).toHaveBeenCalledTimes(2);
    });
  });
});
