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
  import FormatSelector from '$lib/components/assets/shared/image-creation/format-selector.svelte';
  import ModelOptionSelect from '$lib/components/settings/controls/model-option-select.svelte';
  import { keepFocusIn } from '$lib/services/app/focus';
  import { AiImageSession } from '$lib/services/assets/image-creation/ai-session.svelte';
  import { convertToFormat, getAcceptedFormats } from '$lib/services/assets/image-creation/format';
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

  const formats = $derived(getAcceptedFormats(accept));
  /** Format selected by the user, which applies to the image already generated as well. */
  let format = $derived(formats[0]);
  /** Whether the image is being converted before it’s handed over. */
  let converting = $state(false);
  /** Whether the image can’t be used now, as it’s being replaced or converted. */
  const busy = $derived(generating || converting);

  /**
   * Keep the focus within the panel once the control clicked is gone.
   */
  const keepFocus = () => {
    if (container) {
      keepFocusIn(container);
    }
  };

  /**
   * Hand over the image in the selected format. It’s only converted at this point, so the user can
   * change the format without paying for another image.
   */
  const finish = async () => {
    const currentFile = /** @type {File} */ (file);

    if (currentFile.type === `image/${format}`) {
      onCreate(currentFile);

      return;
    }

    // The buttons are disabled in the meantime, which would drop the focus
    container?.focus();
    converting = true;

    const newFile = await convertToFormat(currentFile, format);

    converting = false;

    // The panel may be gone
    if (container) {
      onCreate(newFile);
      // The panel stays if the image is too large
      keepFocus();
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
      <FormatSelector
        {formats}
        value={format}
        onChange={(newFormat) => {
          format = newFormat;
        }}
      />
      <Button
        variant={file ? 'secondary' : 'primary'}
        label={file ? _('image_creation.ai.generate_again') : _('image_creation.ai.generate')}
        disabled={busy || !session.prompt.trim()}
        onclick={async () => {
          // The button is disabled in the meantime, which would drop the focus
          container?.focus();
          await session.generate(format);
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
        disabled={busy}
        onEdit={(newFile) => {
          session.file = newFile;
        }}
        onDone={finish}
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
