<!--
  @component ImageKit media library panel component. The ImageKit API doesn’t allow access from the
  browser, so the panel only offers to open the ImageKit Media Library widget, which the
  `ImagekitIframe` component shows, set up for the field.
  @see https://github.com/imagekit-developer/embeddable-media-library
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, EmptyState } from '@sveltia/ui';

  import {
    getWidgetSettings,
    openWidget,
  } from '$lib/services/integrations/media-libraries/cloud/imagekit';

  /**
   * @import { SelectedResource } from '$lib/types/private';
   * @import { MediaField } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {MediaField} [fieldConfig] File/Image field configuration.
   * @property {boolean} [multiple] Whether to allow selecting multiple assets.
   * @property {boolean} [hidden] Whether the panel is hidden.
   * @property {(resources: SelectedResource[]) => void} onSelect Custom `Select` event handler.
   */

  /** @type {Props} */
  let { fieldConfig, multiple = false, hidden = false, onSelect } = $props();
</script>

{#if !hidden}
  <EmptyState>
    <Button
      variant="primary"
      label={_('cloud_storage.imagekit.open_library')}
      onclick={() => {
        openWidget({ settings: getWidgetSettings({ fieldConfig, multiple }), onSelect });
      }}
    />
  </EmptyState>
{/if}
