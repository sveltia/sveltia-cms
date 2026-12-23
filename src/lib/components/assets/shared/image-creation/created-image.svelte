<!--
  @component
  Image taken or generated on a panel to create an image, with the buttons to edit it and to go on
  with it. It fills the height given by the panel.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Icon } from '@sveltia/ui';

  import PreviewLayout from '$lib/components/assets/shared/image-creation/preview-layout.svelte';
  import EditImageDialog from '$lib/components/assets/shared/image-editor/edit-image-dialog.svelte';
  import { createBlobURL } from '$lib/services/utils/blob-url.svelte';

  /**
   * @import { Snippet } from 'svelte';
   */

  /**
   * @typedef {object} Props
   * @property {File} file Image.
   * @property {boolean} [disabled] Whether the image can’t be used now, as it’s being replaced.
   * @property {Snippet} [actions] Other buttons, placed before Done.
   * @property {(file: File) => void} onEdit Called with the edited image.
   * @property {() => void} onDone Called once the user is done.
   */

  /** @type {Props} */
  let { file, disabled = false, actions, onEdit, onDone } = $props();

  let editing = $state(false);
  /**
   * Image being edited, which is kept until the dialog is closed, so the changes canceled don’t
   * come back once it’s opened again.
   * @type {File | undefined}
   */
  let editedFile = $state.raw();

  const url = createBlobURL(() => file);
</script>

<PreviewLayout>
  <img src={url.current} alt={_('image_creation.capture.preview')} />
  {#snippet buttons()}
    <Button
      variant="secondary"
      iconic
      {disabled}
      aria-label={_('image_creation.capture.edit')}
      onclick={() => {
        editedFile = file;
        editing = true;
      }}
    >
      {#snippet startIcon()}
        <Icon name="edit" />
      {/snippet}
    </Button>
    {@render actions?.()}
    <Button variant="primary" label={_('done')} {disabled} onclick={onDone} />
  {/snippet}
</PreviewLayout>

<EditImageDialog
  bind:open={editing}
  blob={editedFile}
  name={file.name}
  onSave={onEdit}
  onClose={() => {
    editedFile = undefined;
  }}
/>
