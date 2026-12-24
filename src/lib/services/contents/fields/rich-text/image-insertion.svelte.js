import { getImageProperty } from '$lib/services/contents/fields/image/properties';
import { isImageComponentId } from '$lib/services/contents/fields/rich-text/components/image';
import { getInsertedImageProps } from '$lib/services/contents/fields/rich-text/components/image-props';
import {
  acceptsDroppedFiles,
  prepareImageInsertion,
} from '$lib/services/contents/fields/rich-text/editor-targets';
import {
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

/**
 * @import { TextEditorComponent } from '@sveltia/ui';
 * @import { MediaFieldAssetOptions } from '$lib/services/contents/fields/file/resources';
 * @import { ImageEventOptions } from '$lib/services/contents/fields/rich-text/editor-targets';
 * @import {
 * ImageProcessingArgs,
 * ImageProps,
 * SelectedImageResult,
 * } from '$lib/services/contents/fields/rich-text/image-uploads';
 * @import { ImageEntry } from '$lib/services/contents/fields/rich-text/images';
 * @import { EntryDraft, InternalLocaleCode, SelectedResource } from '$lib/types/private';
 * @import { EditorComponentDefinition, ImageField } from '$lib/types/public';
 */

/**
 * Image component of the editor, which has the fields of an editor component definition.
 * @typedef {TextEditorComponent & Pick<EditorComponentDefinition, 'fields'>} ImageComponent
 */

/**
 * @typedef {object} ImageEditor
 * @property {(
 * component: TextEditorComponent,
 * propsList: Record<string, any>[],
 * options?: { block?: boolean, focus?: boolean },
 * ) => Promise<void>} insertComponent The `TextEditor`’s method to insert component instances.
 * @property {() => Promise<void>} focus The `TextEditor`’s method to move the focus back to it.
 */

/**
 * @typedef {object} SelectionFeedback
 * @property {(args: Omit<SelectedImageResult, 'images'>) => void} report Function to report the
 * files that couldn’t be used, and show the credits of stock photos, like the Image field does.
 */

/**
 * @typedef {object} ImageInsertionOptions
 * @property {EntryDraft | null | undefined} draft Entry draft.
 * @property {InternalLocaleCode} locale Locale being edited.
 * @property {MediaFieldAssetOptions} assetOptions Media library options of the image component’s
 * `src` field.
 * @property {ImageField | undefined} srcFieldConfig Configuration of the image component’s `src`
 * field.
 * @property {string | undefined} acceptedTypes File types a file selected in the Select Assets
 * dialog is checked against.
 * @property {boolean} multiline Whether the field takes multiple lines, in which case each dropped
 * or pasted image is inserted as a separate block.
 * @property {boolean} readonly Whether the field is read-only.
 * @property {'markdown' | 'html'} format Format of the field’s value, which the plain text mode
 * shows. Images can’t be inserted into HTML source.
 * @property {HTMLElement | undefined} wrapper Element wrapping the editor.
 * @property {ImageEditor | undefined} editor `TextEditor`, which is replaced when the field
 * configuration changes.
 * @property {SelectionFeedback | undefined} feedback Dialogs that follow up on a selection.
 */

/**
 * @typedef {object} ImageRequest
 * @property {(resources: SelectedResource[]) => Promise<void>} select Function called with the
 * images selected in the Select Assets dialog.
 * @property {() => void} [cancel] Function called if the request is replaced, or the dialog is
 * closed without any image.
 */

/**
 * Insert images into a rich text editor: the ones selected in the Select Assets dialog the Image
 * button opens, and the ones dropped or pasted into the editor, in the rich text mode or the plain
 * text mode. Images are processed like in the Image field, which saves the files to the repository
 * along with the entry or uploads them to a cloud storage service. Call it while the editor
 * component is being initialized, as it follows the component’s life cycle.
 * @param {() => TextEditorComponent[]} getComponents Function returning the editor components of
 * the field. The components passed to the editor only follow these, not the other options.
 * @param {() => ImageInsertionOptions} getOptions Function returning the other options, which is
 * called whenever one is needed, so it’s up to date.
 * @returns {{
 * readonly editorComponents: TextEditorComponent[],
 * readonly processing: boolean,
 * showDialog: boolean,
 * pendingFiles: File[],
 * filesRejected: boolean,
 * onPaste: (event: ClipboardEvent) => Promise<void>,
 * onDrop: (event: DragEvent) => Promise<void>,
 * onDragOver: (event: DragEvent) => void,
 * onDialogSelect: (resources: SelectedResource[]) => void,
 * onDialogClose: () => void,
 * }} State and event handlers. `editorComponents` are passed to the `TextEditor`, `showDialog` and
 * `pendingFiles` are bound to the Select Assets dialog, `filesRejected` to the toast reporting
 * dropped files that no location can take, and a save waits while `processing` is `true`.
 */
export const createImageInsertion = (getComponents, getOptions) => {
  const state = $state({
    /** Number of image batches being processed before they’re inserted. */
    processing: 0,
    showDialog: false,
    /**
     * Files dropped or pasted into the editor, to be uploaded to a cloud storage service in the
     * Select Assets dialog.
     * @type {File[]}
     */
    pendingFiles: [],
    /** Whether dropped or pasted files have been rejected, as no location can take them. */
    filesRejected: false,
  });

  /**
   * Request handled by the Select Assets dialog: insert the files dropped or pasted into the editor
   * once uploaded, or the images chosen after the Image button was clicked.
   * @type {ImageRequest | undefined}
   */
  let request = undefined;
  /** Whether the editor component has been destroyed, e.g. along with the entry it showed. */
  let destroyed = false;

  $effect(() => () => {
    destroyed = true;
  });

  /**
   * Get the options while the editor is there. Images processed after it has gone, e.g. once the
   * entry has been closed, aren’t inserted anywhere, and its state isn’t read any more, as its
   * derived values belong to destroyed effects.
   * @returns {ImageInsertionOptions | undefined} Options, or `undefined` if the editor is gone.
   */
  const getCurrentOptions = () => (destroyed ? undefined : getOptions());

  /**
   * Run the given image processing task, during which a save waits for the images to be inserted.
   * @template T
   * @param {() => Promise<T>} task Task.
   * @returns {Promise<T>} Result of the task.
   */
  const trackProcessing = async (task) => {
    state.processing += 1;

    try {
      return await task();
    } finally {
      state.processing -= 1;
    }
  };

  /**
   * Get the arguments to process images for the content the editor shows now.
   * @returns {ImageProcessingArgs} Arguments.
   */
  const getProcessingArgs = () => {
    const { assetOptions, draft: _draft, locale } = getOptions();
    const { folder, libraryConfig } = assetOptions;
    const draft = /** @type {EntryDraft} */ (_draft);

    return {
      draft,
      folder,
      libraryConfig,
      locale,
      /**
       * Whether the editor still shows the content the images are meant for.
       * @returns {boolean} Result.
       */
      isCurrent: () => {
        const current = getCurrentOptions();

        return !!current && current.draft === draft && current.locale === locale;
      },
    };
  };

  /**
   * Set the request the Select Assets dialog handles next. A request still open, like the images
   * selected after the Image button was clicked while dropped images were being read, is cancelled,
   * so the editor doesn’t keep waiting for it.
   * @param {ImageRequest | undefined} newRequest Request.
   */
  const setRequest = (newRequest) => {
    const previous = request;

    request = newRequest;
    previous?.cancel?.();
  };

  /**
   * Report the files that couldn’t be used, and show the credits of the images, unless they’re
   * saved along with the images, so they don’t have to be inserted anywhere else.
   * @param {Omit<SelectedImageResult, 'images'>} result Result of processing the images.
   */
  const report = (result) => {
    // eslint-disable-next-line no-use-before-define
    const { fields = [] } = /** @type {Partial<ImageComponent>} */ (imageComponent ?? {});
    const creditSaved = fields.some((field) => getImageProperty(field) === 'credit');

    getCurrentOptions()?.feedback?.report(creditSaved ? { ...result, credit: '' } : result);
  };

  /**
   * Process the images selected in the Select Assets dialog, and insert them. Then follow up on the
   * selection like the Image field does: report the files that couldn’t be used, and show the
   * credits of stock photos, which can be inserted into the field, unless the images have a
   * property for them, which is filled in already. Nothing is inserted if the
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
      result = await trackProcessing(async () => {
        const _result = await processSelectedImages({
          ...args,
          resources,
          accept: getOptions().acceptedTypes,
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
    // credit can be inserted into the field
    report(result);
  };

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
    const { draft, locale, editor } = getCurrentOptions() ?? {};

    if (!draft || !editor) {
      return;
    }

    // The components refer back to this function through the Image button
    // eslint-disable-next-line no-use-before-define
    const component = imageComponent;

    if (!component) {
      return;
    }

    const props = await Promise.all(
      images.map((image) =>
        getInsertedImageProps({
          draft,
          locale: /** @type {InternalLocaleCode} */ (locale),
          component,
          image,
        }),
      ),
    );

    const current = getCurrentOptions();

    // The editor may have moved on to other content while the images were being measured
    if (current?.draft === draft && current.locale === locale) {
      await current.editor?.insertComponent(component, props, options);
    }
  };

  /**
   * Let the user select images in the Select Assets dialog, after the Image button has been
   * clicked, and insert them. Another click before the dialog opens replaces the request. The focus
   * moves back to the editor once the images are inserted, or the dialog is cancelled.
   */
  const selectImages = () => {
    const args = getProcessingArgs();

    setRequest({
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
            await getCurrentOptions()?.editor?.focus();
          }
        }),
      /**
       * Move the focus back to the editor.
       */
      cancel: () => {
        getCurrentOptions()?.editor?.focus();
      },
    });

    state.showDialog = true;
  };

  /**
   * Components passed to the editor. The image components let the user select images in the Select
   * Assets dialog before inserting them, like the Link button asks for a URL, rather than inserting
   * an empty image to be filled in.
   */
  const editorComponents = $derived(
    getComponents().map((component) =>
      isImageComponentId(component.id) ? { ...component, onInsert: selectImages } : component,
    ),
  );

  /** The image component passed to the editor, if the field has one. */
  const imageComponent = $derived(
    /** @type {ImageComponent | undefined} */ (
      editorComponents.find(({ id }) => isImageComponentId(id))
    ),
  );

  /**
   * Options to tell whether the images of a paste or drop event go into the field’s editor.
   * @returns {ImageEventOptions} Options.
   */
  const getEventOptions = () => {
    const { wrapper, readonly, format } = getOptions();

    return { wrapper, canInsert: !readonly && !!imageComponent, markdownSource: format !== 'html' };
  };

  /**
   * Insert dropped or pasted images into the editor content, in the mode the editor is in once
   * they’re processed. In a multiline field, each image is inserted as a separate block. Files to
   * be uploaded to a cloud storage service go through the Select Assets dialog first.
   * @param {ImageEntry[]} images Image list.
   */
  const insertImages = async (images) => {
    // The images are read first, which can take a moment, e.g. fetching a dropped data URL, so the
    // editor may have gone in the meantime. Otherwise, they only come from an editor shown within
    // the draft
    const options = getCurrentOptions();

    if (!options?.draft) {
      return;
    }

    const { multiline: block, srcFieldConfig, assetOptions } = options;

    const { inlineImages, uploadFiles, rejected } = sortDroppedImages({
      images,
      srcFieldConfig,
      assetOptions,
    });

    const args = getProcessingArgs();

    const { done, ...feedback } = await trackProcessing(() =>
      insertInlineImages({
        ...args,
        images: inlineImages,
        /**
         * Insert an image.
         * @param {string} src Image URL.
         * @param {string} alt Alternative text.
         * @returns {Promise<void>} Nothing.
         */
        insertImage: (src, alt) => insertImageProps([{ src, alt }], { block }),
      }),
    );

    if (!done) {
      return;
    }

    // Report the files that couldn’t be used, like an oversized one, as for the images selected in
    // the Select Assets dialog
    report(feedback);

    if (rejected) {
      state.filesRejected = true;
    }

    if (!uploadFiles.length) {
      return;
    }

    setRequest({
      /**
       * Insert the images the user has selected in the Select Assets dialog, which uploads the
       * files to the cloud storage service, asking for the credentials if needed.
       * @param {SelectedResource[]} resources Selected resources.
       * @returns {Promise<void>} Nothing.
       */
      select: (resources) =>
        handleSelectedImages(args, resources, (imageProps) =>
          insertImageProps(imageProps, { block }),
        ),
    });

    state.pendingFiles = uploadFiles;
    state.showDialog = true;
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
  const createHandler = (getImages, hasImages) => async (event) => {
    if (!prepareImageInsertion(event, { ...getEventOptions(), hasImages })) {
      return;
    }

    const images = await getImages(event);

    if (images.length) {
      await insertImages(images);
    }
  };

  return {
    /**
     * Components to pass to the editor.
     * @returns {TextEditorComponent[]} Components.
     */
    get editorComponents() {
      return editorComponents;
    },
    /**
     * Whether images are being processed before they’re inserted.
     * @returns {boolean} Result.
     */
    get processing() {
      return state.processing > 0;
    },
    /**
     * Whether the Select Assets dialog is open.
     * @returns {boolean} Result.
     */
    get showDialog() {
      return state.showDialog;
    },
    /**
     * Open or close the Select Assets dialog.
     * @param {boolean} value Whether the dialog is open.
     */
    set showDialog(value) {
      state.showDialog = value;
    },
    /**
     * Files to be uploaded in the Select Assets dialog.
     * @returns {File[]} Files.
     */
    get pendingFiles() {
      return state.pendingFiles;
    },
    /**
     * Set the files to be uploaded in the Select Assets dialog.
     * @param {File[]} value Files.
     */
    set pendingFiles(value) {
      state.pendingFiles = value;
    },
    /**
     * Whether dropped or pasted files have been rejected, as no location can take them.
     * @returns {boolean} Result.
     */
    get filesRejected() {
      return state.filesRejected;
    },
    /**
     * Show or hide the toast reporting rejected files.
     * @param {boolean} value Whether to show it.
     */
    set filesRejected(value) {
      state.filesRejected = value;
    },
    onPaste: createHandler(getPastedImages, hasPastedImages),
    onDrop: createHandler(getDroppedImages, hasDroppedImages),
    /**
     * Handle the `dragover` event. A `<textarea>` only accepts dropped text by default, so allow
     * files to be dropped on the one of the plain text mode, where images can be inserted.
     * @param {DragEvent} event `dragover` event.
     */
    onDragOver: (event) => {
      if (acceptsDroppedFiles(event, getEventOptions())) {
        event.preventDefault();
      }
    },
    /**
     * Handle the images selected in the Select Assets dialog.
     * @param {SelectedResource[]} resources Selected resources.
     */
    onDialogSelect: (resources) => {
      const _request = request;

      request = undefined;
      _request?.select(resources);
    },
    /**
     * Handle the Select Assets dialog being closed, which cancels a request still open.
     */
    onDialogClose: () => {
      setRequest(undefined);
    },
  };
};
