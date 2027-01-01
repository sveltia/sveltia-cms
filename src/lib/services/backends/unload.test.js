import { expect, test } from 'vitest';

import { getLoadedSha, setLoadedFiles } from '$lib/services/backends/git/shared/loaded-files';
import { discardSiteData } from '$lib/services/backends/unload';
import { reviewActivities, reviewStates } from '$lib/services/workflow/reviews/state';

test('discardSiteData() forgets the reviews', () => {
  reviewStates.current = { 1: { reviews: [], requestedReviewers: [] } };
  reviewActivities.current = { 1: { status: 'loading' } };

  discardSiteData();

  expect(reviewStates.current).toEqual({});
  expect(reviewActivities.current).toEqual({});
});

test('discardSiteData() forgets the files the stores reflected', () => {
  setLoadedFiles([{ path: 'posts/a.md', sha: 'sha1' }]);

  discardSiteData();

  expect(getLoadedSha('posts/a.md')).toBeUndefined();
});
