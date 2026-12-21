<script>
  import { _ } from '@sveltia/i18n';

  import ModelOptionSelect from '$lib/components/settings/controls/model-option-select.svelte';
  import {
    getSelectedTranslatorOptionValue,
    getTranslatorOptionGroups,
    selectTranslator,
  } from '$lib/services/integrations/translators';
</script>

<ModelOptionSelect
  ariaLabel={_('prefs.i18n.translators.default.select_service')}
  groups={getTranslatorOptionGroups()}
  value={getSelectedTranslatorOptionValue()}
  onSelect={selectTranslator}
/>
