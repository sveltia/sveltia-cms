<!--
  @component
  Dialog asking for the API key of the AI service that does a task, with a picker to select another
  model. It’s rendered once, for the whole app or where the task is done.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { onDestroy } from 'svelte';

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
   * @property {string} [title] Title. Default: the one for a Generate button.
   */

  /** @type {Props} */
  const { preference, strKeyPrefix, title = undefined } = $props();

  onDestroy(() => {
    // The place it’s rendered in can be closed with the dialog open, e.g. when the browser goes
    // back. The dialog would otherwise open again with it, for something else
    preference.apiKeyRequest.current?.respond(undefined);
  });
</script>

<ApiKeyDialog
  open={!!preference.apiKeyRequest.current}
  title={title ?? _('image_analysis.title')}
  service={preference.getSelected().service}
  {strKeyPrefix}
  onSettle={(apiKey) => {
    preference.apiKeyRequest.current?.respond(apiKey);
  }}
>
  <ModelPreferenceSelector ariaLabel={_(`${strKeyPrefix}.select_model`)} {preference} />
</ApiKeyDialog>
