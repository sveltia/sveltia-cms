<script>
  import { _ } from '@sveltia/i18n';
  import { Button } from '@sveltia/ui';
  import { getPathInfo } from '@sveltia/utils/file';

  import EditMetadataDialog from '$lib/components/assets/shared/edit-metadata-dialog-loader.svelte';
  import FileExtensionChangeDialog from '$lib/components/assets/shared/file-extension-change-dialog.svelte';
  import EditableText from '$lib/components/common/editable-text.svelte';
  import ReorderControls from '$lib/components/common/reorder-controls.svelte';
  import FileThumbnail from '$lib/components/contents/details/fields/file/file-thumbnail.svelte';
  import { AssetMetadataForm } from '$lib/services/assets/data/metadata-form.svelte';
  import { formatFileName } from '$lib/services/assets/file-name';
  import {
    canEditDraftAssetMetadata,
    getDraftAssetMetadata,
    updateDraftAssetMetadata,
  } from '$lib/services/contents/draft/asset-metadata';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import {
    getFileDisplayPath,
    getUnsavedFileName,
  } from '$lib/services/contents/fields/file/helpers';
  import { getFileSource } from '$lib/services/contents/fields/file/source';
  import { getDefaultMediaLibraryOptions } from '$lib/services/integrations/media-libraries/default';
  import { fetchYouTubeVideoInfo } from '$lib/services/integrations/media-libraries/youtube';
  import { isEquivalentFileExtension } from '$lib/services/utils/file';
  import { setSourceFile } from '$lib/services/utils/media/image/source-file';

  /**
   * @import {
   * Asset,
   * EditableAssetMetadata,
   * Entry,
   * EntryDraft,
   * InternalLocaleCode,
   * } from '$lib/types/private';
   * @import { FileField, MediaField } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {string} value The file value (URL, blob URL, or file path).
   * @property {string} fieldId The ID of the item, which its value element is identified with.
   * @property {string} [groupFieldId] The ID of the field the item belongs to, whose label and
   * error message describe the item. Defaults to {@link fieldId}, which is the same for a single
   * file.
   * @property {MediaField} fieldConfig Field configuration.
   * @property {boolean} readonly Whether the field is readonly.
   * @property {boolean} invalid Whether the field is invalid.
   * @property {boolean} required Whether the field is required.
   * @property {string} collectionName The collection name.
   * @property {string | undefined} fileName The file name.
   * @property {string} [typedKeyPath] Field key path for field-level media folders.
   * @property {string} [componentName] Custom editor component name for a field-level asset folder.
   * @property {Entry | undefined} entry The entry object.
   * @property {InternalLocaleCode} [locale] Locale being edited, which an entry-relative path is
   * relative to.
   * @property {() => void} [onReplace] Event handler for replace action.
   * @property {() => void} [onRemove] Event handler for remove action.
   * @property {number} [index] Index of the item within a multi-value field.
   * @property {number} [itemCount] Total number of items in a multi-value field.
   * @property {boolean} [dragging] Whether this item is currently being dragged.
   * @property {() => void} [onDragStart] Event handler for the start of a reorder drag.
   * @property {() => void} [onDragEnd] Event handler for the end of a reorder drag.
   * @property {(index: number, action: string) => void} [onMove] Event handler for a reorder
   * shortcut or button, called with the destination index and the `data-action` of the activated
   * control. Reordering is only offered when this is given.
   */

  const entryDraft = getEntryDraftContext();

  /** @type {Props} */
  const {
    value,
    fieldId,
    groupFieldId = fieldId,
    fieldConfig,
    readonly = false,
    invalid = false,
    required = false,
    collectionName = '',
    fileName = undefined,
    typedKeyPath = undefined,
    componentName = undefined,
    entry = undefined,
    locale = undefined,
    onReplace,
    onRemove,
    index = 0,
    itemCount = 1,
    dragging = false,
    onDragStart,
    onDragEnd,
    onMove,
  } = $props();

  /** Whether the file name is being edited. */
  let editing = $state(false);
  /** File name being edited. */
  let newName = $state('');
  /** @type {HTMLInputElement | undefined} */
  let inputElement = $state();
  let showExtensionChangeDialog = $state(false);
  let metadataDialogOpen = $state(false);
  /**
   * Asset whose metadata is being edited, and the values of the Edit Metadata dialog.
   * @type {{ target: { value: string, asset?: Asset }, form: AssetMetadataForm } | undefined}
   */
  let metadataEditing = $state.raw();
  /**
   * Whether the drag handle has been pressed, making this item draggable. Only the handle starts a
   * drag, so the file name and path stay selectable.
   */
  let grabbed = $state(false);

  const { widget: fieldType } = $derived(fieldConfig);
  /** Whether the value is a folder path, with the File field’s `select_folder` option. */
  const isFolder = $derived(
    fieldType === 'file' && /** @type {FileField} */ (fieldConfig).select_folder === true,
  );
  const sortable = $derived(!!onMove && !readonly);
  const getURLArgs = $derived({
    value,
    entry,
    collectionName,
    fileName,
    componentName,
    typedKeyPath,
    fieldConfig,
    locale,
  });
  /** File the value refers to. A folder path doesn’t refer to one. */
  const source = $derived(
    isFolder ? undefined : getFileSource({ ...getURLArgs, draft: entryDraft.current }),
  );
  const asset = $derived(source?.asset);
  /** ID of the YouTube video the value of a Video field refers to, if any. */
  const youtubeId = $derived(source?.youtube?.id);
  /** Title of the YouTube video, once looked up. Empty if it can’t be told. */
  let youtubeTitle = $state('');
  /** File held in the draft, which is there until the entry is saved. */
  const file = $derived(source?.file);
  /**
   * Whether the file is not yet saved to the repository. An unsaved file is a pending upload cached
   * in the draft and referenced with a temporary blob URL, so it can still be renamed.
   */
  const unsaved = $derived(!!file && !!value?.startsWith('blob:'));
  const canRename = $derived(unsaved && !readonly);
  /**
   * Name the unsaved file will be saved with, which is filled with the current draft content if the
   * `filename_template` media library option applies to the file.
   */
  const unsavedFileName = $derived(
    file
      ? /** @type {string} */ (
          getUnsavedFileName({
            draft: /** @type {EntryDraft} */ (entryDraft.current),
            blobURL: value,
          })
        )
      : undefined,
  );
  const oldExtension = $derived(file ? getPathInfo(file.name).extension : undefined);
  /**
   * Sanitized, and possibly slugified, file name to be saved, which may be different from the
   * entered name.
   */
  const finalName = $derived.by(() => {
    const name = newName.trim();

    // An empty name has nothing to slugify
    return name
      ? formatFileName(name, {
          slugificationEnabled: getDefaultMediaLibraryOptions({ fieldConfig }).config
            .slugify_filename,
        })
      : '';
  });
  const newExtension = $derived(getPathInfo(finalName).extension);
  /**
   * Whether the metadata of the asset or unsaved file can be edited, which is saved along with the
   * entry.
   */
  const canEditMetadata = $derived(
    !readonly &&
      !isFolder &&
      !!entryDraft.current &&
      (!!asset || unsaved) &&
      canEditDraftAssetMetadata(entryDraft.current, { value, asset }),
  );

  /**
   * Path to display for the asset or file. For an unsaved file, this is the public path where the
   * file will be stored.
   */
  const fileDisplayPath = $derived(
    getFileDisplayPath({
      draft: /** @type {EntryDraft} */ (entryDraft.current),
      value,
      unsavedFileName,
    }),
  );

  // Show the title of a YouTube video rather than its link, ID or embed code, if it can be told
  $effect(() => {
    const id = youtubeId;
    const controller = new AbortController();

    youtubeTitle = '';

    if (id) {
      fetchYouTubeVideoInfo(id, { signal: controller.signal }).then(
        (info) => {
          if (!controller.signal.aborted) {
            youtubeTitle = info?.title ?? '';
          }
        },
        () => {
          // The value is shown instead
        },
      );
    }

    return () => {
      controller.abort();
    };
  });

  /**
   * Rename the unsaved file by replacing the cached `File` object with a new one. The blob URL,
   * which is the current field value, remains the same, so no other references have to be updated.
   */
  const renameFile = () => {
    /* v8 ignore next 3 -- the file is held in the draft as long as it’s shown here */
    if (!file || !entryDraft.current?.files[value]) {
      return;
    }

    const newFile = new File([file], finalName, {
      type: file.type,
      lastModified: file.lastModified,
    });

    setSourceFile(newFile, file);
    entryDraft.current.files[value].file = newFile;
    // The name is set by hand, so the file name template no longer applies
    delete entryDraft.current.files[value].nameTemplate;
    editing = false;
  };

  /**
   * Apply the entered file name. If the file extension is being changed, ask for confirmation
   * first, because a mismatched extension could make the file unusable.
   * @returns {boolean} Whether the editing ends, which it doesn’t while waiting for the
   * confirmation.
   */
  const applyNewName = () => {
    if (!file || !finalName || finalName === unsavedFileName) {
      return true;
    }

    if (isEquivalentFileExtension(oldExtension, newExtension)) {
      renameFile();

      return true;
    }

    // Keep editing until the change is confirmed
    showExtensionChangeDialog = true;

    return false;
  };

  /**
   * Open the Edit Metadata dialog with the metadata of the asset or unsaved file, including the
   * edits made in the draft so far. An image is shown in it to set its focal point once it has been
   * retrieved, so the dialog doesn’t wait for a download.
   */
  const openMetadataDialog = () => {
    const draft = /** @type {EntryDraft} */ (entryDraft.current);
    const target = { value, asset };
    const form = new AssetMetadataForm({ metadata: getDraftAssetMetadata(draft, target) });

    metadataEditing = { target, form };
    metadataDialogOpen = true;
    form.loadImage({ asset, file, value });
  };

  /**
   * Keep the values of the Edit Metadata dialog in the draft, to be saved along with the entry.
   * @param {EditableAssetMetadata} values Values.
   * @returns {boolean} Whether the values have been kept, which they always are.
   */
  const keepMetadata = (values) => {
    const { target } = /** @type {NonNullable<typeof metadataEditing>} */ (metadataEditing);

    updateDraftAssetMetadata(/** @type {EntryDraft} */ (entryDraft.current), target, values);

    return true;
  };
