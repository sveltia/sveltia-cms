<!--
  @component
  A dialog kept in a chunk of the CMS bundle, which is loaded when the dialog is first opened,
  unless it has been already. The dialog stays mounted from then on, so it can keep its state. If
  the chunk can’t be loaded, the dialog is closed, and the user is told. The props other than those
  below are given to the dialog. This has to be rendered outside of a menu popup, which unmounts its
  content once closed, and would take this along before the chunk arrives. A dialog with other
  bindable props than `open` is rendered with the `dialog` snippet, as those can’t be bound through
  the props given here.
-->
<script>
  import { Alert, Toast } from '@sveltia/ui';
  import { untrack } from 'svelte';

  import { getConnectionErrorKey, getFailureMessage } from '$lib/services/app/connectivity';

  /**
   * @import { Component, Snippet } from 'svelte';
   * @import { LazyModule } from '$lib/services/api/lazy-module';
   */

  /**
   * @typedef {object} Props
   * @property {LazyModule<any>} chunk Loader of the chunk.
   * @property {string} exportName Name the chunk exports the dialog as.
   * @property {string} failureKey Key of the message shown if the chunk can’t be loaded.
   * @property {boolean} [open] Whether to open the dialog. Reset if it can’t be loaded.
   * @property {() => void} [onClose] Called whenever the dialog is closed, including when it’s
   * closed before it could be shown, or can’t be loaded.
   * @property {Snippet<[any, (() => void) | undefined]>} [dialog] Renders the loaded dialog, given
   * the component and `onClose`, in place of the default, which gives it the other props.
   */

  /** @type {Props & Record<string, any>} */
  let {
    chunk,
    exportName,
    failureKey,
    open = $bindable(false),
    onClose = undefined,
    dialog = undefined,
    ...props
  } = $props();

  let showError = $state(false);
  /** @type {string | undefined} */
  let errorReason = $state();
  /** Whether the dialog has been asked to open, and the chunk is still on the way. */
  let waiting = false;

  const LoadedDialog = $derived(
    /** @type {Component<any, any, 'open'> | undefined} */ (
      chunk.loaded.current ? chunk.get()[exportName] : undefined
    ),
  );

  /**
   * Close the dialog that can’t be shown, and tell the user.
   * @param {Error} error Error.
   */
  const onLoadError = (error) => {
    // The dialog may have been closed in the meantime
    if (!waiting) {
      return;
    }

    // eslint-disable-next-line no-console
    console.error(error);
    waiting = false;
    errorReason = getConnectionErrorKey(error);
    showError = true;
    open = false;
    onClose?.();
  };

  $effect(() => {
    const isOpen = open;
    const isLoaded = !!LoadedDialog;

    untrack(() => {
      if (isLoaded) {
        waiting = false;
      } else if (isOpen) {
        waiting = true;
        showError = false;
        chunk.load().catch(onLoadError);
      } else if (waiting) {
        // Closed before it could be shown, so the dialog itself can’t report it
        waiting = false;
        onClose?.();
      }
    });
  });
</script>

{#if LoadedDialog}
  {#if dialog}
    {@render dialog(LoadedDialog, onClose)}
  {:else}
    <LoadedDialog {...props} bind:open {onClose} />
  {/if}
{/if}

<Toast bind:show={showError}>
  <Alert status="error">{getFailureMessage(failureKey, errorReason)}</Alert>
</Toast>
