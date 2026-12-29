<!--
  @component
  The iframes of the Cloudinary and ImageKit media library widgets, which are kept in the `assets`
  chunk. Cloudinary’s is loaded at startup, so the chunk is fetched right away if the site has
  Cloudinary configured. ImageKit’s is only created once its widget is opened, which is done from a
  dialog that’s in the chunk already. A chunk that can’t be loaded is left alone here, as the pages
  and dialogs that use the widgets report it.
-->
<script>
  import { onMount } from 'svelte';

  import { assetsChunk } from '$lib/services/assets/assets-loader';
  import { getLibraryOptions } from '$lib/services/integrations/media-libraries/cloud/cloudinary';
  import { widgetFrame } from '$lib/services/integrations/media-libraries/cloud/imagekit';

  const chunk = $derived(assetsChunk.loaded.current ? assetsChunk.get() : undefined);
  let cloudinary = $state(false);

  onMount(() => {
    const options = getLibraryOptions();
    const { cloud_name: cloudName, api_key: apiKey } = (options && options.config) || {};

    cloudinary = !!cloudName && !!apiKey;

    if (cloudinary) {
      assetsChunk.preload();
    }
  });
</script>

{#if chunk}
  {#if cloudinary}
    <chunk.CloudinaryIframe />
  {/if}
  {#if widgetFrame.current}
    <chunk.ImagekitIframe />
  {/if}
{/if}
