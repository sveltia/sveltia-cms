<!--
  @component
  Edit Metadata button of the asset info panel, shown at the bottom of the panel if the metadata of
  the asset can be edited, which opens `EditMetadataDialog` and commits the values when saved.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button } from '@sveltia/ui';

  import EditMetadataDialog from '$lib/components/assets/shared/edit-metadata-dialog.svelte';
  import { runAssetCommit } from '$lib/services/assets/data/commit';
  import { canEditAssetMetadata, saveAssetMetadata } from '$lib/services/assets/data/metadata';
  import { AssetMetadataForm } from '$lib/services/assets/data/metadata-form.svelte';
  import { getAssetMetadata } from '$lib/services/assets/metadata';

  /**
   * @import { Asset, EditableAssetMetadata } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {Asset} asset Asset.
   */

  /** @type {Props} */
  let { asset } = $props();

  let open = $state(false);
  /**
   * Asset being edited and the values of the dialog, kept while the dialog is open, as the focus
   * may move to another asset.
   * @type {{ asset: Asset, form: AssetMetadataForm } | undefined}
   */
  let editing = $state.raw();

  /**
   * Open the Edit Metadata dialog with the current values.
   */
  const openDialog = () => {
    editing = {
      asset,
      form: new AssetMetadataForm({ metadata: getAssetMetadata(asset) }),
    };
    open = true;
  };

  /**
   * Commit the values of the dialog to the metadata file of the asset being edited.
   * @param {EditableAssetMetadata} values Values.
   * @returns {Promise<boolean>} Whether the values have been saved, or the commit cancelled.
   */
  const saveMetadata = async (values) => {
    // The dialog is only shown while an asset is being edited
    const { asset: target } = /** @type {NonNullable<typeof editing>} */ (editing);

    const outcome = await runAssetCommit(() => saveAssetMetadata(target, values), {
      failure: 'saving_asset_failed',
    });

    return outcome.ok || outcome.cancelled;
  };
</script>

{#if canEditAssetMetadata(asset)}
  <section>
    <Button variant="tertiary" label={_('asset_metadata.edit')} onclick={openDialog} />
  </section>
  {#if editing}
    <EditMetadataDialog bind:open form={editing.form} onSave={saveMetadata} />
  {/if}
{/if}
