<!--
  @component
  Edit Image dialog, where an image can be cropped, rotated and resized. The edited image is given
  to the `onSave` handler as a new file with the same name and format. The changes are kept while
  the same image is given, so the dialog can be opened again if the file couldn’t be saved.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, Button, Dialog, EmptyState, Icon, Slider, Toast } from '@sveltia/ui';

  import Stage from '$lib/components/assets/shared/image-editor/stage.svelte';
  import Toolbar from '$lib/components/assets/shared/image-editor/toolbar.svelte';
  import { SAVE_SHORTCUT } from '$lib/services/app/shortcuts';
  import { createImageEditor } from '$lib/services/assets/image-editor/editor.svelte';
  import { loadEditableImage, renderEditedImage } from '$lib/services/assets/image-editor/file';
  import { createImageViewport, MAX_ZOOM } from '$lib/services/assets/image-editor/viewport.svelte';

  /**
   * @import { EditableImage } from '$lib/services/assets/image-editor/file';
   * @import { ImageEdit } from '$lib/services/assets/image-editor/geometry';
   */

  /**
   * @typedef {object} Props
   * @property {boolean} [open] Whether to open the dialog.
   * @property {Blob | undefined} blob Image file.
   * @property {string} name File name.
   * @property {(file: File, edit: ImageEdit) => void} onSave Called with the edited image and
   * what has been done to it when the dialog is closed with the Save button.
   * @property {() => void} [onClose] Called whenever the dialog is closed, after `onSave`.
   */

  /** @type {Props} */
  let { open = $bindable(false), blob, name, onSave, onClose = undefined } = $props();

  const editor = createImageEditor();
  const viewport = createImageViewport(editor);

  /** @type {EditableImage | undefined} */
  let image = $state.raw();
  let loadFailed = $state(false);
  let saveFailed = $state(false);
  let toolbarHeight = $state(0);
  /**
   * Arguments of the `onSave` handler, to be called once the dialog is closed.
   * @type {Parameters<Props['onSave']> | undefined}
   */
  let result;

  const minPercentage = $derived(Math.round(viewport.minZoom * 100));
  const percentage = $derived(Math.round(viewport.zoom * 100));

  $effect(() => {
    if (!blob) {
      return undefined;
    }

    let cancelled = false;
    /** @type {string | undefined} */
    let url;

    loadFailed = false;

    (async () => {
      try {
        const loadedImage = await loadEditableImage(blob);

        ({ url } = loadedImage);

        if (cancelled) {
          URL.revokeObjectURL(url);

          return;
        }

        const { width, height } = loadedImage;

        editor.load({ width, height });
        viewport.fit();
        image = loadedImage;
      } catch {
        loadFailed = !cancelled;
      }
    })();

    return () => {
      cancelled = true;
      image = undefined;

      if (url) {
        URL.revokeObjectURL(url);
      }
    };
  });

  $effect(() => {
    // The toolbar floats above the bottom edge
    viewport.bottomInset = toolbarHeight ? toolbarHeight + 12 : 0;
  });

  /**
   * Draw the edited image. The dialog is kept open if it fails, or if it has been closed with the
   * Escape key, and may have been opened for another image, in the meantime.
   * @returns {Promise<boolean>} Whether to close the dialog.
   */
  const render = async () => {
    const source = /** @type {EditableImage} */ (image);
    const { region, width, height } = editor;

    try {
      const file = await renderEditedImage({
        image: source,
        region,
        size: { width, height },
        name,
      });

      if (!open || image !== source) {
        return false;
      }

      result = [file, { size: { width: source.width, height: source.height }, region }];

      return true;
    } catch {
      saveFailed = open;

      return false;
    }
  };
</script>

<Dialog
  title={_('edit_x', { values: { name } })}
  size="x-large"
  bind:open
  focusInput={false}
  okLabel={_('save')}
  okShortcuts={SAVE_SHORTCUT}
  okDisabled={!image || !editor.modified}
  onBeforeOk={render}
  onOk={() => {
    onSave(.../** @type {Parameters<Props['onSave']>} */ (result));
  }}
  onClose={() => {
    result = undefined;
    onClose?.();
  }}
>
  <div role="none" class="wrapper">
    {#if image}
      <Stage {image} {editor} {viewport} />
      <Toolbar {editor} bind:height={toolbarHeight} />
    {:else if loadFailed}
      <EmptyState>
        <Alert status="error">{_('image_editor.load_failed')}</Alert>
      </EmptyState>
    {/if}
  </div>
  {#snippet footerExtra()}
    {#if image}
      <div role="none" class="zoom">
        <Button
          variant="ghost"
          iconic
          aria-label={_('image_editor.fit_to_screen')}
          disabled={viewport.fitted}
          onclick={() => {
            viewport.fit();
          }}
        >
          {#snippet startIcon()}
            <Icon name="fit_screen" />
          {/snippet}
        </Button>
        <Slider
          sliderLabel={_('image_editor.zoom')}
          min={minPercentage}
          max={MAX_ZOOM * 100}
          bind:value={
            () => percentage,
            (value) => {
              if (value === minPercentage) {
                viewport.fit();
              } else {
                viewport.zoomTo(value / 100);
              }
            }
          }
        />
        <span role="none" class="percentage">{percentage}%</span>
      </div>
    {/if}
  {/snippet}
</Dialog>

<Toast bind:show={saveFailed}>
  <Alert status="error">{_('image_editor.save_failed')}</Alert>
</Toast>

<style>
  .wrapper {
    position: relative;
    overflow: hidden;
    border-radius: var(--sui-border-radius-md);
    height: 60dvh;
    max-height: 800px;
    background-color: var(--sui-color-background-tertiary);

    @media (width < 768px) {
      height: 66dvh;
    }
  }

  .zoom {
    flex: auto;
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    max-width: 220px;
    --sui-slider-base-width: 100%;

    :global(.slider) {
      flex: auto;
      min-width: 0;
    }
  }

  .percentage {
    flex: none;
    min-width: 5ch;
    font-size: var(--sui-font-size-sm);
    font-variant-numeric: tabular-nums;

    /* Leave the room to the slider */
    @media (width < 768px) {
      display: none;
    }
  }
</style>
