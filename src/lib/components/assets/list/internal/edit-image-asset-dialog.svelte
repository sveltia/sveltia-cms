<!--
  @component
  Edit Image dialog for the image being edited in the Asset Library.
-->
<script>
  import EditImageDialog from '$lib/components/assets/shared/edit-image-dialog-loader.svelte';
  import { createAssetEditSession } from '$lib/services/assets/edit-session.svelte';
  import { getFocalPointInRegion } from '$lib/services/assets/focal-point';
  import { isEditableImage } from '$lib/services/assets/kinds';
  import { getAssetMetadata } from '$lib/services/assets/metadata';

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
  onSave={(file, edit) => {
    session.save(async (asset) => {
      const { focus } = getAssetMetadata(asset) ?? {};

      // Keep the focal point over the same spot. It’s removed if it ends up at the center
      return {
        file,
        imageEdit: edit,
        ...(focus ? { metadata: { focus: getFocalPointInRegion(focus, edit) ?? null } } : {}),
      };
    });
  }}
  onClose={session.onClose}
/>
