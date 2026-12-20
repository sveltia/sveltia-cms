<!--
  @component
  Code editor dialog for the text file being edited in the Asset Library.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { CodeEditor, Dialog, getCodeLanguageFromFileName } from '@sveltia/ui';

  import { SAVE_SHORTCUT } from '$lib/services/app/shortcuts';
  import { createAssetEditSession } from '$lib/services/assets/edit-session.svelte';
  import { isEditableImage } from '$lib/services/assets/kinds';
  import { trackPendingWhile } from '$lib/services/contents/editor/pending.svelte';

  /**
   * @import { Asset } from '$lib/types/private';
   */

  const session = createAssetEditSession({
    /**
     * Check if the asset is a text file. An image is edited in a dialog of its own.
     * @param {Asset} asset Asset.
     * @returns {boolean} Result.
     */
    canEdit: ({ name }) => !isEditableImage(name),
    /**
     * Read the text.
     * @param {Blob} blob File.
     * @returns {Promise<{ text: string, type: string }>} Text and MIME type.
     */
    read: async (blob) => ({ text: await blob.text(), type: blob.type }),
  });

  const { asset, content } = $derived(session);
  /** Text being edited, which starts over from that of the file once another one is opened. */
  let currentValue = $derived(content?.text);
  /**
   * Whether the user has changed the text, and the editor has yet to update {@link currentValue},
   * which it does a moment later.
   */
  let pending = $state(false);
  /** Promise resolved once the editor has updated {@link currentValue} with the latest change. */
  let changeSettled = Promise.resolve();
  /** Whether to wrap long lines. Kept here, so the user’s choice carries over to the next file. */
  let wrap = $state(false);

  /**
   * Make the edited file.
   * @param {Asset} originalAsset Original file.
   * @returns {Promise<{ file: File } | undefined>} File, or `undefined` if the change has been
   * undone.
   */
  const getEdit = async ({ name }) => {
    const { text, type } = /** @type {{ text: string, type: string }} */ (content);

    // The dialog closes before the change made just now is settled
    await changeSettled;

    return currentValue === text
      ? undefined
      : { file: new File([/** @type {string} */ (currentValue)], name, { type }) };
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

  // The editor passes a change on a moment later, so a save right after a change waits for it
  trackPendingWhile(
    () => pending,
    (promise) => {
      changeSettled = promise;
    },
  );
</script>

<Dialog
  size="x-large"
  {title}
  bind:open={session.open}
  okLabel={_('save')}
  okDisabled={!pending && currentValue === content?.text}
  okShortcuts={SAVE_SHORTCUT}
  onOk={() => {
    session.save(getEdit);
  }}
  onClose={session.onClose}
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
