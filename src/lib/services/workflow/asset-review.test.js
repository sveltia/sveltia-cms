import { beforeEach, describe, expect, test, vi } from 'vitest';

import { cmsConfig } from '$lib/services/config';
import { getCollection } from '$lib/services/contents/collection';
import { isWorkflowEnabled } from '$lib/services/workflow';
import { isAssetReviewRequired } from '$lib/services/workflow/asset-review';

vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));
vi.mock('$lib/services/contents/collection', () => ({ getCollection: vi.fn() }));
vi.mock('$lib/services/workflow', () => ({ isWorkflowEnabled: vi.fn() }));

describe('workflow/asset-review', () => {
  beforeEach(() => {
    cmsConfig.current = /** @type {any} */ ({ publish_mode: 'editorial_workflow' });
    vi.mocked(isWorkflowEnabled).mockReturnValue(true);
    vi.mocked(getCollection).mockReturnValue(undefined);
  });

  describe('isAssetReviewRequired', () => {
    test('requires a review under a workflow by default', () => {
      expect(isAssetReviewRequired(undefined)).toBe(true);
    });

    test('lets the Asset Library bypass the review with `direct_asset_changes`', () => {
      cmsConfig.current = /** @type {any} */ ({
        publish_mode: { type: 'editorial_workflow', direct_asset_changes: true },
      });

      expect(isAssetReviewRequired(undefined)).toBe(false);
    });

    test('does not require a review without a workflow', () => {
      vi.mocked(isWorkflowEnabled).mockReturnValue(false);

      expect(isAssetReviewRequired(undefined)).toBe(false);
    });

    test('follows the publish mode of the collection of the folder', () => {
      const collection = /** @type {any} */ ({
        name: 'posts',
        publish_mode: { direct_asset_changes: true },
      });

      vi.mocked(getCollection).mockReturnValue(collection);

      expect(isAssetReviewRequired(/** @type {any} */ ({ collectionName: 'posts' }))).toBe(false);
      expect(isWorkflowEnabled).toHaveBeenCalledWith(collection);
    });
  });
});
