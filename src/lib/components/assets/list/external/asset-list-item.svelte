<script>
  import AssetListItem from '$lib/components/assets/list/asset-list-item.svelte';
  import UnavailableBadge from '$lib/components/assets/list/external/unavailable-badge.svelte';
  import { goto } from '$lib/services/app/navigation';
  import { createAssetDragSource } from '$lib/services/assets/drag';
  import {
    canPreviewExternalAsset,
    focusedExternalAsset,
    focusedExternalSubfolder,
    getExternalAssetPath,
    hasFolderSupport,
    selectedCloudService,
    selectedExternalAssetIdSet,
    selectedExternalAssets,
  } from '$lib/services/assets/external';
  import { externalAssetAvailability } from '$lib/services/assets/external/availability';
  import { LINKED_FILES_SERVICE_ID } from '$lib/services/assets/external/linked';
  import {
    browsingExternalFolders,
    listedExternalAssetIndexMap,
  } from '$lib/services/assets/external/view';
  import { canMoveExternalAssets, getDraggedExternalAssets } from '$lib/services/assets/movable';
  import { toggleListItem } from '$lib/services/utils/array';

  /**
   * @import { ExternalAsset, ViewType } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {ExternalAsset} asset Asset.
   * @property {ViewType} viewType View type.
   */

  /** @type {Props} */
  let { asset, viewType } = $props();

  const selected = $derived(selectedExternalAssetIdSet.current.has(asset.id));
  /**
   * Whether the asset is a file linked from an entry, which is checked for availability. The files
   * on a cloud storage service are listed by the service, so they always exist.
   */
  const isLinkedFile = $derived(
    selectedCloudService.current?.serviceId === LINKED_FILES_SERVICE_ID,
  );
  const unavailable = $derived(externalAssetAvailability.current[asset.id] === false);
  /** The service the file is on, which the list is only shown for. */
  const service = $derived(selectedCloudService.current);
  /**
   * Attachment that lets the row be dragged onto a folder, when the file can be moved: not a file
   * linked from an entry, which isn’t on a service the CMS manages.
   */
  const dragSource = $derived(
    service && !isLinkedFile && canMoveExternalAssets(service, [asset])
      ? createAssetDragSource(() => getDraggedExternalAssets(asset, service))
      : undefined,
  );
  /**
   * The name shown: the file name while the service is browsed folder by folder, or the path when
   * a search lists the matches from every folder at once, so they can be told apart.
   */
  const name = $derived(
    hasFolderSupport(selectedCloudService.current) && !browsingExternalFolders.current
      ? asset.description
      : asset.fileName,
  );

  /**
   * Show the details of the asset.
   */
  const showDetails = () => {
    /* v8 ignore next 3 -- the list is only shown while a service is selected */
    if (service) {
      goto(getExternalAssetPath(service, asset), { transitionType: 'forwards' });
    }
  };

  /**
   * Update the asset selection.
   * @param {boolean} _selected Whether the current asset item is selected.
   */
  const updateSelection = (_selected) => {
    selectedExternalAssets.current = toggleListItem(
      selectedExternalAssets.current,
      asset,
      _selected,
      (a, b) => a.id === b.id,
    );
  };
</script>

{#snippet status()}
  {#if unavailable}
    <UnavailableBadge />
  {/if}
{/snippet}

<AssetListItem
  {name}
  kind={asset.kind}
  src={asset.previewURL}
  rowIndex={listedExternalAssetIndexMap.current.get(asset.id) ?? -1}
  {viewType}
  {selected}
  hasSelection={!!selectedExternalAssets.current.length}
  canPreview={canPreviewExternalAsset(asset)}
  onSelectionChange={updateSelection}
  onFocus={() => {
    focusedExternalAsset.current = asset;
    focusedExternalSubfolder.current = undefined;
  }}
  onPreview={() => {
    showDetails();
  }}
  status={isLinkedFile ? status : undefined}
  {dragSource}
/>
