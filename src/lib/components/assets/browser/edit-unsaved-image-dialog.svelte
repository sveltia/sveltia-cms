<!--
  @component
  Edit Image dialog for an unsaved image in the asset picker, opened with `edit()`.
-->
<script>
  import EditImageDialog from '$lib/components/assets/shared/edit-image-dialog.svelte';

  /**
   * @import { Asset } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {(asset: Asset, file: File) => Promise<void>} onSave Called with the original asset
   * and the edited image to have it listed.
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
   */
  const save = async (file) => {
    saving = true;

    try {
      await onSave(/** @type {Asset} */ (asset), file);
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
