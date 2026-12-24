<!--
  @component
  First step of adding or editing a model the user defines: the provider, which is a built-in one,
  a custom endpoint the user has added, or a new custom endpoint.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Dialog, Option, SecretInput, Select, TextInput } from '@sveltia/ui';

  import AiApiTypeSelect from '$lib/components/settings/controls/ai-api-type-select.svelte';
  import AiDialogFields from '$lib/components/settings/controls/ai-dialog-fields.svelte';
  import { CUSTOM_VENDOR } from '$lib/services/integrations/ai';
  import {
    getProviderChoices,
    getProviderDraft,
    NEW_PROVIDER_KEY,
    validateProvider,
  } from '$lib/services/integrations/ai/user-providers';

  /**
   * @import { UserProviderDraft } from '$lib/services/integrations/ai/user-providers';
   * @import { AiApiType } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} open Whether the dialog is open.
   * @property {string} providerKey Key of the selected provider, or `new`.
   * @property {Required<UserProviderDraft>} draft Details of the provider, which are changed by the
   * dialog.
   * @property {string[]} otherIds IDs of the models of the selected provider other than the one
   * being added or edited.
   * @property {boolean} editing Whether a model is being edited rather than added.
   * @property {() => void} onNext Function called when the user moves on to the model.
   */

  /** @type {Props} */
  let {
    open = $bindable(),
    providerKey = $bindable(),
    draft = $bindable(),
    otherIds,
    editing,
    onNext,
  } = $props();

  const choices = $derived(open ? getProviderChoices() : []);
  const custom = $derived(
    providerKey === NEW_PROVIDER_KEY || providerKey.startsWith(`${CUSTOM_VENDOR}:`),
  );
  const problem = $derived(
    custom
      ? validateProvider(
          draft,
          providerKey === NEW_PROVIDER_KEY ? undefined : providerKey,
          otherIds,
        )
      : undefined,
  );
</script>

<Dialog
  bind:open
  title={_(editing ? 'prefs.ai.custom_models.edit' : 'prefs.ai.custom_models.add')}
  okLabel={_('prefs.ai.custom_models.next')}
  okDisabled={!!problem}
  onOk={() => {
    onNext();
  }}
>
  <div role="none">{_('prefs.ai.custom_models.provider_description')}</div>
  <AiDialogFields {open} {problem}>
    <Select
      ariaLabel={_('prefs.ai.custom_models.provider')}
      value={providerKey}
      onChange={(event) => {
        providerKey = event.detail.value;
        draft = getProviderDraft(providerKey);
      }}
    >
      {#each choices as { value, label } (value)}
        <Option {value} {label} selected={value === providerKey} />
      {/each}
      <Option
        value={NEW_PROVIDER_KEY}
        label={_('prefs.ai.custom_models.new_provider')}
        selected={providerKey === NEW_PROVIDER_KEY}
      />
    </Select>
    {#if custom}
      <TextInput
        value={draft.name}
        flex
        ariaLabel={_('prefs.ai.custom_models.provider_name')}
        placeholder={_('prefs.ai.custom_models.provider_name')}
        oninput={(event) => {
          draft.name = /** @type {HTMLInputElement} */ (event.target).value;
        }}
      />
      <AiApiTypeSelect
        value={draft.apiType}
        onSelect={(value) => {
          // An empty value stands for the default, as in `getProviderDraft()`
          draft.apiType = /** @type {AiApiType} */ (value ?? '');
        }}
      />
      <TextInput
        value={draft.url}
        flex
        spellcheck="false"
        ariaLabel={_('prefs.ai.custom_models.url')}
        placeholder={_('prefs.ai.custom_models.url_placeholder')}
        oninput={(event) => {
          draft.url = /** @type {HTMLInputElement} */ (event.target).value;
        }}
      />
      <SecretInput
        value={draft.apiKey}
        flex
        autocomplete="off"
        spellcheck="false"
        ariaLabel={_('prefs.ai.custom_models.api_key')}
        placeholder={_('prefs.ai.custom_models.api_key')}
        oninput={(event) => {
          draft.apiKey = /** @type {HTMLInputElement} */ (event.target).value;
        }}
      />
    {/if}
  </AiDialogFields>
</Dialog>
