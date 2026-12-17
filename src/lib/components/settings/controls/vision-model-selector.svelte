<!--
  @component
  Picker of the AI model that describes images.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import ModelOptionSelect from '$lib/components/settings/controls/model-option-select.svelte';
  import {
    getSelectedVisionModelOptionValue,
    getVisionModelOptionGroups,
    selectVisionModel,
  } from '$lib/services/integrations/ai/vision';
</script>

<ModelOptionSelect
  ariaLabel={_('prefs.media.vision.select_model')}
  groups={getVisionModelOptionGroups()}
  value={getSelectedVisionModelOptionValue()}
  onSelect={selectVisionModel}
/>
