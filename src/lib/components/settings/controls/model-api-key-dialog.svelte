<!--
  @component
  Dialog asking for the API key of the AI service that does a task, with a picker to select another
  model. It’s rendered once for the whole app.
-->
<script>
  import { _ } from '@sveltia/i18n';

  import ApiKeyDialog from '$lib/components/settings/controls/api-key-dialog.svelte';
  import ModelPreferenceSelector from '$lib/components/settings/controls/model-preference-selector.svelte';

  /**
   * @import { ModelPreference } from '$lib/services/integrations/ai/model-preference';
   */

  /**
   * @typedef {object} Props
   * @property {ModelPreference} preference Choice of the model.
   * @property {string} strKeyPrefix Prefix of the keys of the strings of the task: `select_model`,
   * `description` and `description_custom`.
   */

  /** @type {Props} */
  const { preference, strKeyPrefix } = $props();
</script>

<ApiKeyDialog
  open={!!preference.apiKeyRequest.current}
  title={_('image_analysis.title')}
  service={preference.getSelected().service}
  {strKeyPrefix}
  onSettle={(apiKey) => {
    preference.apiKeyRequest.current?.respond(apiKey);
  }}
>
  <ModelPreferenceSelector ariaLabel={_(`${strKeyPrefix}.select_model`)} {preference} />
</ApiKeyDialog>
