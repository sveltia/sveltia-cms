<!--
  @component
  AI panel, where an image is generated from a description by a model of an AI service, with the
  user’s own API key. The image can then be edited, or another one generated. The last image stays
  until then, even if the description is changed, as each one costs the user money.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Button, TextArea } from '@sveltia/ui';
  import { onDestroy } from 'svelte';

  import AiApiKeyForm from '$lib/components/assets/shared/image-creation/ai-api-key-form.svelte';
  import CreatedImage from '$lib/components/assets/shared/image-creation/created-image.svelte';
  import ModelOptionSelect from '$lib/components/settings/controls/model-option-select.svelte';
  import { keepFocusIn } from '$lib/services/app/focus';
  import { AiImageSession } from '$lib/services/assets/image-creation/ai-session.svelte';
  import {
    getImageModelOptionGroups,
    getSelectedImageModel,
    getSelectedImageModelOptionValue,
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
  const { service } = $derived(getSelectedImageModel());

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
  <ModelOptionSelect
    ariaLabel={_('image_creation.ai.model')}
    groups={getImageModelOptionGroups()}
    value={getSelectedImageModelOptionValue()}
    disabled={generating}
    onSelect={(value) => {
      selectImageModel(value);
      session.error = undefined;
    }}
  />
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
