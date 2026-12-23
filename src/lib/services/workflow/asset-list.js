import { allAssets, focusedAsset, selectedAssets } from '$lib/services/assets/state';

/**
 * @import { Asset } from '$lib/types/private';
 */

/**
 * Merge assets committed to a workflow branch into the regular asset list, so an image attached to
 * an unpublished entry can be previewed before the entry is published. When an asset shadows a
 * published file at the same path, the published version is kept aside so it can be restored if the
 * draft is discarded.
 * @param {Asset[]} assets Assets to merge. Each one must carry its `workflow.branch`.
 */
export const mergeWorkflowAssets = (assets) => {
  if (!assets.length) {
    return;
  }

  // A map keeps the existing order, so a merged asset doesn’t jump to the end of the media library
  const assetMap = new Map(allAssets.current.map((asset) => [asset.path, asset]));

  assets.forEach((asset) => {
    const existing = assetMap.get(asset.path);

    assetMap.set(asset.path, {
      ...asset,
      workflow: {
        branch: /** @type {string} */ (asset.workflow?.branch),
        // Don’t let a re-save of the same draft overwrite the original published version
        replacedAsset: existing?.workflow ? existing.workflow.replacedAsset : existing,
      },
    });
  });

  allAssets.current = [...assetMap.values()];
};

/**
 * Remove the assets committed to the given workflow branch, restoring any published version they
 * were shadowing.
 * @param {string} branch Workflow branch name.
 * @param {(asset: Asset) => boolean} filter Function to pick the assets to remove.
 */
const removeBranchAssets = (branch, filter) => {
  allAssets.current = allAssets.current.flatMap((asset) =>
    asset.workflow?.branch === branch && filter(asset)
      ? (asset.workflow.replacedAsset ?? [])
      : asset,
  );
};

/**
 * Remove the assets committed to the given workflow branch, restoring any published version they
 * were shadowing. Used when a draft is discarded, as the branch and its files are then gone.
 * @param {string} branch Workflow branch name.
 */
export const removeWorkflowAssets = (branch) => {
  removeBranchAssets(branch, () => true);
};

/**
 * Remove the assets committed to the given workflow branch at the given paths, restoring any
 * published version they were shadowing. Used when a save takes the files off the branch again.
 * @param {string} branch Workflow branch name.
 * @param {Set<string>} paths File paths.
 */
export const removeWorkflowAssetsAt = (branch, paths) => {
  removeBranchAssets(branch, ({ path }) => paths.has(path));
};

/**
 * Clear the Editorial Workflow information from the assets committed to the given branch, as they
 * now exist on the configured branch. Used when a draft is published.
 * @param {string} branch Workflow branch name.
 */
export const publishWorkflowAssets = (branch) => {
  allAssets.current = allAssets.current.map((asset) => {
    if (asset.workflow?.branch !== branch) {
      return asset;
    }

    const { workflow: _workflow, ...publishedAsset } = asset;

    return publishedAsset;
  });
};

/**
 * Take the assets at the given paths off the asset list, as the merge of a pull request has removed
 * the files from the configured branch: assets deleted on their own, or stored with an entry that
 * has been deleted or moved to another folder. An asset that another pull request has committed to
 * the same path stays, but no longer has a published version to restore if that pull request is
 * discarded. The focus and selection are updated to match.
 * @param {Set<string>} paths File paths.
 */
export const removeMergedAwayAssets = (paths) => {
  if (!paths.size) {
    return;
  }

  /** @type {Set<string>} */
  const removed = new Set();
  /** @type {Map<string, Asset>} */
  const replaced = new Map();

  const assets = allAssets.current.flatMap((asset) => {
    if (!paths.has(asset.path)) {
      return [asset];
    }

    if (!asset.workflow) {
      removed.add(asset.path);

      return [];
    }

    if (!asset.workflow.replacedAsset) {
      return [asset];
    }

    const kept = { ...asset, workflow: { branch: asset.workflow.branch } };

    replaced.set(asset.path, kept);

    return [kept];
  });

  if (!removed.size && !replaced.size) {
    return;
  }

  allAssets.current = assets;

  /**
   * Check whether the given asset has been removed or replaced.
   * @param {Asset} asset Asset.
   * @returns {boolean} Result.
   */
  const isStale = ({ path }) => removed.has(path) || replaced.has(path);

  if (focusedAsset.current && isStale(focusedAsset.current)) {
    focusedAsset.current = replaced.get(focusedAsset.current.path);
  }

  if (selectedAssets.current.some(isStale)) {
    selectedAssets.current = selectedAssets.current.flatMap((asset) =>
      removed.has(asset.path) ? [] : [replaced.get(asset.path) ?? asset],
    );
  }
};
