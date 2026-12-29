<!--
  @component
  Implement the editor for the File, Image and Video field types.
  @see https://decapcms.org/docs/widgets/#File
  @see https://decapcms.org/docs/widgets/#Image
  @see https://sveltiacms.app/docs/fields/file
  @see https://sveltiacms.app/docs/fields/image
-->
<script>
  import { sleep } from '@sveltia/utils/misc';
  import { flushSync, tick } from 'svelte';
  import { flip } from 'svelte/animate';

  import SelectAssetsDialog from '$lib/components/assets/browser/select-assets-dialog-loader.svelte';
  import DropZone from '$lib/components/assets/shared/drop-zone.svelte';
  import FileEditorItem from '$lib/components/contents/details/fields/file/file-editor-item.svelte';
  import SelectionFeedbackDialogs from '$lib/components/contents/details/fields/file/selection-feedback-dialogs.svelte';
  import UploadButton from '$lib/components/contents/details/fields/file/upload-button.svelte';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import {
    addMultiValueItems,
    moveMultiValueItem,
    removeMultiValueItem,
  } from '$lib/services/contents/draft/update/list';
  import {
    getFieldEditorContext,
    isInEditorComponent,
  } from '$lib/services/contents/editor/field-context';
  import { trackPendingWhile } from '$lib/services/contents/editor/pending.svelte';
  import { getMediaFieldKind } from '$lib/services/contents/fields';
  import { checkDuplicates } from '$lib/services/contents/fields/file/duplicates.svelte';
  import { createFolderAssetListing } from '$lib/services/contents/fields/file/listing.svelte';
  import {
    getDroppedFileDestination,
    getMediaFieldAssetOptions,
    processResources,
    resolveSelectionResult,
  } from '$lib/services/contents/fields/file/resources';
  import { applySelection, prepareSelection } from '$lib/services/contents/fields/file/selection';
  import { markListItem } from '$lib/services/contents/fields/list/marker';
  import { getAcceptedFileTypes } from '$lib/services/integrations/media-libraries/default';
  import { isMultiple } from '$lib/services/integrations/media-libraries/multiple';
  import { getPreferredLibraryNames } from '$lib/services/integrations/media-libraries/options';
  import { focusAfterRemoval } from '$lib/services/utils/drag-sorting';
  import { createDragSorter } from '$lib/services/utils/drag-sorting.svelte';

  /**
   * @import { FieldEditorProps, SelectedResource } from '$lib/types/private';
   * @import { FileField, ImageField, MediaField } from '$lib/types/public';
   * @import { Snippet } from 'svelte';
   * @import { ProcessResourceResult } from '$lib/services/contents/fields/file/process';
   * @import { ImageTarget } from '$lib/services/contents/fields/image/target';
   * @import { ListItemMarker } from '$lib/services/contents/fields/list/marker';
   * @import { FolderAssetListingOptions } from '$lib/services/contents/fields/file/listing.svelte';
   */

  /**
   * @typedef {object} Props
   * @property {MediaField} fieldConfig Field configuration.
   * @property {string | string[] | undefined} currentValue Field value.
   * @property {() => void} [onRemove] Function called when a single file is removed, in place of
   * clearing the value, e.g. to remove the other properties of an image along with it.
   * @property {Snippet} [items] Items to show in place of the files of a multiple-file field, whose
   * owner renders them along with their other properties. Along with {@link onFilesAdd}.
   * @property {(args: {
   * target: ImageTarget,
   * locate: ListItemMarker['locate'],
   * selectedResources: SelectedResource[],
   * resources: ProcessResourceResult[],
   * }) => Promise<string | undefined>} [onFilesAdd] Function to add the selected files once they’ve
   * been processed, in place of adding them to the value. It returns the photo credits still to be
   * shown, or `undefined` if the files couldn’t be added as the field is gone.
   * @property {boolean} [itemsCollapsed] Whether the {@link items} are collapsed, which hides the
   * upload button as well.
   * @property {boolean} [dropDisabled] Whether to take no dropped files for now, e.g. while one of
   * the {@link items} is being dragged.
   */

  const entryDraft = getEntryDraftContext();

  const {
    valueStoreKey = 'currentValues',
    fieldContext = undefined,
    parentComponentNames = [],
  } = getFieldEditorContext();
  const inEditorComponent = isInEditorComponent(valueStoreKey);
  const componentName = parentComponentNames.at(-1);

  /** @type {FieldEditorProps & Props} */
  let {
    locale,
    keyPath,
    typedKeyPath,
    fieldId,
    fieldConfig,
    currentValue = $bindable(),
    required = true,
    readonly = false,
    invalid = false,
    onRemove = undefined,
    items = undefined,
    onFilesAdd = undefined,
    itemsCollapsed = false,
    dropDisabled = false,
  } = $props();

  let showSelectAssetsDialog = $state(false);
  let replaceMode = $state(false);
  let replaceIndex = $state(-1);
  /** @type {DropZone | undefined} */
  let dropZone = $state();
  /** Number of selections being processed, as files can be dropped while others are processed. */
  let processingCount = $state(0);
  const processing = $derived(processingCount > 0);
  /** @type {ReturnType<typeof SelectionFeedbackDialogs> | undefined} */
  let selectionFeedback = $state();
  /** @type {File[]} */
  let pendingFiles = $state([]);
  /** @type {HTMLElement | undefined} */
  let itemList = $state();
  /** @type {UploadButton | undefined} */
  let uploadButton = $state();

  const {
    widget: fieldType,
    // Field type-specific options
    max = Infinity,
    accept,
    choose_url: canEnterURL = true,
  } = $derived(fieldConfig);
  /** Whether the field takes a folder instead of a file, with the File field’s own option. */
  const selectFolder = $derived(
    fieldType === 'file' && /** @type {FileField} */ (fieldConfig).select_folder === true,
  );
  const entry = $derived(entryDraft.current?.originalEntry);
  /* v8 ignore start -- the editor is only rendered while the draft is there */
  const collectionName = $derived(entryDraft.current?.collectionName ?? '');
  const fileName = $derived(entryDraft.current?.fileName);
  const isIndexFile = $derived(entryDraft.current?.isIndexFile ?? false);
  /* v8 ignore stop */
  const isImageField = $derived(fieldType === 'image');
  const kind = $derived(getMediaFieldKind(fieldType));
  const assetOptions = $derived(
    getMediaFieldAssetOptions({
      collectionName,
      fileName,
      isIndexFile,
      componentName,
      typedKeyPath,
      fieldConfig,
    }),
  );
  const libraryConfig = $derived(assetOptions.libraryConfig);
  // An image field accepts HEIC photos only if they’re converted on upload. A video field only
  // takes videos unless it says otherwise
  const acceptedTypes = $derived(
    getAcceptedFileTypes({
      accept,
      kind,
      transformations: libraryConfig.transformations,
    }),
  );
  const assetLibraryFolderMap = $derived(assetOptions.folderMap);
  const targetFolder = $derived(assetOptions.folder);
  // The existing files a dropped one could replace. One of another type isn’t listed: a dropped
  // file of that type is refused, unless a transformation gives it another name
  const assetListing = createFolderAssetListing(
    /**
     * Get the listing options.
     * @returns {FolderAssetListingOptions} Options.
     */
    () => ({
      draft: entryDraft.current,
      folder: targetFolder,
      locale,
      kind,
      accept: acceptedTypes,
      slugificationEnabled: libraryConfig.slugify_filename,
    }),
  );
  const multiple = $derived(isMultiple(fieldConfig));
  const itemCount = $derived(Array.isArray(currentValue) ? currentValue.length : 0);
  /** Whether a multiple-file field has as many files as it takes, so no more can be dropped. */
  const isFull = $derived(multiple && itemCount >= max);
  const maxSize = $derived(/** @type {number} */ (libraryConfig.max_file_size));
  /**
   * Whether a single file can be removed here. A required field can’t go without one, and within a
   * rich text editor component or a list item it’s the component or the item that gets removed.
   * @see https://github.com/sveltia/sveltia-cms/issues/372
   */
  const showRemoveButton = $derived(
    !required &&
      (!fieldContext ||
        !['rich-text-editor-component', 'single-subfield-list-field'].includes(fieldContext)),
  );
  const itemArgs = $derived({
    fieldConfig,
    readonly,
    invalid,
    required,
    collectionName,
    fileName,
    componentName,
    typedKeyPath,
    entry,
    locale,
  });
  const enabledCloudServiceEntries = $derived(assetOptions.cloudServiceEntries);
  /**
   * Where dropped files go: the repository or a cloud storage service that can upload them.
   */
  const dropTarget = $derived(
    getDroppedFileDestination({
      repositoryAvailable: assetOptions.enabled && !!targetFolder,
      cloudServiceEntries: enabledCloudServiceEntries,
      preferredLibraryNames: getPreferredLibraryNames(fieldConfig),
    }),
  );
  /**
   * Disable the drop zone if no location can take the files, or if several can and none is marked
   * with the `default` option, to avoid confusion about where dropped files will be stored. A
   * folder can’t be dropped at all.
   */
  const allowDrop = $derived(!!dropTarget.destination && !dropTarget.ambiguous && !selectFolder);

  /**
   * Reset the current selection.
   */
  const resetSelection = () => {
    dropZone?.reset();

    if (!multiple) {
      currentValue = '';
      flushSync();
    }
  };

  /**
   * Remove the single file, and move the focus to the upload button that takes its place, as the
   * focused Remove button is gone along with the file.
   */
  const removeSingleFile = async () => {
    if (onRemove) {
      onRemove();
    } else {
      resetSelection();
    }

    await tick();
    uploadButton?.focus();
  };

  /**
   * Handle selected resources.
   * @param {SelectedResource[]} selectedResources Selected resources.
   */
  const onResourcesSelect = async (selectedResources) => {
    const draft = entryDraft.current;

    // The dialog is closed along with the editor, so this is only a race with the editor closing
    /* v8 ignore next 3 */
    if (!draft) {
      return;
    }

    // The editor is reused when the pane switches to another locale, so the value has to be written
    // to the locale the files were picked in, not the one shown once they have been processed
    const originalTarget = {
      draft,
      locale,
      valueStoreKey,
      keyPath,
      typedKeyPath,
      componentName,
      fieldConfig: /** @type {ImageField} */ (fieldConfig),
    };

    // Save the current value so it can be restored if all resources fail validation
    const previousValue = multiple ? undefined : currentValue;

    resetSelection();
    processingCount += 1;

    // The list the field is in, if any, can be edited while the files are processed
    const marker = markListItem(() => draft[valueStoreKey][originalTarget.locale], keyPath);

    // The field must not stay in the processing state if something goes wrong along the way
    try {
      const resources = await processResources({
        draft,
        resources: selectedResources,
        folder: targetFolder,
        libraryConfig,
        accept: acceptedTypes,
        locale: originalTarget.locale,
      });

      const result = resolveSelectionResult({
        resources,
        multiple,
        previousValue,
        inEditorComponent,
      });

      if (onFilesAdd) {
        const credit = await onFilesAdd({
          target: originalTarget,
          locate: marker.locate,
          selectedResources,
          resources,
        });

        if (credit !== undefined) {
          selectionFeedback?.report({ rejected: result.rejected, credit });
        }

        return;
      }

      const selection = await prepareSelection({
        target: originalTarget,
        locate: marker.locate,
        selectedResources,
        resources,
        result,
        previousValue,
      });

      // Another entry may have been opened while the files were being processed, e.g. a large
      // HEIC photo being converted, or the image loaded for its properties. The value would then
      // be written to that entry’s draft, as `<FieldEditor>` writes a single value to the current
      // draft. The list item the field was in may also be gone
      if (entryDraft.current !== draft || !selection) {
        return;
      }

      const { target } = selection;

      const credit = applySelection(selection, () => {
        if (multiple) {
          addMultiValueItems({
            draft,
            locale: target.locale,
            valueStoreKey,
            keyPath: target.keyPath,
            newValues: result.values,
            replaceIndex: replaceMode ? replaceIndex : undefined,
            max,
          });
        } else if (locale === target.locale && keyPath === target.keyPath) {
          currentValue = result.value;
        } else {
          // `<FieldEditor>` would write the bound value to the locale now shown, or where the list
          // item was when this editor was replaced along with the item being moved, so write it to
          // the draft directly
          draft[valueStoreKey][target.locale][target.keyPath] = result.value;
        }
      });

      selectionFeedback?.report({ rejected: result.rejected, credit });
    } finally {
      marker.remove();
      processingCount -= 1;
    }
  };

  /**
   * Handle drop event.
   * @param {object} detail Drop event detail.
   * @param {File[]} detail.files Dropped files.
   */
  const onDrop = async ({ files }) => {
    if (!files.length) {
      return;
    }

    // Dropped files are added, not taken as a replacement for the file last replaced
    replaceMode = false;

    if (dropTarget.destination === 'repository') {
      const replace = await checkDuplicates({ files, listedAssets: assetListing.listedAssets });

      if (replace === undefined) {
        // User cancelled the dialog
        return;
      }

      onResourcesSelect(files.map((file) => ({ file, folder: targetFolder, replace })));
    } else {
      // Open the dialog and pass files to the cloud service panel for upload
      pendingFiles = files;
      showSelectAssetsDialog = true;
    }
  };

  /**
   * Remove an item from the list.
   *
   * The new list is deliberately not assigned to {@link currentValue}: `<FieldEditor>` binds the
   * prop with a getter that recomputes it from the draft, so writing to it here would be discarded
   * anyway. Updating the draft is what makes the list re-render.
   * @param {number} index Index of the item to remove.
   */
  const removeItem = async (index) => {
    const draft = entryDraft.current;

    // The items are gone along with the draft, so this is only a race with the editor closing
    /* v8 ignore next 3 */
    if (!draft) {
      return;
    }

    removeMultiValueItem({ draft, locale, valueStoreKey, keyPath, index });
    await tick();

    /**
     * Get the Remove button of an item, which is the last of the buttons controlling its value.
     * @param {number} _index Item index.
     * @returns {HTMLButtonElement | undefined} Button.
     */
    const getRemoveButton = (_index) => {
      const buttons = itemList?.querySelectorAll(
        `button[aria-controls="${fieldId}-${_index}-value"]`,
      );

      return /** @type {HTMLButtonElement | undefined} */ (buttons?.[buttons.length - 1]);
    };

    // The focused Remove button is gone along with the item, so move the focus to the Remove button
    // of the item now at the same position, the previous item if the last one was removed, or the
    // upload button if no item is left
    focusAfterRemoval({
      index,
      getTarget: getRemoveButton,
      /**
       * Focus the upload button.
       */
      fallback: () => {
        uploadButton?.focus();
      },
    });
  };

  /**
   * Move an item to another position in the list.
   * @param {number} from Source index.
   * @param {number} to Destination index.
   */
  const moveItem = (from, to) => {
    const draft = entryDraft.current;

    // The items are gone along with the draft, so this is only a race with the editor closing
    /* v8 ignore next 3 */
    if (!draft) {
      return;
    }

    moveMultiValueItem({ draft, locale, valueStoreKey, keyPath, from, to });
  };

  // Register the processing of the selected files as a pending update: the previous value has been
  // cleared, and processing, e.g. converting a large HEIC photo, can take a while, so a save or a
  // locale switch has to wait for the new value to land rather than take the field as empty or
  // write the value to another locale. The photo credit dialog that may follow isn’t covered, as
  // the value has landed by then
  trackPendingWhile(() => processing);

  const sorter = createDragSorter({
    /**
     * Get the number of items in the list.
     * @returns {number} Item count.
     */
    getItemCount: () => itemCount,
    /**
     * Get the list element.
     * @returns {HTMLElement | undefined} Element.
     */
    getListElement: () => itemList,
    onMove: moveItem,
    /**
     * Wait for the moved item to be rendered in its new position.
     * @returns {Promise<void>} Promise.
     */
    settle: () => sleep(50),
  });
