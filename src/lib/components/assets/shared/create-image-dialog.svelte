<!--
  @component
  Create Image dialog of the Asset Library, where a new image can be created in the same way as in
  the Select Image dialog, instead of being uploaded.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Dialog, Icon, Listbox, Option, Select } from '@sveltia/ui';

  import ImageCreationPanel from '$lib/components/assets/shared/image-creation/image-creation-panel.svelte';
  import { env } from '$lib/services/user/env.svelte';

  /**
   * @import { ImageCreationMethod } from '$lib/services/assets/image-creation/methods';
   * @import { ImageCreationMethodName, SharedMediaLibraryOptions } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether to open the dialog.
   * @property {ImageCreationMethod[]} methods Ways to create an image offered. At least one.
   * @property {SharedMediaLibraryOptions} [options] Options of the media library the image goes to.
   * @property {(file: File) => void} onCreate Called with the image once the dialog is closed.
   */

  /** @type {Props} */
  let { open = $bindable(false), methods, options = {}, onCreate } = $props();

  const id = $props.id();

  /**
   * Method selected at first. The camera is turned on as soon as it’s selected, so it’s left for
   * the user to pick, unless there is nothing else.
   */
  const initialName = $derived((methods.find(({ name }) => name !== 'camera') ?? methods[0]).name);
  let selectedName = $derived(initialName);
  /**
   * Image created, to be handed over once the dialog is closed.
   * @type {File | undefined}
   */
  let file;
  /**
   * Whether the panel is rendered. The content of the dialog stays mounted while a dialog within
   * it, like Edit Image, is still open, so the panel has to be removed on its own for that dialog
   * to be closed and the camera to be turned off.
   */
  let panelShown = $state(false);

  const Selector = $derived(env.isSmallScreen ? Select : Listbox);
</script>

<Dialog
  title={_('image_creation.title')}
  size="large"
  showOk={false}
  focusInput={false}
  bind:open
  onOpening={() => {
    panelShown = true;
  }}
  onClose={() => {
    const createdFile = file;

    file = undefined;
    panelShown = false;
    // Don’t turn the camera on as soon as the dialog is opened again
    selectedName = initialName;

    if (createdFile) {
      onCreate(createdFile);
    }
  }}
>
  <div role="none" class="wrapper">
    <Selector
      ariaLabel={_('image_creation.methods_label')}
      aria-controls="{id}-panel"
      filterThreshold={-1}
      onChange={(event) => {
        selectedName = /** @type {ImageCreationMethodName} */ (event.detail.name);
      }}
    >
      {#each methods as { name, icon } (name)}
        <Option {name} label={_(`image_creation.methods.${name}`)} selected={name === selectedName}>
          {#snippet startIcon()}
            <Icon name={icon} />
          {/snippet}
        </Option>
      {/each}
    </Selector>
    <div role="none" id="{id}-panel" class="panel">
      {#if panelShown}
        <ImageCreationPanel
          method={selectedName}
          {options}
          onCreate={(createdFile) => {
            file = createdFile;
            open = false;
          }}
        />
      {/if}
    </div>
  </div>
</Dialog>

<style>
  .wrapper {
    display: flex;
    gap: 16px;
    height: 60dvh;
    max-height: 600px;

    @media (width < 768px) {
      flex-direction: column;
    }

    :global(.listbox) {
      flex: none;
      background-color: transparent;

      :global(.option button .icon:not(.check)) {
        display: block;
      }
    }
  }

  .panel {
    flex: auto;
    overflow: auto;
  }
</style>
