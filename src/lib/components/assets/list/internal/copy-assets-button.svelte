<!--
  @component Copy menu for repository assets: public URLs, file paths and file data.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import CopyMenu from '$lib/components/assets/list/copy-menu.svelte';
  import { getAssetBlob, getAssetPublicURL } from '$lib/services/assets/info';
  import { canCopyFileData, copyFileData } from '$lib/services/utils/clipboard';
  import { watchAsync } from '$lib/services/utils/state.svelte';

  /**
   * @import { Asset } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {Asset[]} [assets] Selected assets.
   * @property {boolean} [useButton] Whether to use the Button component.
   */

  /** @type {Props} */
  let { assets = [], useButton = true } = $props();

  let canCopyData = $state(false);

  // Derived from the paths and the config, so no file has to be downloaded for them. Some files
  // have no public URL, e.g. one stored next to an entry
  const publicURLs = $derived(
    assets.map((asset) => getAssetPublicURL(asset)).filter((url) => !!url),
  );

  /** @type {Blob | undefined} */
  let assetBlob = undefined;
  const items = $derived([
    {
      label: _('public_urls', { values: { count: assets.length } }),
      disabled: !publicURLs.length,
      count: publicURLs.length,
      /**
       * Copy the asset public URL(s) to clipboard.
       */
      copy: async () => {
        await navigator.clipboard.writeText(publicURLs.join('\n'));
      },
      toastKey: 'asset_urls_copied',
    },
    {
      label: _('file_paths', { values: { count: assets.length } }),
      /**
       * Copy the asset file path(s) to clipboard.
       */
      copy: async () => {
        await navigator.clipboard.writeText(assets.map(({ path }) => `/${path}`).join('\n'));
      },
      toastKey: 'asset_paths_copied',
    },
    {
      label: _('file_data'),
      disabled: !canCopyData,
      /**
       * Copy the file data to clipboard.
       */
      copy: async () => {
        await copyFileData(/** @type {Blob} */ (assetBlob));
      },
      toastKey: 'asset_data_copied',
    },
  ]);

  // The menu stays mounted while the focus moves from one asset to another, so a slow lookup for an
  // asset focused earlier must not overwrite the data of the one focused now, which `watchAsync`
  // takes care of
  watchAsync(
    () => {
      // Since OSes usually support only one item, the data can be copied only when one file is
      // selected, and only that file is downloaded
      const asset = assets.length === 1 ? assets[0] : undefined;

      // Don’t copy the data of the asset selected before while the new one is being looked up
      assetBlob = undefined;
      canCopyData = false;

      // The data may not be available, e.g. for a file that can’t be downloaded
      return asset && getAssetBlob(asset).catch(() => undefined);
    },
    (blob) => {
      assetBlob = blob;
      canCopyData = !!blob && canCopyFileData(blob.type);
    },
  );
</script>

<CopyMenu {items} count={assets.length} {useButton} />
