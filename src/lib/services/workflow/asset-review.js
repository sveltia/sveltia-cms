/*
 * What the main bundle needs to know about the pull requests of the Asset Library: the decision
 * whether to review. Saving, publishing and discarding them are in
 * `asset-requests.js`, which is loaded on demand with the `workflow` chunk, so keep it out of here.
 */

import { cmsConfig } from '$lib/services/config';
import { getCollection } from '$lib/services/contents/collection';
import { isWorkflowEnabled } from '$lib/services/workflow';
import { getPublishModeOptions } from '$lib/services/workflow/config';

/**
 * @import { AssetFolderInfo } from '$lib/types/private';
 */

/**
 * Check whether the files uploaded to the given asset folder have to be reviewed before they’re
 * published: Editorial Workflow or Preview Workflow is in use for the collection the folder belongs
 * to, or for the site for the global media folder, and the `direct_asset_changes` option doesn’t
 * let the Asset Library bypass it.
 * @param {AssetFolderInfo | undefined} folder Asset folder uploaded to.
 * @returns {boolean} Result.
 */
export const isAssetReviewRequired = (folder) => {
  const collection = folder?.collectionName ? getCollection(folder.collectionName) : undefined;

  return (
    isWorkflowEnabled(collection) &&
    !getPublishModeOptions({ cmsConfig: cmsConfig.current, collection }).directAssetChanges
  );
};
