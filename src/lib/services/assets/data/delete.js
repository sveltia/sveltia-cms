import { assetUpdatesToast } from '$lib/services/assets/data';
import { planAssetDeletion } from '$lib/services/assets/data/cascade';
import { assertOutsideCmsFolders } from '$lib/services/assets/reserved';
import { focusedAsset } from '$lib/services/assets/state';
import { createLocalizedError } from '$lib/services/backends/git/shared/errors';
import { saveChanges } from '$lib/services/backends/save';
import { UPDATE_TOAST_DEFAULT_STATE } from '$lib/services/contents/collection/data';
import { buildTargetChanges } from '$lib/services/contents/entry/cascade';
import { isAssetReviewRequired } from '$lib/services/workflow/asset-review';
import { saveAssetRequest } from '$lib/services/workflow/operations';

/**
 * @import { Asset, FileChange } from '$lib/types/private';
 */

/**
 * Update the asset stores after deleting assets.
 * @param {object} args Arguments.
 * @param {Asset[]} args.assets List of assets that have been deleted.
 * @param {boolean} [args.notify] Whether to show a toast reporting the deletion. Default: `true`.
 * @param {boolean} [args.submitted] Whether the deletion has been saved for review rather than
 * committed, so the assets are still there. Default: `false`.
 */
export const updateStores = ({ assets, notify = true, submitted = false }) => {
  if (submitted) {
    assetUpdatesToast.current = {
      ...UPDATE_TOAST_DEFAULT_STATE,
      submitted: true,
      count: assets.length,
    };

    return;
  }

  // Clear asset info in the sidebar
  if (assets.some(({ path }) => focusedAsset.current?.path === path)) {
    focusedAsset.current = undefined;
  }

  if (notify) {
    assetUpdatesToast.current = {
      ...UPDATE_TOAST_DEFAULT_STATE,
      deleted: true,
      count: assets.length,
    };
  }
};

/**
 * Delete the given assets from the backend and update the asset stores. The entries using the
 * assets are rewritten in the same commit so that no reference is left dangling.
 * @param {Asset[]} assets List of assets to be deleted.
 * @param {object} [options] Options.
 * @param {FileChange[]} [options.extraChanges] Changes to files other than the assets, committed
 * along with the deletion, e.g. the `.gitkeep` of a folder being deleted.
 * @param {boolean} [options.notify] Whether to show a toast reporting the deletion. Default:
 * `true`. A caller that reports the result in its own words, like a folder deletion, turns it off.
 * @param {boolean} [options.review] Whether to save the deletion for review when the folders of the
 * assets require it. A folder deletion commits straight away, as folders aren’t reviewed.
 * Default: `true`.
 * @throws {Error} When removing the references would leave an entry invalid, e.g. a required Image
 * field with nothing left. The dialog reports this before the deletion is confirmed, so this is
 * only a safeguard.
 */
export const deleteAssets = async (
  assets,
  { extraChanges = [], notify = true, review = true } = {},
) => {
  assertOutsideCmsFolders([...assets, ...extraChanges].map(({ path }) => path));

  const { targets, blockers } = await planAssetDeletion(assets);

  if (blockers.length) {
    throw new Error('Cannot delete assets that entries require', { cause: blockers });
  }

  const deleteChanges = assets.map(
    ({ path, sha }) => /** @type {FileChange} */ ({ action: 'delete', path, previousSha: sha }),
  );

  if (review && assets.some(({ folder }) => isAssetReviewRequired(folder))) {
    // The entries rewritten to drop the references would have to be reviewed along with the
    // deletion, which a pull request of assets alone can’t hold yet
    if (targets.length) {
      throw createLocalizedError(
        'The deletion changes entries, which cannot be reviewed from the Asset Library yet.',
        'assets_deletion_needs_direct_changes',
      );
    }

    await saveAssetRequest({
      changes: [...deleteChanges, ...extraChanges],
      savingAssets: [],
      options: { commitType: 'deleteMedia' },
    });
    updateStores({ assets, notify, submitted: true });

    return;
  }

  const { changes: cascadeChanges, savingEntries } = await buildTargetChanges({ targets });

  await saveChanges({
    changes: [...deleteChanges, ...cascadeChanges, ...extraChanges],
    savingEntries,
    options: { commitType: 'deleteMedia' },
  });

  updateStores({ assets, notify });
};
