// @vitest-environment happy-dom

import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { getRejectedFileNames } from '$lib/services/contents/fields/file/resources';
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
import { getDroppedImages, getPastedImages } from '$lib/services/contents/fields/rich-text/images';

import { createImageInsertion } from './image-insertion.svelte.js';

/**
 * @import { ImageInsertionOptions } from './image-insertion.svelte.js';
 */

vi.mock('$lib/services/contents/fields/rich-text/editor-targets', () => ({
  acceptsDroppedFiles: vi.fn(() => false),
  prepareImageInsertion: vi.fn(() => true),
}));
vi.mock('$lib/services/contents/fields/rich-text/components/image-props', { spy: true });
vi.mock('$lib/services/contents/fields/rich-text/image-uploads', () => ({
  insertInlineImages: vi.fn(),
  processSelectedImages: vi.fn(),
  sortDroppedImages: vi.fn(),
}));
vi.mock('$lib/services/contents/fields/rich-text/images', () => ({
  getDroppedImages: vi.fn(async () => []),
  getPastedImages: vi.fn(async () => []),
  hasDroppedImages: vi.fn(),
  hasPastedImages: vi.fn(),
}));

const NO_REJECTIONS = getRejectedFileNames([]);
const image = /** @type {any} */ ({ id: 'image', label: 'Image' });
const other = /** @type {any} */ ({ id: 'youtube', label: 'YouTube' });
const draft = /** @type {any} */ ({ id: 'draft' });
const folder = /** @type {any} */ ({ internalPath: 'static/uploads' });
const libraryConfig = /** @type {any} */ ({ max_file_size: 1024 });
const file = new File(['x'], 'a.png', { type: 'image/png' });

/**
 * Wait for the pending promises to settle.
 */
const settle = async () => {
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
};

/**
 * Create the options passed to the editor’s image insertion.
 * @returns {ImageInsertionOptions} Options.
 */
const createOptions = () => ({
  draft,
  locale: 'en',
  assetOptions: /** @type {any} */ ({ folder, libraryConfig }),
  srcFieldConfig: /** @type {any} */ ({ name: 'src', widget: 'image' }),
  acceptedTypes: 'image/png',
  multiline: true,
  readonly: false,
  format: /** @type {'markdown' | 'html'} */ ('markdown'),
  wrapper: document.createElement('div'),
  editor: { insertComponent: vi.fn(async () => undefined), focus: vi.fn(async () => undefined) },
  feedback: { report: vi.fn() },
});

