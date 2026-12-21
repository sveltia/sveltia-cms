<!--
  @component
  Create Image dialog of the Asset Library, which adds the image created to the folder or the cloud
  storage service being browsed. It’s rendered once on the page rather than next to the New button,
  as the toolbars are mounted again when the screen gets smaller or larger, e.g. once a phone is
  rotated, which would lose the image.
-->
<script>
  import CreateImageDialog from '$lib/components/assets/shared/create-image-dialog.svelte';
  import { selectedCloudService } from '$lib/services/assets/external';
  import { getUploadOptions, uploadingExternalAssets } from '$lib/services/assets/external/data';
  import { selectedAssetFolder, targetAssetFolder } from '$lib/services/assets/folders';
  import { getImageCreationMethods } from '$lib/services/assets/image-creation/methods';
  import { uploadingAssets } from '$lib/services/assets/state';
  import { selectedSubfolderPath } from '$lib/services/assets/subfolders';
  import { showCreateImageDialog } from '$lib/services/assets/view';

  const methods = $derived(getImageCreationMethods());
  const options = $derived(getUploadOptions({ external: !!selectedCloudService.current }));

  /**
   * Have the image uploaded, like a file picked with the Upload button. The user confirms the
   * upload to a repository folder.
   * @param {File} file Image.
   */
  const upload = (file) => {
    if (selectedCloudService.current) {
      uploadingExternalAssets.current = { files: [file] };
    } else {
      uploadingAssets.current = {
        folder: targetAssetFolder.current,
        subfolderPath: selectedSubfolderPath.current,
        files: [file],
      };
    }
  };

  $effect(() => {
    void selectedCloudService.current;
    void selectedAssetFolder.current;
    void selectedSubfolderPath.current;

    // Close the dialog once the user moves to another location, e.g. with the browser’s Back
    // button, or leaves the page. The image would otherwise go there instead of the location the
    // dialog was opened for, which may even take no files
    return () => {
      showCreateImageDialog.current = false;
    };
  });
</script>

{#if methods.length}
  <CreateImageDialog
    bind:open={showCreateImageDialog.current}
    {methods}
    {options}
    onCreate={upload}
  />
{/if}
