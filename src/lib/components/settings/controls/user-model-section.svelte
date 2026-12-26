<!--
  @component
  Section of the AI settings where the user adds models of their own, with the dialogs to add and
  edit them.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, ConfirmationDialog, Icon } from '@sveltia/ui';

  import AiModelDialog from '$lib/components/settings/controls/ai-model-dialog.svelte';
  import AiProviderDialog from '$lib/components/settings/controls/ai-provider-dialog.svelte';
  import { CUSTOM_VENDOR } from '$lib/services/integrations/ai';
  import {
    deleteUserModel,
    findUserProvider,
    getProviderDraft,
    getUserModels,
    NEW_PROVIDER_KEY,
    saveUserModel,
  } from '$lib/services/integrations/ai/user-providers';

  /**
   * @import { SettingsPanelOnChangeArgs } from '$lib/types/private';
   * @import { ModelRef } from '$lib/services/integrations/ai/user-providers';
   * @import { AiModelConfig } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {(detail: SettingsPanelOnChangeArgs) => void} [onChange] `change` event handler.
   */

  /** @type {Props} */
  const { onChange = undefined } = $props();

  const models = $derived(getUserModels());

  let providerDialogOpen = $state(false);
  let modelDialogOpen = $state(false);
  let deleteDialogOpen = $state(false);
  /** @type {ModelRef | undefined} */
  let original = $state();
  /** @type {ModelRef & { name: string }} */
  let deleting = $state({ providerKey: '', modelId: '', name: '' });
  let providerKey = $state(NEW_PROVIDER_KEY);
  let providerDraft = $state(getProviderDraft(NEW_PROVIDER_KEY));
  /** @type {AiModelConfig} */
  let modelDraft = $state({ id: '' });

  const custom = $derived(providerDraft.vendor === CUSTOM_VENDOR);
  /** IDs of the other models of the selected provider, which can’t be reused. */
  const otherIds = $derived(
    (findUserProvider(providerKey)?.models ?? [])
      .map(({ id }) => id)
      .filter((id) => !(original?.providerKey === providerKey && original.modelId === id)),
  );

  /**
   * Start adding or editing a model.
   * @param {ModelRef} [target] Model to edit. Without it, a model is added.
   */
  const start = (target = undefined) => {
    const provider = target ? findUserProvider(target.providerKey) : undefined;

    original = target;
    providerKey = target?.providerKey ?? NEW_PROVIDER_KEY;
    providerDraft = getProviderDraft(providerKey);
    modelDraft = /** @type {AiModelConfig} */ (
      JSON.parse(
        JSON.stringify(provider?.models?.find(({ id }) => id === target?.modelId) ?? { id: '' }),
      )
    );
    providerDialogOpen = true;
  };
</script>

<section>
  <h3>{_('prefs.ai.custom_models.title')}</h3>
  <p>{_('prefs.ai.custom_models.description')}</p>
  {#if models.length}
    <ul class="models">
      {#each models as { providerKey: key, providerLabel, label, model } (`${key}/${model.id}`)}
        <li>
          <span class="name">{label}</span>
          <span class="provider">{providerLabel}</span>
          <Button
            variant="ghost"
            size="small"
            iconic
            tooltip="{_('prefs.ai.custom_models.edit')}: {label}"
            aria-label="{_('prefs.ai.custom_models.edit')}: {label}"
            onclick={() => {
              start({ providerKey: key, modelId: model.id });
            }}
          >
            {#snippet startIcon()}
              <Icon name="edit" />
            {/snippet}
          </Button>
          <Button
            variant="ghost"
            size="small"
            iconic
            tooltip="{_('prefs.ai.custom_models.delete')}: {label}"
            aria-label="{_('prefs.ai.custom_models.delete')}: {label}"
            onclick={() => {
              deleting = { providerKey: key, modelId: model.id, name: label };
              deleteDialogOpen = true;
            }}
          >
            {#snippet startIcon()}
              <Icon name="delete" />
            {/snippet}
          </Button>
        </li>
      {/each}
    </ul>
  {/if}
  <div role="none">
    <Button
      variant="secondary"
      label={_('prefs.ai.custom_models.add')}
      onclick={() => {
        start();
      }}
    />
  </div>
</section>

<AiProviderDialog
  bind:open={providerDialogOpen}
  bind:providerKey
  bind:draft={providerDraft}
  {otherIds}
  editing={!!original}
  onNext={() => {
    modelDialogOpen = true;
  }}
/>

<AiModelDialog
  bind:open={modelDialogOpen}
  bind:model={modelDraft}
  {custom}
  providerUrl={providerDraft.url}
  {otherIds}
  editing={!!original}
  onBack={() => {
    modelDialogOpen = false;
    providerDialogOpen = true;
  }}
  onSave={() => {
    saveUserModel({
      providerKey: providerKey === NEW_PROVIDER_KEY ? undefined : providerKey,
      provider: providerDraft,
      model: modelDraft,
      original,
    });
    onChange?.({ message: _('prefs.changes.model_saved'), status: 'success' });
  }}
/>

<ConfirmationDialog
  bind:open={deleteDialogOpen}
  title={_('prefs.ai.custom_models.delete')}
  okLabel={_('delete')}
  onOk={() => {
    deleteUserModel(deleting);
    onChange?.({ message: _('prefs.changes.model_deleted'), status: 'success' });
  }}
>
  {_('prefs.ai.custom_models.confirm_delete', { values: { model: deleting.name } })}
</ConfirmationDialog>

<style lang="scss">
  .models {
    list-style: none;
    margin: 12px 0;
    padding: 0;

    li {
      border-block: 1px solid var(--sui-color-border-secondary);
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 36px;
      padding-inline: 4px;

      & + li {
        border-block-start-width: 0;
      }
    }

    .name {
      font-weight: var(--sui-font-weight-bold, bold);
    }

    .provider {
      flex: auto;
      color: var(--sui-color-text-secondary);
    }
  }
</style>
