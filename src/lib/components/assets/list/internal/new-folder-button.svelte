<!--
  @component
  New Folder button for a repository folder, which opens the New Folder dialog. Only rendered when
  the folder can be browsed by subfolder.
-->
<script>
  import NewFolderButton from '$lib/components/assets/list/new-folder-button.svelte';
  import { hasFixedPath } from '$lib/services/assets/fixed-path';
  import { selectedAssetFolder } from '$lib/services/assets/folders';
  import { canAddAssets } from '$lib/services/assets/subfolders';
  import { showNewSubfolderDialog } from '$lib/services/assets/view';
</script>

<!-- A folder with a fixed path is also where files are uploaded to, so the same check applies -->
{#if hasFixedPath(selectedAssetFolder.current)}
  <NewFolderButton
    disabled={!canAddAssets.current}
    onclick={() => {
      showNewSubfolderDialog.current = true;
    }}
  />
{/if}
