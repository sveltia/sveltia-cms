<script>
  import { _ } from '@sveltia/i18n';

  import ApiKeySection from '$lib/components/settings/controls/api-key-section.svelte';
  import ModelPreferenceSelector from '$lib/components/settings/controls/model-preference-selector.svelte';
  import { DOCS_BASE_URL } from '$lib/services/app';
  import { visionModelPreference } from '$lib/services/integrations/ai/vision';
  import {
    getCloudStorageServiceEntries,
    getStockPhotoServiceEntries,
    getVideoSearchServiceEntries,
  } from '$lib/services/integrations/api-key-services';

  /**
   * @import { SettingsPanelOnChangeArgs } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {(detail: SettingsPanelOnChangeArgs) => void} [onChange] `change` event handler.
   */

  /** @type {Props} */
  let { onChange = undefined } = $props();

  const enabledStockAssetProviderEntries = $derived(getStockPhotoServiceEntries());
  const enabledCloudServiceEntries = $derived(getCloudStorageServiceEntries());
  const videoSearchServiceEntries = $derived(getVideoSearchServiceEntries());
</script>

<section>
  <h3>{_('prefs.assets.vision.title')}</h3>
  <p>{_('prefs.assets.vision.hint')}</p>
  <div role="none">
    <ModelPreferenceSelector
      ariaLabel={_('prefs.assets.vision.select_model')}
      preference={visionModelPreference}
    />
  </div>
</section>

<ApiKeySection
  title={_('prefs.assets.cloud_storage.api_keys.title')}
  description={enabledCloudServiceEntries.length
    ? _('prefs.assets.cloud_storage.api_keys.description')
    : _('prefs.assets.cloud_storage.no_services')}
  docsURL="{DOCS_BASE_URL}/media"
  entries={enabledCloudServiceEntries}
  getFieldLabel={(service) => _('prefs.assets.cloud_storage.field_label', { values: { service } })}
  {onChange}
/>
<ApiKeySection
  title={_('prefs.assets.stock_photos.api_keys.title')}
  description={enabledStockAssetProviderEntries.length
    ? _('prefs.assets.stock_photos.api_keys.description')
    : _('prefs.assets.stock_photos.no_services')}
  docsURL="{DOCS_BASE_URL}/integrations/stock-photos"
  entries={enabledStockAssetProviderEntries}
  getFieldLabel={(service) => _('prefs.assets.stock_photos.field_label', { values: { service } })}
  {onChange}
/>
{#if videoSearchServiceEntries.length}
  <ApiKeySection
    title={_('prefs.assets.youtube.api_keys.title')}
    description={_('prefs.assets.youtube.api_keys.description')}
    docsURL={videoSearchServiceEntries[0][1].apiKeyURL}
    entries={videoSearchServiceEntries}
    getFieldLabel={(service) => _('prefs.assets.youtube.field_label', { values: { service } })}
    {onChange}
  />
{/if}
