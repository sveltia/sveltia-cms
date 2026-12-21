import { untrack } from 'svelte';

import { runAssetCommit } from '$lib/services/assets/data/commit';
import { saveAssets } from '$lib/services/assets/data/create';
import { getAssetMetadataUpdates } from '$lib/services/assets/data/metadata';
import { getAssetBlob } from '$lib/services/assets/info';
import { editingAsset } from '$lib/services/assets/state';
import { showAssetOverlay } from '$lib/services/assets/view';

/**
 * @import { Asset, EditableAssetMetadata } from '$lib/types/private';
 * @import { ImageEdit } from '$lib/services/assets/image-editor/geometry';
 */

/**
 * Edited file.
 * @typedef {object} AssetEdit
 * @property {File} file New file.
 * @property {EditableAssetMetadata} [metadata] New metadata values to be committed along with the
 * file, if any.
 * @property {ImageEdit} [imageEdit] What has been done to the image, if it’s been cropped,
 * rotated or resized.
 */

/**
 * State of a dialog for editing a file in the Asset Library, created with
 * {@link createAssetEditSession}.
 * @template T
 * @typedef {object} AssetEditSession
 * @property {Asset | undefined} asset Asset being edited, if this dialog can edit it.
 * @property {T | undefined} content Content of the file. It’s a new object each time a file is
 * opened, and the same one while the dialog is reopened for a retry.
 * @property {boolean} open Whether the dialog is open, to be bound.
 * @property {(getEdit: (asset: Asset) => Promise<AssetEdit | undefined>) => Promise<void>} save
 * Commit the edited file in place of the original. To be called when the dialog is closed with the
 * Save button. The given function makes the file for the original asset, or returns `undefined` if
 * there is nothing to save.
 * @property {() => void} onClose `Close` event handler of the dialog.
 */

/**
 * Create the state of a dialog for editing a file in the Asset Library. The dialog opens once a
 * file it can edit is picked with {@link editingAsset} and downloaded, and it closes along with the
 * asset details overlay if it was opened from there. It’s closed while the file is being saved, and
 * opened again with the changes if that fails, so the user can retry without losing them. Another
 * file can be picked in the meantime, and is then left alone. Call this during component
 * initialization, as it sets up effects.
 * @template T
 * @param {object} args Arguments.
 * @param {(asset: Asset) => boolean} args.canEdit Function telling whether the dialog can edit the
 * given asset.
 * @param {(blob: Blob) => Promise<T>} args.read Function reading the content of the file.
 * @returns {AssetEditSession<T>} State.
 */
export const createAssetEditSession = ({ canEdit, read }) => {
  const asset = $derived(
    editingAsset.current && canEdit(editingAsset.current) ? editingAsset.current : undefined,
  );

  let open = $state(false);
  /** @type {T | undefined} */
  let content = $state.raw();
  /**
   * Asset the dialog has been opened for. Another one may be picked while the dialog is closing.
   * @type {Asset | undefined}
   */
  let openedAsset;
  /**
   * Asset being saved, whose state is kept in the meantime for a retry.
   * @type {Asset | undefined}
   */
  let savingAsset;
  /** Whether the dialog was opened from the asset details overlay rather than the asset list. */
  let openedFromOverlay = false;

  /**
   * Let go of the asset.
   */
  const reset = () => {
    editingAsset.current = undefined;
    content = undefined;
  };

  /**
   * Open the dialog once the file is downloaded.
   * @param {Asset} pickedAsset Asset.
   */
  const load = async (pickedAsset) => {
    openedFromOverlay = showAssetOverlay.current;

    const { ok, result } = await runAssetCommit(async () => read(await getAssetBlob(pickedAsset)), {
      failure: 'downloading_asset_failed',
    });

    // Another file may have been picked in the meantime
    if (asset !== pickedAsset) {
      return;
    }

    if (ok) {
      openedAsset = pickedAsset;
      content = result;
      open = true;
    } else {
      reset();
    }
  };

  $effect(() => {
    if (asset) {
      const pickedAsset = asset;

      // The effect shouldn’t rerun when the overlay is opened or closed
      untrack(() => {
        load(pickedAsset);
      });
    }
  });

  $effect(() => {
    if (!showAssetOverlay.current && openedFromOverlay) {
      open = false;
    }
  });

  return {
    /* eslint-disable jsdoc/require-jsdoc -- described in the type */
    get asset() {
      return asset;
    },
    get content() {
      return content;
    },
    get open() {
      return open;
    },
    set open(value) {
      open = value;
    },
    save: async (getEdit) => {
      const originalAsset = /** @type {Asset} */ (openedAsset);

      // Set right away, as `onClose` is called before the file is made
      savingAsset = originalAsset;

      const edit = await getEdit(originalAsset);

      const { ok } = edit
        ? await runAssetCommit(
            () =>
              saveAssets(
                {
                  folder: originalAsset.folder,
                  files: [edit.file],
                  originalAssets: [originalAsset],
                  ...(edit.metadata
                    ? { metadataChanges: getAssetMetadataUpdates(originalAsset, edit.metadata) }
                    : {}),
                  ...(edit.imageEdit ? { imageEdit: edit.imageEdit } : {}),
                },
                { commitType: 'uploadMedia' },
              ),
            { failure: 'saving_asset_failed' },
          )
        : { ok: true };

      savingAsset = undefined;

      // Another file may have been picked in the meantime
      if (asset !== originalAsset) {
        if (openedAsset === originalAsset) {
          content = undefined;
        }

        return;
      }

      // The asset details overlay the dialog was opened from may have been closed as well
      if (!ok && (!openedFromOverlay || showAssetOverlay.current)) {
        open = true;
      } else {
        reset();
      }
    },
    onClose: () => {
      // While saving, the state is kept in case the dialog has to be reopened
      if (openedAsset === savingAsset) {
        return;
      }

      if (asset === openedAsset) {
        reset();
      } else {
        // Another file has been picked while the dialog was closing
        content = undefined;
      }
    },
    /* eslint-enable jsdoc/require-jsdoc */
  };
};
