<!--
  @component
  Implement the editor for a Markdown/RichText field.
  @see https://decapcms.org/docs/widgets/#Markdown
  @see https://sveltiacms.app/docs/fields/richtext
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Alert, TextEditor, Toast } from '@sveltia/ui';
  import { sleep } from '@sveltia/utils/misc';

  import SelectAssetsDialog from '$lib/components/assets/browser/select-assets-dialog.svelte';
  import SelectionFeedbackDialogs from '$lib/components/contents/details/fields/file/selection-feedback-dialogs.svelte';
  import { EditorComponent } from '$lib/components/contents/details/fields/rich-text/custom-node-features';
  import { cmsConfig } from '$lib/services/config';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { getFieldValueMapSnapshot } from '$lib/services/contents/draft/value-map.svelte';
  import {
    getFieldEditorContext,
    isInEditorComponent,
  } from '$lib/services/contents/editor/field-context';
  import { trackPendingWhile } from '$lib/services/contents/editor/pending.svelte';
  import { getField } from '$lib/services/contents/entry/fields';
  import { getMediaFieldAssetOptions } from '$lib/services/contents/fields/file/resources';
  import {
    DEFAULT_BUTTONS,
    DEFAULT_MODES,
    getValueFormat,
    NODE_NAME_MAP,
  } from '$lib/services/contents/fields/rich-text';
  import { IMAGE_COMPONENT_IDS } from '$lib/services/contents/fields/rich-text/components/definitions';
  import {
    acceptsDroppedFiles,
    prepareImageInsertion,
  } from '$lib/services/contents/fields/rich-text/editor-targets';
  import {
    getImageSrcFieldConfig,
    insertInlineImages,
    processSelectedImages,
    sortDroppedImages,
  } from '$lib/services/contents/fields/rich-text/image-uploads';
  import {
    getDroppedImages,
    getPastedImages,
    hasDroppedImages,
    hasPastedImages,
  } from '$lib/services/contents/fields/rich-text/images';
  import {
    getAvailableComponentDefs,
    getEditorComponentNames,
    getRootFieldName,
    getStaleExtraValueKeys,
    getToolbarButtons,
    resolveAllowNestedComponents,
  } from '$lib/services/contents/fields/rich-text/options';
  import { getCanonicalLocale, getDirection } from '$lib/services/contents/i18n';
  import { getAcceptedFileTypes } from '$lib/services/integrations/media-libraries/default';
  import { syncValues, watch } from '$lib/services/utils/state.svelte';

  /**
   * @import { TextEditorComponent } from '@sveltia/ui';
   * @import { ImageEventOptions } from '$lib/services/contents/fields/rich-text/editor-targets';
   * @import {
   * ImageProcessingArgs,
   * ImageProps,
   * SelectedImageResult,
   * } from '$lib/services/contents/fields/rich-text/image-uploads';
   * @import { ImageEntry } from '$lib/services/contents/fields/rich-text/images';
   * @import { EntryDraft, FieldEditorProps, SelectedResource } from '$lib/types/private';
   * @import {
   * EditorComponentDefinition,
   * ImageField,
   * MarkdownField,
   * RichTextField,
   * } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {MarkdownField | RichTextField} fieldConfig Field configuration.
   * @property {string | undefined} currentValue Field value.
   */

  const entryDraft = getEntryDraftContext();

  const defaultConfig = cmsConfig.current?.field_defaults?.richtext ?? {};
  /* v8 ignore start -- the editor is always rendered within a field editor */
  const { parentComponentNames, valueStoreKey } = getFieldEditorContext();
  /* v8 ignore stop */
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
  } = $props();

  /** @type {HTMLElement | undefined} */
  let wrapper = $state();
  /** @type {ReturnType<typeof TextEditor> | undefined} */
  let textEditor = $state();
  /** @type {ReturnType<typeof SelectionFeedbackDialogs> | undefined} */
  let selectionFeedback = $state();
  let inputValue = $state('');

  let cleanupTimeout = 0;
  /**
   * Whether the editor has yet to write a change made by the user back to {@link inputValue}.
   */
  let pending = $state(false);
  /**
   * Number of dropped or pasted image batches being processed before they’re inserted.
   */
  let processingImages = $state(0);
  let showSelectAssetsDialog = $state(false);
  /**
   * Files dropped or pasted into the editor, to be uploaded to a cloud storage service in the
   * Select Assets dialog.
   * @type {File[]}
   */
  let pendingFiles = $state([]);
  /**
   * Request handled by the Select Assets dialog: insert the files dropped or pasted into the editor
   * once uploaded, or pass the images chosen after the Image button was clicked to the editor.
   * `select` is called with the selected images, `cancel` if the dialog is closed without any.
   * @type {{
   * select: (resources: SelectedResource[]) => Promise<void>,
   * cancel?: () => void,
   * } | undefined}
   */
  let imageRequest = undefined;
  /** Whether dropped or pasted files have been rejected, as no location can take them. */
  let filesRejected = $state(false);

  const {
    // Field type-specific options
    modes: _modes = defaultConfig.modes ?? [...DEFAULT_MODES],
    buttons: _buttons = defaultConfig.buttons ?? [...DEFAULT_BUTTONS],
    use_emoji_autocomplete: useEmojiAutocomplete = defaultConfig.use_emoji_autocomplete ?? true,
    use_markdown_shortcuts: useMarkdownShortcuts = defaultConfig.use_markdown_shortcuts ?? true,
    minimal = defaultConfig.minimal ?? false,
    multiline = defaultConfig.multiline ?? true,
  } = $derived(fieldConfig);
  const format = $derived(getValueFormat(fieldConfig));
  const modes = $derived(_modes.map((name) => NODE_NAME_MAP[name]).filter(Boolean));
  /* v8 ignore start -- the editor is only rendered while the draft is there */
  const isIndexFile = $derived(entryDraft.current?.isIndexFile ?? false);
  const collectionName = $derived(entryDraft.current?.collectionName ?? '');
  /* v8 ignore stop */
  const fileName = $derived(entryDraft.current?.fileName);
  const valueMap = $derived(
    getFieldValueMapSnapshot(entryDraft.current, locale, keyPath, valueStoreKey),
  );
  const componentNames = $derived(getEditorComponentNames(fieldConfig));
  const buttons = $derived(getToolbarButtons(_buttons, componentNames));
  const allowNestedComponents = $derived(
    resolveAllowNestedComponents(
      inEditorComponent
        ? // Retrieve the parent Markdown or RichText field config
          /** @type {MarkdownField | RichTextField | undefined} */ (
            getField({
              collectionName,
              fileName,
              isIndexFile,
              valueMap,
              keyPath: getRootFieldName(keyPath),
            })
          )
        : fieldConfig,
    ),
  );
  const components = $derived(
    getAvailableComponentDefs({
      fieldConfig,
      format,
      allowNestedComponents,
      inEditorComponent,
      parentComponentNames,
    }).map((def) => /** @type {TextEditorComponent} */ (new EditorComponent(def))),
  );
  const imageComponent = $derived(components.find(({ id }) => IMAGE_COMPONENT_IDS.includes(id)));
  const srcFieldConfig = $derived(
    getImageSrcFieldConfig(
      /** @type {import('@sveltia/ui').TextEditorComponent & EditorComponentDefinition} */ (
        imageComponent
      ),
    ),
  );
  const assetOptions = $derived(
    getMediaFieldAssetOptions({
      collectionName,
      fileName,
      isIndexFile,
      componentName,
      typedKeyPath,
      fieldConfig: /** @type {ImageField} */ (srcFieldConfig),
    }),
  );
  const maxSize = $derived(/** @type {number} */ (assetOptions.libraryConfig.max_file_size));
  // Like the Image field, accept HEIC photos only if they’re converted on upload
  const acceptedTypes = $derived(
    getAcceptedFileTypes({
      image: true,
      transformations: assetOptions.libraryConfig.transformations,
    }),
  );

  /**
   * Run the given image processing task, during which a save waits for the images to be inserted.
   * @template T
   * @param {() => Promise<T>} task Task.
   * @returns {Promise<T>} Result of the task.
   */
  const trackImageProcessing = async (task) => {
    processingImages += 1;

    try {
      return await task();
    } finally {
      processingImages -= 1;
    }
  };

  /**
   * Get the arguments to process images for the content the editor shows now.
   * @returns {ImageProcessingArgs} Arguments.
   */
  const getImageProcessingArgs = () => {
    const { folder, libraryConfig } = assetOptions;
    const draft = /** @type {EntryDraft} */ (entryDraft.current);
    const _locale = locale;

    return {
      draft,
      folder,
      libraryConfig,
      locale: _locale,
      /**
       * Whether the editor still shows the content the images are meant for.
       * @returns {boolean} Result.
       */
      isCurrent: () => entryDraft.current === draft && locale === _locale,
    };
  };

  /**
   * Set the request the Select Assets dialog handles next. A request still open, like the images
   * selected after the Image button was clicked while dropped images were being read, is cancelled,
   * so the editor doesn’t keep waiting for it.
   * @param {typeof imageRequest} request Request.
   */
  const setImageRequest = (request) => {
    const previous = imageRequest;

    imageRequest = request;
    previous?.cancel?.();
  };

  /**
   * Process the images selected in the Select Assets dialog, and insert them. Then follow up on the
   * selection like the Image field does: report the files that couldn’t be used, and show the
   * credits of stock photos, which can be inserted into this field. Nothing is inserted if the
   * images couldn’t be processed.
   * @param {ImageProcessingArgs} args Arguments to process the images.
   * @param {SelectedResource[]} resources Selected resources.
   * @param {(images: ImageProps[]) => Promise<void>} insert Function inserting the images, called
   * with none if they couldn’t be processed. A save waits for it.
   */
  const handleSelectedImages = async (args, resources, insert) => {
    /** @type {SelectedImageResult | undefined} */
    let result;

    try {
      result = await trackImageProcessing(async () => {
        const _result = await processSelectedImages({
          ...args,
          resources,
          accept: acceptedTypes,
        });

        await insert(_result.images);

        return _result;
      });
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(error);
      await insert([]);

      return;
    }

    // The editor passes the images on to the draft as soon as a dialog takes the focus, before the
    // credit can be inserted into this field. The dialogs are gone if the field has been removed in
    // the meantime
    /* v8 ignore next */
    selectionFeedback?.report(result);
  };

  /**
   * Components passed to the editor. The image components let the user select images in the Select
   * Assets dialog before inserting them, like the Link button asks for a URL, rather than inserting
   * an empty image to be filled in.
   */
  const editorComponents = $derived(
    components.map((component) =>
      IMAGE_COMPONENT_IDS.includes(component.id)
        ? // eslint-disable-next-line no-use-before-define
          { ...component, onInsert: selectImages }
        : component,
    ),
  );

  /**
   * Insert images into the editor shown now, which is replaced when the field configuration changes
   * while the images are processed, with the image component the editor has been given. The editor
   * inserts them where the caret was when it lost the focus, e.g. to the Select Assets dialog.
   * @param {ImageProps[]} images Image properties.
   * @param {{ block?: boolean, focus?: boolean }} [options] Options for the editor’s
   * `insertComponent()`.
   * @returns {Promise<void>} Nothing.
   */
  const insertImageProps = async (images, options) => {
    const editor = textEditor;
    const component = editorComponents.find(({ id }) => IMAGE_COMPONENT_IDS.includes(id));

    // The editor is only missing for a moment while it’s being replaced, and the images only come
    // from a field with an image component
    /* v8 ignore next 3 */
    if (!editor || !component) {
      return;
    }

    await editor.insertComponent(component, images, options);
  };

  /**
   * Let the user select images in the Select Assets dialog, after the Image button has been
   * clicked, and insert them. Another click before the dialog opens replaces the request. The focus
   * moves back to the editor once the images are inserted, or the dialog is cancelled.
   */
  const selectImages = () => {
    const args = getImageProcessingArgs();

    setImageRequest({
      /**
       * Insert the selected images, or move the focus back to the editor if there are none.
       * @param {SelectedResource[]} resources Selected resources.
       * @returns {Promise<void>} Nothing.
       */
      select: (resources) =>
        handleSelectedImages(args, resources, async (images) => {
          if (images.length) {
            await insertImageProps(images, { focus: true });
          } else {
            await textEditor?.focus();
          }
        }),
      /**
       * Move the focus back to the editor.
       */
      cancel: () => {
        textEditor?.focus();
      },
    });

    showSelectAssetsDialog = true;
  };

  /**
   * Options to tell whether the images of a paste or drop event go into this field’s editor.
   * @returns {ImageEventOptions} Options.
   */
  const getImageEventOptions = () => ({ wrapper, canInsert: !readonly && !!imageComponent });

  /**
   * Insert images to the editor content, in the mode the editor is in once they’re processed. In a
   * multiline field, each image is inserted as a separate block.
   * @param {ImageEntry[]} images Image list.
   */
  const insertImages = async (images) => {
    // The handler only calls this while the field is shown within the draft
    /* v8 ignore next 3 */
    if (!entryDraft.current) {
      return;
    }

    const { inlineImages, uploadFiles, rejected } = sortDroppedImages({
      images,
      srcFieldConfig,
      assetOptions,
    });

    const args = getImageProcessingArgs();

    const { done, ...feedback } = await trackImageProcessing(() =>
      insertInlineImages({
        ...args,
        images: inlineImages,
        /**
         * Insert an image.
         * @param {string} src Image URL.
         * @param {string} alt Alternative text.
         * @returns {Promise<void>} Nothing.
         */
        insertImage: (src, alt) => insertImageProps([{ src, alt }], { block: multiline }),
      }),
    );

    if (!done) {
      return;
    }

    // Report the files that couldn’t be used, like an oversized one, as for the images selected in
    // the Select Assets dialog. The dialogs are gone if the field has been removed in the meantime
    /* v8 ignore next */
    selectionFeedback?.report(feedback);

    if (rejected) {
      filesRejected = true;
    }

    if (!uploadFiles.length) {
      return;
    }

    setImageRequest({
      /**
       * Insert the images the user has selected in the Select Assets dialog, which uploads the
       * files to the cloud storage service, asking for the credentials if needed.
       * @param {SelectedResource[]} resources Selected resources.
       * @returns {Promise<void>} Nothing.
       */
      select: (resources) =>
        handleSelectedImages(args, resources, (imageProps) =>
          insertImageProps(imageProps, { block: multiline }),
        ),
    });

    pendingFiles = uploadFiles;
    showSelectAssetsDialog = true;
  };

  /**
   * Create a handler for pasted or dropped content. If it includes images, they’re inserted to the
   * editor content; see {@link prepareImageInsertion} for what’s left to the browser.
   * @template {ClipboardEvent | DragEvent} E
   * @param {(event: E) => Promise<ImageEntry[]>} getImages Function getting the images from the
   * event.
   * @param {(event: E) => boolean} hasImages Function checking whether the event has any image,
   * without reading it.
   * @returns {(event: E) => Promise<void>} Event handler.
   */
  const createImageHandler = (getImages, hasImages) => async (event) => {
    if (!prepareImageInsertion(event, { ...getImageEventOptions(), hasImages })) {
      return;
    }

    const images = await getImages(event);

    if (images.length) {
      await insertImages(images);
    }
  };

  const onPaste = createImageHandler(getPastedImages, hasPastedImages);
  const onDrop = createImageHandler(getDroppedImages, hasDroppedImages);

  /**
   * Handle the `dragover` event. A `<textarea>` only accepts dropped text by default, so allow
   * files to be dropped on the one of the plain text mode, where images can be inserted.
   * @param {DragEvent} event `dragover` event.
   */
  const onDragOver = (event) => {
    if (acceptsDroppedFiles(event, getImageEventOptions())) {
      event.preventDefault();
    }
  };

  /**
   * Remove the extra values of the components that are no longer present in the editor, shortly
   * after {@link currentValue} has changed.
   */
  const scheduleExtraValueCleanup = () => {
    // Skip cleanup when used as a nested component editor
    const draft = entryDraft.current;

    if (!draft || inEditorComponent) {
      return;
    }

    window.clearTimeout(cleanupTimeout);

    // Remove values that are not present in the editor anymore. Otherwise, they will trigger
    // validation errors when the entry is saved.
    cleanupTimeout = window.setTimeout(() => {
      getStaleExtraValueKeys(
        draft.extraValues[locale],
        keyPath,
        (prefix) => !!wrapper?.querySelector(`[data-key-path-prefix="${prefix}"]`),
      ).forEach((key) => {
        delete draft.extraValues[locale][key];
      });
    }, 500);
  };

  // Sync `inputValue` with `currentValue` in both directions
  syncValues(
    () => currentValue,
    (value) => {
      currentValue = value;
    },
    () => inputValue,
    (input) => {
      inputValue = input;
    },
    (value) => (typeof value === 'string' ? value : ''),
  );

  // Registered after the sync above, so it runs right after the input value has been updated
  watch(
    () => currentValue,
    () => {
      scheduleExtraValueCleanup();
    },
  );

  // Cancel the pending cleanup when the component is destroyed, e.g. when the content details
  // overlay is closed. Otherwise, the callback would read reactive state belonging to a destroyed
  // effect, causing a `derived_inert` warning.
  $effect(() => () => {
    window.clearTimeout(cleanupTimeout);
  });

  // While the editor holds a change made by the user, register it as a pending update: the editor
  // converts the content to Markdown with a short delay, so a save right after a change would
  // otherwise validate and write the previous value. A dropped or pasted image is only inserted
  // once it has been processed, which can take a while, e.g. converting a large HEIC photo, so a
  // save or a locale switch has to wait for that as well
  trackPendingWhile(() => pending || !!processingImages);
