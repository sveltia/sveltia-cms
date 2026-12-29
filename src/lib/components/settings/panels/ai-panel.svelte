<script>
  import { _ } from '@sveltia/i18n';

  import ApiKeySection from '$lib/components/settings/controls/api-key-section.svelte';
  import UserModelSection from '$lib/components/settings/controls/user-model-section.svelte';
  import {
    getAiServiceEntries,
    getWebSearchServiceEntries,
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
</script>

<ApiKeySection
  title={_('prefs.ai.api_keys.title')}
  description={_('prefs.ai.api_keys.description')}
  entries={getAiServiceEntries()}
  getFieldLabel={(service) => _('prefs.ai.field_label', { values: { service } })}
  {onChange}
/>

<UserModelSection {onChange} />

<ApiKeySection
  title={_('prefs.ai.web_search.api_keys.title')}
  description={_('prefs.ai.web_search.api_keys.description')}
  entries={getWebSearchServiceEntries()}
  getFieldLabel={(service) => _('prefs.ai.web_search.field_label', { values: { service } })}
  {onChange}
/>
