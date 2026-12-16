<!--
  @component
  Edit Image dialog for the image being edited in the Asset Library.
-->
<script>
  import EditImageDialog from '$lib/components/assets/shared/edit-image-dialog.svelte';
  import { createAssetEditSession } from '$lib/services/assets/edit-session.svelte';
  import { isEditableImage } from '$lib/services/assets/kinds';

  /**
   * @import { Asset } from '$lib/types/private';
   */

  const session = createAssetEditSession({
    /**
     * Check if the asset is an image that can be edited.
     * @param {Asset} asset Asset.
     * @returns {boolean} Result.
     */
    canEdit: ({ name }) => isEditableImage(name),
    /**
     * Take the file as it is.
     * @param {Blob} blob File.
     * @returns {Promise<Blob>} The same file.
     */
    read: async (blob) => blob,
  });
</script>

<EditImageDialog
  bind:open={session.open}
  blob={session.content}
  name={session.asset?.name ?? ''}
  onSave={(file) => {
    session.save(async () => file);
  }}
  onClose={session.onClose}
/>
