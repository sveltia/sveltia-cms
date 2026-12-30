<!--
  @component
  Second step of adding or editing a model the user defines: the details of the model.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Dialog, NumberInput, Switch, TextInput } from '@sveltia/ui';

  import AiApiTypeSelect from '$lib/components/settings/controls/ai-api-type-select.svelte';
  import AiDialogFields from '$lib/components/settings/controls/ai-dialog-fields.svelte';
  import { validateModel } from '$lib/services/integrations/ai/user-providers';

  /**
   * @import { AiModelConfig } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} open Whether the dialog is open.
   * @property {boolean} custom Whether the provider is a custom endpoint.
   * @property {string} providerUrl Default endpoint URL of the provider, if any.
   * @property {string[]} otherIds IDs of the other models of the provider.
   * @property {boolean} editing Whether a model is being edited rather than added.
   * @property {AiModelConfig} model Model, which is changed by the dialog.
   * @property {() => void} onBack Function called when the user goes back to the provider.
   * @property {() => void} onSave Function called when the model is saved.
   */

  /** @type {Props} */
  let {
    open = $bindable(),
    custom,
    providerUrl,
    otherIds,
    editing,
    model = $bindable(),
    onBack,
    onSave,
  } = $props();

  /** Numeric token limits of a model, each with the key of its label. */
  const TOKEN_LIMITS = /** @type {const} */ ([
    { key: 'maxInputTokens', labelKey: 'prefs.ai.custom_models.max_input_tokens' },
    { key: 'maxOutputTokens', labelKey: 'prefs.ai.custom_models.max_output_tokens' },
  ]);

  /**
   * Change the options of the model.
   * @param {Partial<AiModelConfig>} changes Options to change.
   */
  const update = (changes) => {
    model = { ...model, ...changes };
  };

  const problem = $derived(validateModel({ model, providerUrl, custom, otherIds }));
</script>

<Dialog
  bind:open
  title={_(editing ? 'prefs.ai.custom_models.edit' : 'prefs.ai.custom_models.add')}
  okLabel={_('save')}
  okDisabled={!!problem}
  onOk={() => {
    onSave();
  }}
>
  <AiDialogFields {open} {problem}>
    <TextInput
      value={model.id}
      flex
      spellcheck="false"
      ariaLabel={_('prefs.ai.custom_models.model_id')}
      placeholder={_('prefs.ai.custom_models.model_id')}
      oninput={(event) => {
        update({ id: /** @type {HTMLInputElement} */ (event.target).value });
      }}
    />
    <TextInput
      value={model.name ?? ''}
      flex
      ariaLabel={_('prefs.ai.custom_models.model_name')}
      placeholder={_('prefs.ai.custom_models.model_name')}
      oninput={(event) => {
        update({ name: /** @type {HTMLInputElement} */ (event.target).value });
      }}
    />
    {#if custom}
      <TextInput
        value={model.url ?? ''}
        flex
        spellcheck="false"
        ariaLabel={_('prefs.ai.custom_models.model_url')}
        placeholder={_('prefs.ai.custom_models.model_url')}
        oninput={(event) => {
          update({ url: /** @type {HTMLInputElement} */ (event.target).value });
        }}
      />
      <AiApiTypeSelect value={model.apiType} onSelect={(apiType) => update({ apiType })} />
    {/if}
    {#each TOKEN_LIMITS as { key, labelKey } (key)}
      <NumberInput
        value={model[key]}
        min={1}
        ariaLabel={_(labelKey)}
        placeholder={_(labelKey)}
        oninput={(event) => {
          const value = Number(/** @type {HTMLInputElement} */ (event.target).value);

          update({ [key]: value > 0 ? value : undefined });
        }}
      />
    {/each}
    <Switch
      bind:checked={
        () => !!model.vision,
        (value) => {
          update({ vision: value });
        }
      }
      label={_('prefs.ai.custom_models.vision')}
    />
    <Switch
      bind:checked={
        () => !!model.thinking,
        (value) => {
          update({ thinking: value });
        }
      }
      label={_('prefs.ai.custom_models.thinking')}
    />
  </AiDialogFields>
  {#snippet footerExtra()}
    <Button variant="tertiary" label={_('back')} onclick={onBack} />
  {/snippet}
</Dialog>
