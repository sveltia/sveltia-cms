<!--
  @component
  Dialog asking for the API key of a service before a request is made, with a picker to select
  another service instead.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { PromptDialog, Spacer } from '@sveltia/ui';

  import { getServiceDescription } from '$lib/services/integrations/service-description';
  import { getApiKey, isSharedApiKey, saveApiKey } from '$lib/services/user/api-keys';
  import { prefs } from '$lib/services/user/prefs.svelte';

  /**
   * @import { Snippet } from 'svelte';
   * @import { AiService, TranslationService, WebSearchService } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} open Whether the dialog is open.
   * @property {string} title Title.
   * @property {AiService | TranslationService | WebSearchService} service Selected service.
   * @property {string} strKeyPrefix Prefix of the keys of the strings telling what the API key is
   * for: `description` and `description_custom`.
   * @property {(apiKey?: string) => void} onSettle Function called once with the saved API key, or
   * an empty string if the service takes none, or without a key if the dialog is dismissed. It has
   * to close the dialog, and can be called again while the dialog is closing.
   * @property {Snippet} [children] Service picker, if there is more than one service.
   */

  /** @type {Props} */
  let {
    open = $bindable(),
    title,
    service,
    strKeyPrefix,
    onSettle,
    children = undefined,
  } = $props();

  const { serviceId, apiLabel, developerURL, apiKeyURL, apiKeyPattern, apiKeyRequired } =
    $derived(service);

  // eslint-disable-next-line svelte/prefer-writable-derived
  let inputValue = $state('');

  /** Whether an admin provides the key, so the user doesn’t have to enter their own. */
  const keyShared = $derived(isSharedApiKey(serviceId));
  /**
   * Whether the dialog can be confirmed: the entered key has to match the expected pattern, unless
   * a service that takes no key, or one whose key is shared, has been selected on the dialog.
   */
  const isKeyValid = $derived(
    !apiKeyRequired ||
      (keyShared && !inputValue.trim()) ||
      !!apiKeyPattern?.test(inputValue.trim()),
  );

  $effect(() => {
    // Update the input value when a different service is selected
    inputValue = prefs.apiKeys?.[serviceId] ?? '';
  });

  /**
   * Saves the API key to the user preferences if it matches the expected pattern. It’s called when
   * the dialog is confirmed or a key is pasted, not while a key is being typed, because a pattern
   * without a maximum length would match a key cut short.
   */
  const saveKey = () => {
    if (!apiKeyRequired) {
      onSettle('');

      return;
    }

    if (keyShared && !inputValue.trim()) {
      onSettle(getApiKey(serviceId));

      return;
    }

    const apiKey = saveApiKey(serviceId, inputValue, apiKeyPattern);

    if (apiKey !== undefined) {
      onSettle(apiKey);
    }
  };
</script>

<PromptDialog
  bind:open
  bind:value={inputValue}
  {title}
  textboxAttrs={{
    spellcheck: false,
    monospace: true,
    ariaLabel: _('api_key'),
    placeholder: keyShared ? _('additions.provided_by_admin') : undefined,
  }}
  oninput={(event) => {
    if (/** @type {InputEvent} */ (event).inputType === 'insertFromPaste') {
      saveKey();
    }
  }}
  okDisabled={!isKeyValid}
  onOk={() => saveKey()}
  onClose={() => {
    // Settle the request when the dialog is closed without a key being saved, whether it’s
    // cancelled or dismissed. An OK button click has already saved the key, as the button is
    // disabled for an invalid one, and settled it. The dialog doesn’t call this when it has been
    // opened again before it finished closing
    onSettle();
  }}
>
  {#if children}
    {@render children()}
    <Spacer />
  {/if}
  {#if !apiKeyRequired}
    {_('prefs.i18n.translators.no_api_key', { values: { service: apiLabel } })}
  {:else if developerURL && apiKeyURL}
    {@html getServiceDescription(`${strKeyPrefix}.description`, {
      service: apiLabel,
      developerURL,
      apiKeyURL,
    })}
  {:else}
    {_(`${strKeyPrefix}.description_custom`, { values: { service: apiLabel } })}
  {/if}
</PromptDialog>