describe('createImageInsertion()', () => {
  /** @type {{ current: any[] }} */
  const components = $state({ current: [] });
  /** @type {ImageInsertionOptions} */
  const options = $state(createOptions());
  /** @type {ReturnType<typeof createImageInsertion>} */
  let insertion;
  /** @type {() => void} */
  let cleanup;

  beforeEach(() => {
    components.current = [image, other];
    Object.assign(options, createOptions());
    cleanup = $effect.root(() => {
      insertion = createImageInsertion(
        () => components.current,
        // Read every option, like the editor does
        () => ({ ...options }),
      );
    });
    flushSync();
  });

  afterEach(() => {
    cleanup();
  });

  /**
   * Get the image component passed to the editor.
   * @returns {any} Component.
   */
  const getEditorImage = () => insertion.editorComponents[0];

  /**
   * Click the Image button, which opens the Select Assets dialog.
   */
  const clickImageButton = () => {
    /** @type {() => void} */ (getEditorImage().onInsert)();
  };

  test('lets the image components ask for the images first', () => {
    expect(getEditorImage()).toEqual({ ...image, onInsert: expect.any(Function) });
    // `$state` wraps the components in proxies, so they’re compared by value
    expect(insertion.editorComponents[1]).toEqual(other);
  });

  test('rebuilds the components only when the components change', () => {
    const { editorComponents } = insertion;

    options.editor = undefined;
    options.locale = 'fr';
    expect(insertion.editorComponents).toBe(editorComponents);
    components.current = [image];
    expect(insertion.editorComponents).not.toBe(editorComponents);
  });

  describe('Image button', () => {
    test('inserts the selected images, then reports on the selection', async () => {
      const result = {
        images: [{ src: '/uploads/a.png', alt: 'A' }],
        credit: 'Photo by A',
        rejected: NO_REJECTIONS,
      };

      vi.mocked(processSelectedImages).mockResolvedValueOnce(result);
      clickImageButton();
      expect(insertion.showDialog).toBe(true);
      insertion.onDialogSelect(/** @type {any} */ ([{ url: 'a.png' }]));
      // A save waits while the images are processed
      expect(insertion.processing).toBe(true);
      await settle();
      expect(insertion.processing).toBe(false);

      const args = vi.mocked(processSelectedImages).mock.calls[0][0];

      expect(args).toEqual(
        expect.objectContaining({
          draft,
          folder,
          libraryConfig,
          locale: 'en',
          resources: [{ url: 'a.png' }],
          accept: 'image/png',
        }),
      );
      expect(args.isCurrent()).toBe(true);
      options.locale = 'fr';
      expect(args.isCurrent()).toBe(false);
      options.locale = 'en';
      options.draft = /** @type {any} */ ({});
      expect(args.isCurrent()).toBe(false);
      expect(options.editor?.insertComponent).toHaveBeenCalledWith(
        getEditorImage(),
        result.images,
        { focus: true },
      );
      expect(options.feedback?.report).toHaveBeenCalledWith(result);
    });

    test('inserts nothing if the editor moves on while the images are measured', async () => {
      const { editor } = options;
      const resources = /** @type {any[]} */ ([{ file }]);

      vi.mocked(processSelectedImages).mockResolvedValue({
        images: [{ src: 'blob:a', alt: '' }],
        credit: '',
        rejected: NO_REJECTIONS,
      });

      vi.mocked(getInsertedImageProps).mockImplementationOnce(async () => {
        options.locale = 'fr';

        return {};
      });
      clickImageButton();
      insertion.onDialogSelect(resources);
      await settle();
      expect(editor?.insertComponent).not.toHaveBeenCalled();

      vi.mocked(getInsertedImageProps).mockImplementationOnce(async () => {
        options.editor = undefined;

        return {};
      });
      clickImageButton();
      insertion.onDialogSelect(resources);
      await settle();
      expect(editor?.insertComponent).not.toHaveBeenCalled();
    });

    test('doesn’t offer to insert a credit saved along with the image', async () => {
      components.current = [
        /** @type {any} */ ({ ...image, fields: [{ name: 'credit', _imageProperty: 'credit' }] }),
      ];
      flushSync();
      vi.mocked(processSelectedImages).mockResolvedValueOnce({
        images: [{ src: '/uploads/a.png', alt: '', credit: 'Photo by A' }],
        credit: 'Photo by A',
        rejected: NO_REJECTIONS,
      });
      clickImageButton();
      insertion.onDialogSelect([]);
      await settle();
      expect(options.editor?.insertComponent).toHaveBeenCalledOnce();
      expect(options.feedback?.report).toHaveBeenCalledWith(
        expect.objectContaining({ credit: '', rejected: NO_REJECTIONS }),
      );
    });

    test('moves the focus back to the editor without any image', async () => {
      vi.mocked(processSelectedImages).mockResolvedValueOnce({
        images: [],
        credit: '',
        rejected: NO_REJECTIONS,
      });
      clickImageButton();
      insertion.onDialogSelect([]);
      await settle();
      expect(options.editor?.insertComponent).not.toHaveBeenCalled();
      expect(options.editor?.focus).toHaveBeenCalledOnce();
    });

    test('inserts nothing if the images can’t be processed, and reports the error', async () => {
      const error = new Error('Failed');
      const consoleError = vi.spyOn(console, 'error').mockImplementationOnce(() => undefined);

      vi.mocked(processSelectedImages).mockRejectedValueOnce(error);
      clickImageButton();
      insertion.onDialogSelect([]);
      await settle();
      expect(consoleError).toHaveBeenCalledWith(error);
      expect(options.editor?.focus).toHaveBeenCalledOnce();
      expect(options.feedback?.report).not.toHaveBeenCalled();
      expect(insertion.processing).toBe(false);
      consoleError.mockRestore();
    });

    test('moves the focus back to the editor when the dialog is closed, or the request replaced', () => {
      clickImageButton();
      // Another click before the dialog opens replaces the request
      clickImageButton();
      expect(options.editor?.focus).toHaveBeenCalledOnce();
      insertion.onDialogClose();
      expect(options.editor?.focus).toHaveBeenCalledTimes(2);
      // Nothing is open any more
      insertion.onDialogClose();
      insertion.onDialogSelect([]);
      expect(options.editor?.focus).toHaveBeenCalledTimes(2);
      expect(processSelectedImages).not.toHaveBeenCalled();
    });

    test('does nothing more once the editor and the dialogs are gone', async () => {
      vi.mocked(processSelectedImages).mockResolvedValueOnce({
        images: [{ src: '/uploads/a.png', alt: '' }],
        credit: '',
        rejected: NO_REJECTIONS,
      });
      clickImageButton();
      options.editor = undefined;
      options.feedback = undefined;
      insertion.onDialogSelect([]);
      await settle();
      clickImageButton();
      insertion.onDialogClose();
      expect(insertion.processing).toBe(false);
    });
  });

  test('inserts nothing if the image component is gone once the images are processed', async () => {
    vi.mocked(processSelectedImages).mockResolvedValueOnce({
      images: [{ src: '/uploads/a.png', alt: '' }],
      credit: '',
      rejected: NO_REJECTIONS,
    });
    clickImageButton();
    // The field configuration changes, leaving out the image component
    components.current = [other];
    flushSync();
    insertion.onDialogSelect([]);
    await settle();
    expect(options.editor?.insertComponent).not.toHaveBeenCalled();
  });

  test('does nothing more once the editor is destroyed, e.g. with the entry', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const source = $state({ draft: /** @type {any} */ ({}) });
    /** @type {any} */
    let destroyable;

    vi.mocked(processSelectedImages).mockImplementationOnce(async (args) => {
      await settle();

      // The images are processed for the content shown when they were selected
      expect(args.isCurrent()).toBe(false);

      return { images: [{ src: '/uploads/a.png', alt: '' }], credit: '', rejected: NO_REJECTIONS };
    });

    const cleanupOther = $effect.root(() => {
      const assetOptions = $derived(
        /** @type {any} */ ({ folder, libraryConfig, draft: source.draft }),
      );

      destroyable = createImageInsertion(
        () => [image],
        () => ({ ...options, draft: source.draft, assetOptions }),
      );
    });

    flushSync();
    /** @type {() => void} */ (/** @type {any} */ (destroyable).editorComponents[0].onInsert)();
    /** @type {any} */ (destroyable).onDialogSelect([]);
    // The entry is closed while the images are processed, which also changes the derived options
    source.draft = null;
    cleanupOther();
    await settle();
    await settle();
    expect(options.editor?.insertComponent).not.toHaveBeenCalled();
    expect(options.editor?.focus).not.toHaveBeenCalled();
    expect(options.feedback?.report).not.toHaveBeenCalled();
    // The derived options of the destroyed editor aren’t read
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  describe('dropped and pasted images', () => {
    test('leaves an event the editor doesn’t take alone', async () => {
      vi.mocked(prepareImageInsertion).mockReturnValueOnce(false);
      await insertion.onPaste(/** @type {any} */ ({}));
      expect(getPastedImages).not.toHaveBeenCalled();

      // An event without any image
      await insertion.onDrop(/** @type {any} */ ({}));
      expect(getDroppedImages).toHaveBeenCalledOnce();
      expect(sortDroppedImages).not.toHaveBeenCalled();
    });

    test('takes no images into HTML source', async () => {
      await insertion.onPaste(/** @type {any} */ ({}));
      expect(vi.mocked(prepareImageInsertion).mock.calls[0][1].markdownSource).toBe(true);
      options.format = 'html';
      await insertion.onDrop(/** @type {any} */ ({}));
      expect(vi.mocked(prepareImageInsertion).mock.calls[1][1].markdownSource).toBe(false);
    });

    test('takes images only while the field is editable and has an image component', async () => {
      await insertion.onPaste(/** @type {any} */ ({}));
      expect(vi.mocked(prepareImageInsertion).mock.calls[0][1]).toEqual(
        expect.objectContaining({ wrapper: options.wrapper, canInsert: true }),
      );
      options.readonly = true;
      await insertion.onPaste(/** @type {any} */ ({}));
      expect(vi.mocked(prepareImageInsertion).mock.calls[1][1].canInsert).toBe(false);
      options.readonly = false;
      components.current = [other];
      flushSync();
      await insertion.onPaste(/** @type {any} */ ({}));
      expect(vi.mocked(prepareImageInsertion).mock.calls[2][1].canInsert).toBe(false);
    });

    test('inserts the images that go in right away, as blocks in a multiline field', async () => {
      vi.mocked(getPastedImages).mockResolvedValueOnce([{ file }]);
      vi.mocked(sortDroppedImages).mockReturnValueOnce({
        inlineImages: [{ file }],
        uploadFiles: [],
        rejected: true,
      });
      vi.mocked(insertInlineImages).mockImplementationOnce(async ({ insertImage }) => {
        await insertImage('/uploads/a.png', 'A');

        return { done: true, credit: '', rejected: NO_REJECTIONS };
      });
      await insertion.onPaste(/** @type {any} */ ({}));
      expect(options.editor?.insertComponent).toHaveBeenCalledWith(
        getEditorImage(),
        [{ src: '/uploads/a.png', alt: 'A' }],
        { block: true },
      );
      expect(options.feedback?.report).toHaveBeenCalledWith({
        credit: '',
        rejected: NO_REJECTIONS,
      });
      // Files no location can take are reported as well
      expect(insertion.filesRejected).toBe(true);
      insertion.filesRejected = false;
      expect(insertion.showDialog).toBe(false);
    });

    test('doesn’t offer to insert a credit saved along with the image', async () => {
      components.current = [
        /** @type {any} */ ({ ...image, fields: [{ name: 'credit', _imageProperty: 'credit' }] }),
      ];
      flushSync();
      vi.mocked(getDroppedImages).mockResolvedValueOnce([{ file }]);
      vi.mocked(sortDroppedImages).mockReturnValueOnce({
        inlineImages: [{ file }],
        uploadFiles: [],
        rejected: false,
      });
      vi.mocked(insertInlineImages).mockResolvedValueOnce({
        done: true,
        credit: 'Photo by A',
        rejected: NO_REJECTIONS,
      });
      await insertion.onDrop(/** @type {any} */ ({}));
      expect(options.feedback?.report).toHaveBeenCalledExactlyOnceWith({
        credit: '',
        rejected: NO_REJECTIONS,
      });
    });

    test('stops once the editor shows other content', async () => {
      vi.mocked(getDroppedImages).mockResolvedValueOnce([{ file }]);
      vi.mocked(sortDroppedImages).mockReturnValueOnce({
        inlineImages: [{ file }],
        uploadFiles: [file],
        rejected: true,
      });
      vi.mocked(insertInlineImages).mockResolvedValueOnce({
        done: false,
        credit: '',
        rejected: NO_REJECTIONS,
      });
      await insertion.onDrop(/** @type {any} */ ({}));
      expect(options.feedback?.report).not.toHaveBeenCalled();
      expect(insertion.filesRejected).toBe(false);
      expect(insertion.showDialog).toBe(false);
    });

    test('uploads files in the Select Assets dialog before inserting them', async () => {
      const result = {
        images: [{ src: 'https://cdn.example.com/a.png', alt: '' }],
        credit: '',
        rejected: NO_REJECTIONS,
      };

      options.multiline = false;
      vi.mocked(getDroppedImages).mockResolvedValueOnce([{ file }]);
      vi.mocked(sortDroppedImages).mockReturnValueOnce({
        inlineImages: [],
        uploadFiles: [file],
        rejected: false,
      });
      vi.mocked(insertInlineImages).mockResolvedValueOnce({
        done: true,
        credit: '',
        rejected: NO_REJECTIONS,
      });
      vi.mocked(processSelectedImages).mockResolvedValueOnce(result);
      await insertion.onDrop(/** @type {any} */ ({}));
      expect(insertion.showDialog).toBe(true);
      expect(insertion.pendingFiles).toEqual([file]);
      insertion.showDialog = false;
      insertion.pendingFiles = [];
      insertion.onDialogSelect([]);
      await settle();
      expect(options.editor?.insertComponent).toHaveBeenCalledWith(
        getEditorImage(),
        result.images,
        { block: false },
      );
      // Closing the dialog after the selection cancels nothing
      insertion.onDialogClose();
      expect(options.editor?.focus).not.toHaveBeenCalled();
    });

    test('ignores images read once the editor is destroyed', async () => {
      /**
       * Finish reading the pasted images.
       * @type {(images: any[]) => void}
       */
      let resolve = () => undefined;

      vi.mocked(getPastedImages).mockReturnValueOnce(
        new Promise((_resolve) => {
          resolve = _resolve;
        }),
      );

      const promise = insertion.onPaste(/** @type {any} */ ({}));

      cleanup();
      resolve([{ file }]);
      await promise;
      expect(sortDroppedImages).not.toHaveBeenCalled();
    });

    test('ignores images once the editor has left the draft', async () => {
      vi.mocked(getPastedImages).mockResolvedValueOnce([{ file }]);
      options.draft = undefined;
      await insertion.onPaste(/** @type {any} */ ({}));
      expect(sortDroppedImages).not.toHaveBeenCalled();
    });

    test('lets files be dropped on the `<textarea>` where images can be inserted', () => {
      const event = /** @type {any} */ ({ preventDefault: vi.fn() });

      insertion.onDragOver(event);
      expect(event.preventDefault).not.toHaveBeenCalled();
      vi.mocked(acceptsDroppedFiles).mockReturnValueOnce(true);
      insertion.onDragOver(event);
      expect(event.preventDefault).toHaveBeenCalledOnce();
    });
  });
});
