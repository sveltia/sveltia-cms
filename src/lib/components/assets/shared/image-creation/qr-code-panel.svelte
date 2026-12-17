<!--
  @component
  QR Code panel, where a QR code is generated from text or a URL. The preview goes away once the
  text or the format is changed, as it no longer matches.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Button, EmptyState, Radio, RadioGroup, TextInput } from '@sveltia/ui';
  import { onDestroy } from 'svelte';

  import { createQRCode, QR_CODE_FORMATS } from '$lib/services/assets/image-creation/qr-code';
  import { createBlobURL } from '$lib/services/utils/blob-url.svelte';
  import { createLatestGuard } from '$lib/services/utils/scheduling';

  /**
   * @import { QRCodeError, QRCodeFormat } from '$lib/services/assets/image-creation/qr-code';
   */

  /**
   * @typedef {object} Props
   * @property {(file: File) => void} onCreate Called with the image once the user is done.
   */

  /** @type {Props} */
  let { onCreate } = $props();

  const id = $props.id();

  let text = $state('');
  /** @type {QRCodeFormat} */
  let format = $state(QR_CODE_FORMATS[0]);
  /** @type {File | undefined} */
  let file = $state.raw();
  /** @type {QRCodeError | undefined} */
  let error = $state();
  /**
   * Guard for {@link generate}, so the result of an earlier request is ignored.
   */
  const requestGuard = createLatestGuard();
  const previewURL = createBlobURL(() => file);

  /**
   * Clear the result of the last request, and ignore that of the one in progress, if any.
   * @returns {() => boolean} Function telling whether nothing has been reset since.
   */
  const reset = () => {
    file = undefined;
    error = undefined;

    return requestGuard.next();
  };

  /**
   * Generate the QR code.
   */
  const generate = async () => {
    const isLatest = reset();
    const result = await createQRCode({ text: text.trim(), format });

    // The text or the format has been changed in the meantime
    if (!isLatest()) {
      return;
    }

    ({ file, error } = result);
  };

  onDestroy(reset);
</script>

<EmptyState>
  <div role="none" id="{id}-label">{_('image_creation.qr_code.text')}</div>
  <TextInput dir="auto" flex bind:value={text} aria-labelledby="{id}-label" oninput={reset} />
  <div role="none" class="options">
    <RadioGroup
      ariaLabel={_('image_creation.qr_code.format')}
      onChange={({ detail }) => {
        format = /** @type {QRCodeFormat} */ (detail.value);
        reset();
      }}
    >
      {#each QR_CODE_FORMATS as value (value)}
        <Radio {value} checked={value === format}>{value.toUpperCase()}</Radio>
      {/each}
    </RadioGroup>
    <Button
      variant={file ? 'tertiary' : 'primary'}
      label={_('image_creation.qr_code.generate')}
      disabled={!text.trim()}
      onclick={generate}
    />
  </div>
  <div role="status" class="status">
    {#if file}
      {_('image_creation.qr_code.generated')}
    {/if}
  </div>
  {#if error}
    <Alert status="error">{_(`image_creation.qr_code.error.${error}`)}</Alert>
  {/if}
  {#if file}
    <img src={previewURL.current} alt={_('image_creation.qr_code.preview')} />
    <Button
      variant="primary"
      label={_('done')}
      onclick={() => {
        onCreate(/** @type {File} */ (file));
      }}
    />
  {/if}
</EmptyState>

<style>
  .options {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 16px;
  }

  .status {
    font-size: var(--sui-font-size-small);
  }

  img {
    width: 200px;
    height: 200px;
  }
</style>
