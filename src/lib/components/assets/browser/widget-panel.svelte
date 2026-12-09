<!--
  @component Panel of a cloud storage service whose own media library widget is used, as its API
  doesn’t allow access from the browser. A service with the `widget` auth type needs a panel here.
-->
<script>
  import CloudinaryPanel from '$lib/components/assets/browser/cloudinary-panel.svelte';
  import ImagekitPanel from '$lib/components/assets/browser/imagekit-panel.svelte';

  /**
   * @import { Component } from 'svelte';
   * @import { MediaLibraryAssetKind, SelectedResource } from '$lib/types/private';
   * @import { MediaField } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {string} serviceId Service ID.
   * @property {MediaField} [fieldConfig] File/Image field configuration.
   * @property {MediaLibraryAssetKind} [kind] Asset kind.
   * @property {boolean} [multiple] Whether to allow selecting multiple assets.
   * @property {boolean} [hidden] Whether the panel is hidden.
   * @property {(resources: SelectedResource[]) => void} onSelect Custom `Select` event handler.
   */

  /**
   * Panel components, keyed by service ID.
   * @type {Record<string, Component<Omit<Props, 'serviceId'>>>}
   */
  const PANELS = {
    cloudinary: CloudinaryPanel,
    imagekit: ImagekitPanel,
  };

  /** @type {Props} */
  let { serviceId, ...rest } = $props();

  const Panel = $derived(PANELS[serviceId]);
</script>

<Panel {...rest} />