</script>

{#snippet uploadButtonSnippet()}
  <UploadButton
    bind:this={uploadButton}
    {allowDrop}
    {invalid}
    {readonly}
    {processing}
    {isImageField}
    {multiple}
    {selectFolder}
    bind:showSelectAssetsDialog
    bind:replaceMode
    onFilePaste={selectFolder || kind === 'video'
      ? undefined
      : (file) => {
          // A pasted file is added, not taken as a replacement for the file last replaced
          replaceMode = false;
          onResourcesSelect([{ file, folder: targetFolder }]);
        }}
  />
{/snippet}

{#snippet content()}
  {#if items}
    {@render items()}
    {#if !isFull && !itemsCollapsed}
      <div role="none" class="add-area">
        {@render uploadButtonSnippet()}
      </div>
    {/if}
  {:else if !!currentValue?.length && !processing}
    {#if multiple}
      {#if Array.isArray(currentValue)}
        <div role="none" class="item-list" bind:this={itemList} {...sorter.listProps}>
          {#each sorter.displayOrder as index (`${currentValue[index]}|${index}`)}
            <!--
              The wrapper is what the `flip` animation moves: `animate:` only works on an element at
              the top level of a keyed `each` block, not on a component.
            -->
            <div role="none" animate:flip={{ duration: 200 }}>
              <FileEditorItem
                {...itemArgs}
                {index}
                {itemCount}
                value={currentValue[index]}
                fieldId="{fieldId}-{index}"
                groupFieldId={fieldId}
                dragging={sorter.dragIndex === index}
                onReplace={() => {
                  replaceMode = true;
                  replaceIndex = index;
                  showSelectAssetsDialog = true;
                }}
                onRemove={() => removeItem(index)}
                onDragStart={() => sorter.onDragStart(index)}
                onDragEnd={sorter.onDragEnd}
                onMove={(to, action) => sorter.move(index, to, action)}
              />
            </div>
          {/each}
        </div>
        {#if currentValue.length < max}
          {@render uploadButtonSnippet()}
        {/if}
      {/if}
    {:else if typeof currentValue === 'string' && currentValue}
      <FileEditorItem
        {...itemArgs}
        value={currentValue}
        {fieldId}
        onReplace={() => {
          replaceMode = true;
          showSelectAssetsDialog = true;
        }}
        onRemove={showRemoveButton ? removeSingleFile : undefined}
      />
    {/if}
  {:else}
    {@render uploadButtonSnippet()}
  {/if}
{/snippet}

{#if allowDrop}
  <!--
    The drop zone is disabled while an item is being reordered: a reorder drag carries no file, so
    letting it land anywhere outside the item list would only report an unsupported file type. It’s
    also disabled once a multiple-file field is full, like the upload button is hidden then.
    Dropped files are not filtered by `accept` here, just like the files chosen in the file picker:
    `processResources()` checks the format once the files have been processed, which is the only
    point a transformation could have changed it. The attribute still narrows the file picker.
    A single-file field takes no other file while one is processed, like the upload button: its
    value is cleared meanwhile, so there would be nothing to go back to if the other file can’t be
    used.
  -->
  <DropZone
    bind:this={dropZone}
    {multiple}
    disabled={readonly ||
      sorter.dragIndex !== undefined ||
      dropDisabled ||
      itemsCollapsed ||
      isFull ||
      (processing && !multiple)}
    accept={acceptedTypes}
    filterDroppedFiles={false}
    {onDrop}
  >
    {@render content()}
  </DropZone>
{:else}
  {@render content()}
{/if}

<SelectAssetsDialog
  {kind}
  multiple={replaceMode ? false : multiple}
  accept={acceptedTypes}
  {canEnterURL}
  {selectFolder}
  draft={entryDraft.current}
  {locale}
  {fieldConfig}
  {assetLibraryFolderMap}
  {enabledCloudServiceEntries}
  bind:open={showSelectAssetsDialog}
  bind:pendingFiles
  onSelect={onResourcesSelect}
/>

<SelectionFeedbackDialogs
  bind:this={selectionFeedback}
  {maxSize}
  accept={acceptedTypes}
  {locale}
  {keyPath}
  {valueStoreKey}
  {componentName}
/>

<style>
  .add-area {
    margin-block-start: 16px;
  }

  .item-list {
    display: flex;
    flex-direction: column;
    gap: 4px;

    & ~ :global([role='button']) {
      margin-top: calc(4px + var(--sui-focus-ring-width));
    }
  }
</style>
