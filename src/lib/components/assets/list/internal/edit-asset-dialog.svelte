<script>
  import { _ } from '@sveltia/i18n';
  import { CodeEditor, Dialog, getCodeLanguageFromFileName } from '@sveltia/ui';
  import { untrack } from 'svelte';

  import { runAssetCommit } from '$lib/services/assets/data/commit';
  import { saveAssets } from '$lib/services/assets/data/create';
  import { getAssetBlob } from '$lib/services/assets/info';
  import { editingAsset } from '$lib/services/assets/state';
  import { showAssetOverlay } from '$lib/services/assets/view';
  import { trackPendingWhile } from '$lib/services/contents/editor/pending.svelte';

  /**
   * @import { Asset } from '$lib/types/private';
   */

  const asset = $derived(editingAsset.current);
  let open = $state(false);
  /** @type {Blob | undefined} */
  let blob = $state();
  /** @type {string | undefined} */
  let originalValue = $state();
  /** @type {string | undefined} */
  let currentValue = $state();
  /**
   * Whether the user has changed the text, and the editor has yet to update {@link currentValue},
   * which it does a moment later.
   */
  let pending = $state(false);
  /** Promise resolved once the editor has updated {@link currentValue} with the latest change. */
  let changeSettled = Promise.resolve();
  /** Whether to wrap long lines. Kept here, so the user’s choice carries over to the next file. */
  let wrap = $state(false);
  /** Whether the edited text is being saved, during which the state is kept for a retry. */
  let saving = false;
  /**
   * Whether the dialog was opened from the asset details overlay rather than from the asset list.
   * The dialog closes along with that overlay.
   */
  let openedFromOverlay = false;

  /**
   * Initialize the state.
   */
  const initState = async () => {
    // Called from an effect, which shouldn’t rerun when the overlay is opened or closed
    openedFromOverlay = untrack(() => showAssetOverlay.current);
    blob = await getAssetBlob(/** @type {Asset} */ (asset));
    originalValue = await blob.text();
    currentValue = originalValue;
    open = true;
  };

  /**
   * Reset the state.
   */
  const resetState = () => {
    editingAsset.current = undefined;
    blob = undefined;
    originalValue = undefined;
    currentValue = undefined;
  };

  /**
   * Save the edited asset. If saving fails, the dialog is opened again with the edited text, so the
   * user can retry without losing it.
   */
  const saveAsset = async () => {
    /* v8 ignore next 3 -- the dialog is only shown once the asset is loaded */
    if (!asset || !blob) {
      return;
    }

    // Set right away, as the dialog closes before the change made just now is settled
    saving = true;

    await changeSettled;

    // The change may have been undone
    if (currentValue === originalValue) {
      saving = false;
      resetState();

      return;
    }

    const { folder, name } = asset;
    const text = /** @type {string} */ (currentValue);
    const { type } = blob;

    const { ok } = await runAssetCommit(
      () =>
        saveAssets(
          {
            folder,
            files: [new File([text], name, { type })],
            originalAssets: [asset],
          },
          { commitType: 'uploadMedia' },
        ),
      { failure: 'saving_asset_failed' },
    );

    saving = false;

    if (!ok) {
      // The asset details overlay the dialog was opened from may have been closed in the meantime
      if (!openedFromOverlay || showAssetOverlay.current) {
        open = true;

        return;
      }
    }

    resetState();
  };

  /* v8 ignore start -- read while the dialog is open, or closing with the text already reset */
  const title = $derived(_('edit_x', { values: { name: asset?.name ?? '' } }));
  const lang = $derived(getCodeLanguageFromFileName(asset?.name ?? ''));

  /**
   * Get the text for the editor, which can’t take `undefined`. The text is reset as the dialog
   * starts closing, while the editor is still there.
   * @returns {string} Text.
   */
  const getCode = () => currentValue ?? '';
  /* v8 ignore stop */

  /**
   * Update the text with what the user has typed.
   * @param {string} value Text.
   */
  const setCode = (value) => {
    currentValue = value;
  };

  $effect(() => {
    if (asset && blob === undefined) {
      initState();
    }
  });

  // The editor passes a change on a moment later, so a save right after a change waits for it
  trackPendingWhile(
    () => pending,
    (promise) => {
      changeSettled = promise;
    },
  );

  $effect(() => {
    if (!showAssetOverlay.current && openedFromOverlay) {
      open = false;
    }
  });
</script>

<Dialog
  size="x-large"
  {title}
  bind:open
  okLabel={_('save')}
  okDisabled={!pending && currentValue === originalValue}
  okShortcuts="Accel+S"
  onOk={() => {
    saveAsset();
  }}
  onClose={() => {
    // Keep the state while saving, in case the dialog has to be reopened
    if (!saving) {
      resetState();
    }
  }}
>
  <div role="none" class="wrapper" style:--sui-code-editor-min-height="40dvh">
    <CodeEditor
      bind:code={getCode, setCode}
      bind:pending
      bind:wrap
      {lang}
      flex
      aria-label={title}
    />
  </div>
</Dialog>

<style>
  .wrapper {
    display: contents;
  }
</style>
