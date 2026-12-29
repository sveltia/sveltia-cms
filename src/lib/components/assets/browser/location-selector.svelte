<!--
  @component
  List of the locations the Select Assets dialog can pick assets from: the repository folders, the
  cloud storage services and Enter URL, the stock asset providers, and the ways to create a new
  image. It’s a list box on a large screen, and a drop-down list on a small one.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Icon, Listbox, Option, OptionGroup, Select } from '@sveltia/ui';

  import {
    getDefaultLibraryName,
    getImageCreationLocationName,
    isFolderOffered,
  } from '$lib/services/assets/browser/locations.svelte';
  import {
    activated as cloudinaryActivated,
    dialogOpen as cloudinaryDialogOpen,
  } from '$lib/services/integrations/media-libraries/cloud/cloudinary';
  import { env } from '$lib/services/user/env.svelte';

  /**
   * @import { AssetLibraryFolderMap, MediaLibraryService } from '$lib/types/private';
   * @import { ImageCreationMethod } from '$lib/services/assets/image-creation/methods';
   */

  /**
   * @typedef {object} Props
   * @property {string} libraryName Name of the selected location.
   * @property {AssetLibraryFolderMap} assetLibraryFolderMap Default asset library folder map.
   * @property {boolean} showRepository Whether to offer the repository folders.
   * @property {boolean} selectFolder Whether a folder is to be selected instead of files, which
   * limits the repository folders to those that can be browsed by subfolder.
   * @property {[string, MediaLibraryService][]} cloudServiceEntries Cloud storage services offered.
   * @property {boolean} showURLInput Whether to offer Enter URL.
   * @property {boolean} [showYouTube] Whether to offer YouTube.
   * @property {[string, MediaLibraryService][]} stockAssetProviderEntries Stock asset providers
   * offered.
   * @property {ImageCreationMethod[]} [imageCreationMethods] Ways to create an image offered.
   * @property {string} controlsId ID of the content pane the selected location is shown in.
   * @property {(name: string) => void} onChange Function called with the name of the location
   * selected by the user.
   */

  /** @type {Props} */
  let {
    libraryName,
    assetLibraryFolderMap,
    showRepository,
    selectFolder,
    cloudServiceEntries,
    showURLInput,
    showYouTube = false,
    stockAssetProviderEntries,
    imageCreationMethods = [],
    controlsId,
    onChange,
  } = $props();

  const Selector = $derived(env.isSmallScreen ? Select : Listbox);
</script>

{#snippet locationOption(
  /**
   * @type {{
   * name: string,
   * label: string,
   * icon: string,
   * onclick?: () => void,
   * }}
   */ { name, label, icon, onclick },
)}
  <Option {name} {label} value={name} selected={libraryName === name} {onclick}>
    {#snippet startIcon()}
      <Icon name={icon} />
    {/snippet}
  </Option>
{/snippet}

<Selector
  class="tabs"
  ariaLabel={_('assets_dialog.locations')}
  aria-controls={controlsId}
  filterThreshold={-1}
  {...env.isSmallScreen ? { value: libraryName } : {}}
  onChange={({ detail: { name } }) => {
    // The drop-down list also calls this once it’s shown, when the user hasn’t picked anything
    if (name !== libraryName) {
      onChange(name);
    }
  }}
>
  {#if showRepository}
    <OptionGroup label={_('asset_location.repository')}>
      {#each Object.entries(assetLibraryFolderMap) as [id, entry] (id)}
        {#if isFolderOffered(entry, selectFolder)}
          {@render locationOption({
            name: getDefaultLibraryName(id),
            label: entry.folder?.label || _(`assets_dialog.folder.${id}`),
            icon: 'folder',
          })}
        {/if}
      {/each}
    </OptionGroup>
  {/if}
  {#if showURLInput || showYouTube || !!cloudServiceEntries.length}
    <OptionGroup label={_('asset_location.external')}>
      {#each cloudServiceEntries as [, { serviceId, serviceLabel }] (serviceId)}
        {@render locationOption({
          name: serviceId,
          label: serviceLabel,
          icon: 'cloud',
          /**
           * Open the Cloudinary widget, once activated, when its location is clicked.
           */
          onclick: () => {
            if (serviceId === 'cloudinary' && cloudinaryActivated.current) {
              cloudinaryDialogOpen.current = true;
            }
          },
        })}
      {/each}
      {#if showYouTube}
        {@render locationOption({ name: 'youtube', label: 'YouTube', icon: 'smart_display' })}
      {/if}
      {#if showURLInput}
        {@render locationOption({
          name: 'enter-url',
          label: _('assets_dialog.enter_url'),
          icon: 'link_2',
        })}
      {/if}
    </OptionGroup>
  {/if}
  {#if stockAssetProviderEntries.length}
    <!-- Only videos are listed for a Video field, whose providers have the `video` kind -->
    <OptionGroup
      label={_(
        stockAssetProviderEntries.every(([, { offeredKind }]) => offeredKind === 'video')
          ? 'asset_location.stock_videos'
          : 'asset_location.stock_photos',
      )}
    >
      {#each stockAssetProviderEntries as [serviceId, { serviceLabel }] (serviceId)}
        {@render locationOption({
          name: serviceId,
          label: serviceLabel,
          icon: 'photo_camera_back',
        })}
      {/each}
    </OptionGroup>
  {/if}
  {#if imageCreationMethods.length}
    <OptionGroup label={_('asset_location.new_image')}>
      {#each imageCreationMethods as { name, icon } (name)}
        {@render locationOption({
          name: getImageCreationLocationName(name),
          label: _(`image_creation.methods.${name}`),
          icon,
        })}
      {/each}
    </OptionGroup>
  {/if}
</Selector>
