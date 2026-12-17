<!--
  @component
  AI panel, where an image is generated from a description by a model of an AI service, with the
  user’s own API key. The image can then be edited, or another one generated. The last image stays
  until then, even if the description is changed, as each one costs the user money.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Button, Option, OptionGroup, Select, TextArea } from '@sveltia/ui';
  import { onDestroy } from 'svelte';

  import AiApiKeyForm from '$lib/components/assets/shared/image-creation/ai-api-key-form.svelte';
  import CreatedImage from '$lib/components/assets/shared/image-creation/created-image.svelte';
  import { keepFocusIn } from '$lib/services/app/focus';
  import { AiImageSession } from '$lib/services/assets/image-creation/ai-session.svelte';
  import {
    getAiImageServices,
    getSelectedImageModel,
    selectImageModel,
  } from '$lib/services/integrations/ai/image-models';

  /**
   * @typedef {object} Props
   * @property {string} [accept] File types accepted by the field, if any.
   * @property {(file: File) => void} onCreate Called with the image once the user is done.
   */

  /** @type {Props} */
  let { accept, onCreate } = $props();

  const session = new AiImageSession();

  /** @type {HTMLElement | undefined} */
  let container = $state();

  const { file, error, generating, keyRequired } = $derived(session);
  const { service, model } = $derived(getSelectedImageModel());

  /**
   * Keep the focus within the panel once the control clicked is gone.
   */
  const keepFocus = () => {
    if (container) {
      keepFocusIn(container);
    }
  };

  onDestroy(() => {
    session.cancel();
  });
</script>

<div
  role="group"
  class="panel"
  aria-label={_('image_creation.methods.ai')}
  tabindex="-1"
  bind:this={container}
>
  <Select
    ariaLabel={_('image_creation.ai.model')}
    value={model.id}
    disabled={generating}
    onChange={({ detail: { value } }) => {
      // The drop-down list also calls this once it’s shown, when the user hasn’t picked anything
      if (value !== model.id) {
        selectImageModel(value);
        session.error = undefined;
      }
    }}
  >
    {#each getAiImageServices() as { serviceId, providerLabel, imageModels } (serviceId)}
      <OptionGroup label={providerLabel}>
        {#each imageModels as { id, name } (id)}
          <Option label={name} value={id} selected={id === model.id} />
        {/each}
      </OptionGroup>
    {/each}
  </Select>
  {#if keyRequired}
    {#key service.serviceId}
      <AiApiKeyForm
        {service}
        rejected={error?.type === 'invalid_key'}
        message={error?.message}
        onSave={() => {
          session.error = undefined;
          keepFocus();
        }}
      />
    {/key}
  {:else}
    <TextArea
      dir="auto"
      flex
      rows={3}
      aria-label={_('image_creation.ai.prompt')}
      placeholder={_('image_creation.ai.prompt')}
      readonly={generating}
      bind:value={session.prompt}
    />
    <div role="none" class="actions">
      <Button
        variant={file ? 'secondary' : 'primary'}
        label={file ? _('image_creation.ai.generate_again') : _('image_creation.ai.generate')}
        disabled={generating || !session.prompt.trim()}
        onclick={async () => {
          // The button is disabled in the meantime, which would drop the focus
          container?.focus();
          await session.generate({ accept });
          // The content is replaced if the API key has been rejected, or the whole panel is gone
          keepFocus();
        }}
      />
      {#if generating}
        <Button
          variant="secondary"
          label={_('cancel')}
          onclick={() => {
            session.cancel();
            keepFocus();
          }}
        />
      {/if}
      <div role="status">
        {#if generating}
          {_('image_creation.ai.generating')}
        {:else if file && !error}
          {_('image_creation.ai.generated')}
        {/if}
      </div>
    </div>
    {#if error}
      <Alert status="error">
        <div role="none">
          {_(`image_creation.ai.error.${error.type}`, { values: { service: service.apiLabel } })}
          {#if error.message}
            <!-- The message comes from the service, always in English -->
            <div role="none" lang="en" dir="ltr">{error.message}</div>
          {/if}
        </div>
      </Alert>
    {/if}
  {/if}
  {#if file}
    <div role="none" class="result">
      <CreatedImage
        {file}
        disabled={generating}
        onEdit={(newFile) => {
          session.file = newFile;
        }}
        onDone={() => {
          onCreate(file);
        }}
      />
    </div>
  {/if}
</div>

<style>
  .panel {
    display: flex;
    flex-direction: column;
    gap: 12px;
    height: 100%;

    > :global(*) {
      flex: none;
    }

    &:focus {
      outline: none;
    }
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
  }

  .panel > .result {
    flex: auto;
  }
</style>