</script>

<div
  role="none"
  class={['filled', { sortable, 'drag-placeholder': dragging }]}
  draggable={grabbed}
  ondragstart={(/** @type {DragEvent} */ event) => {
    onDragStart?.();

    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      // Firefox doesn’t start a drag unless some data is attached to it
      event.dataTransfer.setData('text/plain', fileDisplayPath);
    }
  }}
  ondragend={() => {
    grabbed = false;
    onDragEnd?.();
  }}
>
  {#if sortable}
    <div role="none" class="reorder-controls">
      <ReorderControls
        {index}
        {itemCount}
        disabled={itemCount < 2}
        onGrab={() => {
          grabbed = true;
        }}
        onRelease={() => {
          grabbed = false;
        }}
        {onMove}
      />
    </div>
  {/if}
  <FileThumbnail urlArgs={getURLArgs} {source} {isFolder} {unsavedFileName} />
  <div role="none">
    <div role="none" class="path">
      <EditableText
        id="{fieldId}-value"
        value={youtubeId ? youtubeTitle || value : fileDisplayPath}
        initialText={unsavedFileName}
        bind:editing
        bind:text={newName}
        bind:inputElement
        canEdit={canRename}
        editLabel={_('rename')}
        {readonly}
        {invalid}
        {required}
        applyDisabled={!finalName}
        dir="ltr"
        ariaLabelledby="{groupFieldId}-label"
        ariaErrormessage="{groupFieldId}-error"
        getSelectionEnd={(name) => getPathInfo(name).filename.length}
        onApply={applyNewName}
      />
    </div>
    {#if editing && finalName !== newName.trim()}
      <div role="status" class="note">
        {_('file_will_be_saved_as', { values: { name: finalName } })}
      </div>
    {/if}
    <div role="none">
      {#if canEditMetadata}
        <Button
          variant="tertiary"
          size="small"
          label={_('asset_metadata.edit')}
          aria-controls="{fieldId}-value"
          onclick={openMetadataDialog}
        />
      {/if}
      {#if onReplace}
        <Button
          disabled={readonly}
          variant="tertiary"
          size="small"
          label={_('replace')}
          aria-label={_(`replace_${fieldType}`)}
          aria-controls="{fieldId}-value"
          onclick={() => {
            onReplace();
          }}
        />
      {/if}
      {#if onRemove}
        <Button
          disabled={readonly}
          variant="tertiary"
          size="small"
          label={_('remove')}
          aria-label={_(`remove_${fieldType}`)}
          aria-controls="{fieldId}-value"
          onclick={() => {
            onRemove();
          }}
        />
      {/if}
    </div>
  </div>
</div>

{#if metadataEditing}
  <EditMetadataDialog
    bind:open={metadataDialogOpen}
    form={metadataEditing.form}
    okLabel={_('done')}
    onSave={keepMetadata}
  />
{/if}

<FileExtensionChangeDialog
  bind:open={showExtensionChangeDialog}
  {oldExtension}
  {newExtension}
  okLabel={_('rename')}
  onOk={() => {
    renameFile();
  }}
  onCancel={() => {
    // Go back to the input field, keeping the entered name
    inputElement?.focus();
  }}
/>

<style>
  .filled {
    display: flex !important;
    align-items: center;
    position: relative;
    gap: 12px;
    margin: var(--sui-focus-ring-width);
    background-color: var(--sui-color-background); /* for dragging opacity */

    :global {
      .sui.button.tertiary.small {
        margin: var(--sui-focus-ring-width);
      }
    }

    & > div {
      flex: auto;
      overflow: hidden;

      .note {
        margin: 4px 0;
        color: var(--sui-color-text-secondary);
        font-size: var(--sui-font-size-sm);
      }

      .path {
        @media (width < 768px) {
          font-size: var(--sui-font-size-sm);
        }
      }
    }

    &.sortable {
      gap: 0;
      border-width: 1px;
      border-style: solid;
      border-color: var(--sui-control-border-color) !important;
      border-radius: var(--sui-control-md-border-radius);

      :global {
        .file-thumbnail {
          margin-inline-end: 12px;

          .thumbnail {
            border-radius: 0;
          }

          .preview {
            border-radius: 0;
            border-width: 0 1px 0 0;
          }
        }
      }
    }
  }

  .reorder-controls {
    flex: none !important;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    gap: 4px;
    align-self: stretch;
    width: 28px;
    background-color: var(--sui-color-border-secondary);
  }
</style>
