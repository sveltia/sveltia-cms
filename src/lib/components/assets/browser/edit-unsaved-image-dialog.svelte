<!--
  @component
  Edit Image dialog for an unsaved image in the asset picker, opened with `edit()`.
-->
<script>
  import EditImageDialog from '$lib/components/assets/shared/edit-image-dialog-loader.svelte';

  /**
   * @import { Asset } from '$lib/types/private';
   * @import { ImageEdit } from '$lib/services/assets/image-editor/geometry';
   */

  /**
   * @typedef {object} Props
   * @property {(asset: Asset, file: File, edit: ImageEdit) => Promise<void>} onSave Called with
   * the original asset, the edited image and what has been done to it, to have it listed.
   */

  /** @type {Props} */
  let { onSave } = $props();

  let open = $state(false);
  /**
   * Image being edited.
   * @type {Asset | undefined}
   */
  let asset = $state.raw();
  let saving = $state(false);

  /**
   * Check if an image is being edited, or the edited image has yet to be listed.
   * @returns {boolean} Result.
   */
  export const isBusy = () => !!asset || saving;

  /**
   * Open the dialog, unless the image edited just before has yet to be listed, which takes until
   * its dialog has finished closing.
   * @param {Asset} image Image.
   */
  export const edit = (image) => {
    if (!isBusy()) {
      asset = image;
      open = true;
    }
  };

  /**
   * Close the dialog.
   */
  export const close = () => {
    open = false;
  };

  /**
   * Have the edited image listed.
   * @param {File} file Edited image.
   * @param {ImageEdit} edits What has been done to the image.
   */
  const save = async (file, edits) => {
    saving = true;

    try {
      await onSave(/** @type {Asset} */ (asset), file, edits);
    } finally {
      saving = false;
    }
  };
</script>

<EditImageDialog
  bind:open
  blob={asset?.file}
  name={asset?.name ?? ''}
  onSave={save}
  onClose={() => {
    asset = undefined;
  }}
/>
