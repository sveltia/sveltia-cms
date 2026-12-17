<!--
  @component
  Dialog asking for the API key of the AI service that describes images. It’s rendered once for the
  whole app, as an image can be described in the Content Editor and the Asset Library.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import ApiKeyDialog from '$lib/components/settings/controls/api-key-dialog.svelte';
  import VisionModelSelector from '$lib/components/settings/controls/vision-model-selector.svelte';
  import {
    getSelectedVisionModel,
    visionApiKeyRequest,
  } from '$lib/services/integrations/ai/vision';
</script>

<ApiKeyDialog
  open={!!visionApiKeyRequest.current}
  title={_('image_analysis.title')}
  service={getSelectedVisionModel().service}
  strKeyPrefix="prefs.media.vision"
  onSettle={(apiKey) => {
    visionApiKeyRequest.current?.respond(apiKey);
  }}
>
  <VisionModelSelector />
</ApiKeyDialog>