</script>

<div role="none" class="wrapper" bind:this={wrapper}>
  {#await sleep() then}
    <!--
      Reset the editor when the configuration changes. It happens when fields are reordered or
      removed in a variable type list field. @see https://github.com/sveltia/sveltia-cms/issues/480
    -->
    {#key JSON.stringify(fieldConfig)}
      <TextEditor
        bind:this={textEditor}
        lang={getCanonicalLocale(locale)}
        dir={getDirection(locale)}
        {format}
        {modes}
        {buttons}
        components={editorComponents}
        {useEmojiAutocomplete}
        {useMarkdownShortcuts}
        {minimal}
        {multiline}
        bind:value={inputValue}
        bind:pending
        flex
        {readonly}
        {required}
        {invalid}
        aria-labelledby="{fieldId}-label"
        aria-errormessage="{fieldId}-error"
        autoResize={true}
        onpastecapture={(/** @type {ClipboardEvent} */ event) => {
          // Use `capture` to handle the event before Lexical does
          onPaste(event);
        }}
        ondragover={(/** @type {DragEvent} */ event) => {
          onDragOver(event);
        }}
        ondrop={(/** @type {DragEvent} */ event) => {
          onDrop(event);
        }}
      />
    {/key}
  {/await}
</div>

{#if srcFieldConfig}
  <SelectAssetsDialog
    kind="image"
    multiple
    accept={acceptedTypes}
    draft={entryDraft.current}
    {locale}
    fieldConfig={srcFieldConfig}
    assetLibraryFolderMap={assetOptions.folderMap}
    enabledCloudServiceEntries={assetOptions.cloudServiceEntries}
    bind:open={showSelectAssetsDialog}
    bind:pendingFiles
    onSelect={(resources) => {
      const request = imageRequest;

      imageRequest = undefined;
      request?.select(resources);
    }}
    onClose={() => {
      setImageRequest(undefined);
    }}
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
{/if}

<Toast bind:show={filesRejected}>
  <Alert status="error">{_('uploading_files_failed')}</Alert>
</Toast>

<style>
  .wrapper {
    --sui-paragraph-margin: 20px;
    display: contents;

    :global {
      @media (width < 768px) {
        .sui.text-editor {
          /* Remove the section padding */
          margin: 0 calc(var(--field-editor-padding) * -1) calc(var(--field-editor-padding) * -1);
          width: 100dvw;
        }

        :is(.sui.toolbar, .lexical-root, textarea) {
          border: 0;
          border-radius: 0;
        }
      }
    }
  }
</style>
