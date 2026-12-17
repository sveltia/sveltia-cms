<!--
  @component
  Form on the AI panel for entering the API key of the selected AI service, which is saved to the
  user preferences, like one entered on the AI settings panel.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Button, TextInput } from '@sveltia/ui';

  import { getServiceDescription } from '$lib/services/integrations/service-description';
  import { saveApiKey } from '$lib/services/user/api-keys';

  /**
   * @import { AiService } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {AiService} service AI service.
   * @property {boolean} [rejected] Whether the service has rejected the key saved earlier.
   * @property {string} [message] Message from the service telling why, always in English.
   * @property {() => void} onSave Called once the key has been saved.
   */

  /** @type {Props} */
  let { service, rejected = false, message, onSave } = $props();

  let value = $state('');

  const { serviceId, serviceLabel, apiLabel, apiKeyPattern } = $derived(service);
  // Only built-in services, which have these, can generate an image
  const developerURL = $derived(/** @type {string} */ (service.developerURL));
  const apiKeyURL = $derived(/** @type {string} */ (service.apiKeyURL));

  /**
   * Save the key if it looks right. This isn’t called while a key is being typed, because a pattern
   * without a maximum length would match a key cut short.
   */
  const save = () => {
    if (saveApiKey(serviceId, value, apiKeyPattern) !== undefined) {
      value = '';
      onSave();
    }
  };
</script>

<div role="none" class="form">
  {#if rejected}
    <Alert status="error">
      <div role="none">
        {_('image_creation.ai.error.invalid_key', { values: { service: apiLabel } })}
        {#if message}
          <div role="none" lang="en" dir="ltr">{message}</div>
        {/if}
      </div>
    </Alert>
  {/if}
  <div role="none">
    {@html getServiceDescription('image_creation.ai.api_key_description', {
      service: apiLabel,
      developerURL,
      apiKeyURL,
    })}
  </div>
  <div role="none" class="row">
    <TextInput
      dir="ltr"
      flex
      monospace
      spellcheck="false"
      autocomplete="off"
      placeholder={_('api_key')}
      ariaLabel={_('prefs.ai.field_label', { values: { service: serviceLabel } })}
      bind:value
      oninput={(event) => {
        if (/** @type {InputEvent} */ (event).inputType === 'insertFromPaste') {
          save();
        }
      }}
    />
    <Button
      variant="primary"
      label={_('save')}
      disabled={!apiKeyPattern.test(value.trim())}
      onclick={save}
    />
  </div>
</div>

<style>
  .form {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
</style>
