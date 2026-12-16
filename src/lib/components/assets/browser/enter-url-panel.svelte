<!--
  @component
  Enter URL panel of the asset picker. The URL can be inserted as is, or the file can be retrieved
  from it to be stored with the others. A retrieval in progress is cancelled once the URL is changed
  or the panel is gone, e.g. as another location is selected or the dialog is closed.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Button, EmptyState, TextInput } from '@sveltia/ui';
  import { onDestroy } from 'svelte';

  import {
    getRetrievalErrorKey,
    isRetrievableURL,
    retrieveFileFromURL,
  } from '$lib/services/assets/browser/url-retrieval';

  /**
   * @import { MediaLibraryAssetKind } from '$lib/types/private';
   * @import { URLRetrievalError } from '$lib/services/assets/browser/url-retrieval';
   */

  /**
   * @typedef {object} Props
   * @property {string} url URL entered, to be bound.
   * @property {MediaLibraryAssetKind} [kind] Asset kind.
   * @property {number} [maxSize] Maximum size of a file to be retrieved, in bytes.
   * @property {() => void} onInput Called when the URL is changed by the user.
   * @property {(file: File) => void} [onRetrieve] Called with the file retrieved from the URL.
   * Retrieving isn’t offered without it.
   */

  /** @type {Props} */
  let {
    url = $bindable(),
    kind = undefined,
    maxSize = undefined,
    onInput,
    onRetrieve = undefined,
  } = $props();

  const id = $props.id();

  /** Whether the file is being retrieved. */
  let retrieving = $state(false);
  /**
   * Why the file couldn’t be retrieved, if it couldn’t.
   * @type {URLRetrievalError | undefined}
   */
  let error = $state();
  /**
   * Controller to cancel the retrieval in progress, if any.
   * @type {AbortController | undefined}
   */
  let controller;

  /**
   * Cancel the retrieval in progress, if any, and clear the result of the last one.
   */
  const reset = () => {
    controller?.abort();
    controller = undefined;
    retrieving = false;
    error = undefined;
  };

  /**
   * Retrieve the file. If it can’t be retrieved, typically because the server doesn’t allow
   * cross-origin requests, tell the user why; the URL can still be inserted as is.
   */
  const retrieve = async () => {
    reset();

    controller = new AbortController();

    const { signal } = controller;

    retrieving = true;

    const result = await retrieveFileFromURL({ url, kind, maxSize, signal });

    // The URL or the location has been changed, or the dialog closed, in the meantime
    if (signal.aborted) {
      return;
    }

    reset();

    if (result.file) {
      onRetrieve?.(result.file);
    } else {
      ({ error } = result);
    }
  };

  onDestroy(() => {
    controller?.abort();
  });
</script>

<EmptyState>
  <div role="none" id="{id}-label">
    {kind === 'image' ? _('assets_dialog.enter_image_url') : _('assets_dialog.enter_file_url')}
  </div>
  <TextInput
    dir="ltr"
    bind:value={url}
    flex
    aria-labelledby="{id}-label"
    oninput={() => {
      reset();
      onInput();
    }}
  />
  {#if onRetrieve}
    <div role="none" class="retrieval">
      <Button
        variant="tertiary"
        label={_('assets_dialog.retrieve_url')}
        disabled={retrieving || !isRetrievableURL(url)}
        onclick={retrieve}
      />
      <div role="status" class="status">
        {#if retrieving}
          {_('assets_dialog.retrieving_url')}
        {/if}
      </div>
      {#if error}
        <Alert status="error">
          {_(`assets_dialog.retrieve_url_error.${getRetrievalErrorKey(error, kind)}`)}
        </Alert>
      {/if}
    </div>
  {/if}
</EmptyState>

<style>
  .retrieval {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }

  .status {
    font-size: var(--sui-font-size-small);
  }
</style>
