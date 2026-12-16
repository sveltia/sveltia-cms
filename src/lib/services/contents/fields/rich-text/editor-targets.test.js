// @vitest-environment happy-dom

import { afterEach, describe, expect, test, vi } from 'vitest';

import {
  acceptsDroppedFiles,
  isEditorTarget,
  moveCaretToDropPoint,
  prepareImageInsertion,
} from '$lib/services/contents/fields/rich-text/editor-targets';

/**
 * Create an element with the given tag name and class.
 * @param {string} tagName Tag name.
 * @param {string} [className] Class.
 * @param {Node[]} [children] Children.
 * @returns {HTMLElement} Element.
 */
const create = (tagName, className = '', children = []) => {
  const element = document.createElement(tagName);

  element.className = className;
  element.append(...children);

  return element;
};

describe('moveCaretToDropPoint()', () => {
  const textArea = /** @type {HTMLTextAreaElement} */ (
    /** @type {unknown} */ ({ setSelectionRange: vi.fn() })
  );

  const event = /** @type {DragEvent} */ ({ clientX: 10, clientY: 20 });

  test('moves the caret to the drop point within the `<textarea>`', () => {
    vi.stubGlobal('document', {
      caretPositionFromPoint: vi.fn(() => ({ offsetNode: textArea, offset: 5 })),
    });
    moveCaretToDropPoint(textArea, event);
    expect(document.caretPositionFromPoint).toHaveBeenCalledWith(10, 20);
    expect(textArea.setSelectionRange).toHaveBeenCalledWith(5, 5);
    vi.unstubAllGlobals();
  });

  test('leaves the caret alone when the point is elsewhere or unsupported', () => {
    vi.stubGlobal('document', {
      caretPositionFromPoint: vi.fn(() => ({ offsetNode: {}, offset: 5 })),
    });
    moveCaretToDropPoint(textArea, event);
    vi.stubGlobal('document', { caretPositionFromPoint: vi.fn(() => null) });
    moveCaretToDropPoint(textArea, event);
    vi.stubGlobal('document', {});
    moveCaretToDropPoint(textArea, event);
    expect(textArea.setSelectionRange).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe('isEditorTarget()', () => {
  test('tells whether the target is the editor or the `<textarea>` in the wrapper', () => {
    const span = create('span', '', [document.createTextNode('Hello')]);
    const cellSpan = create('span');
    const input = create('input');
    // The `<textarea>` of a Text field
    const fieldTextArea = create('textarea');
    const nestedSpan = create('span');
    const nestedTextArea = create('textarea');
    const textArea = create('textarea');

    const nestedEditor = create('div', 'text-editor', [
      create('div', 'lexical-root', [create('p', '', [nestedSpan])]),
      nestedTextArea,
    ]);

    const root = create('div', 'lexical-root', [
      create('p', '', [span]),
      // A table within a scroll container
      create('div', 'table-wrapper', [create('table', '', [create('td', '', [cellSpan])])]),
      // A component holding a field and a nested editor
      create('div', 'component', [
        input,
        create('div', 'text-area', [fieldTextArea]),
        nestedEditor,
      ]),
    ]);

    root.contentEditable = 'true';
    /** @type {HTMLElement} */ (root.lastElementChild).contentEditable = 'false';
    /** @type {HTMLElement} */ (nestedEditor.firstElementChild).contentEditable = 'true';

    const editor = create('div', 'text-editor', [root, create('div', 'text-area', [textArea])]);
    const wrapper = create('div', '', [editor]);

    expect(isEditorTarget(root, wrapper)).toBe(true);
    expect(isEditorTarget(span, wrapper)).toBe(true);
    expect(isEditorTarget(cellSpan, wrapper)).toBe(true);
    expect(isEditorTarget(textArea, wrapper)).toBe(true);
    expect(isEditorTarget(input, wrapper)).toBe(false);
    expect(isEditorTarget(fieldTextArea, wrapper)).toBe(false);
    expect(isEditorTarget(nestedSpan, wrapper)).toBe(false);
    expect(isEditorTarget(nestedTextArea, wrapper)).toBe(false);
    expect(isEditorTarget(editor, wrapper)).toBe(false);
    // A text node isn’t an element
    expect(isEditorTarget(span.firstChild, wrapper)).toBe(false);
    expect(isEditorTarget(null, wrapper)).toBe(false);
    expect(isEditorTarget(span, undefined)).toBe(false);
  });
});

/**
 * Render an editor with a rich text root and the `<textarea>` of the plain text mode, as the field
 * renders it.
 * @returns {{ wrapper: HTMLElement, root: HTMLElement, textArea: HTMLTextAreaElement }} Elements.
 */
const renderEditor = () => {
  const root = create('div', 'lexical-root', [create('p', '', [document.createTextNode('Hi')])]);
  const textArea = /** @type {HTMLTextAreaElement} */ (create('textarea'));

  root.contentEditable = 'true';

  const wrapper = create('div', '', [
    create('div', 'text-editor', [root, create('div', 'text-area', [textArea])]),
  ]);

  return { wrapper, root, textArea };
};

/**
 * Create a fake event.
 * @param {string} type Event type.
 * @param {EventTarget} target Target.
 * @param {string[]} [types] Types of the dragged data.
 * @returns {any} Event.
 */
const createEvent = (type, target, types = []) => ({
  type,
  target,
  clientX: 10,
  clientY: 20,
  dataTransfer: { types },
  preventDefault: vi.fn(),
});

describe('acceptsDroppedFiles()', () => {
  test('accepts files dropped on the `<textarea>` while images can be inserted', () => {
    const { wrapper, root, textArea } = renderEditor();
    const options = { wrapper, canInsert: true };

    expect(acceptsDroppedFiles(createEvent('drop', textArea, ['Files']), options)).toBe(true);
    expect(acceptsDroppedFiles(createEvent('drop', textArea, ['text/plain']), options)).toBe(false);
    expect(acceptsDroppedFiles(createEvent('drop', root, ['Files']), options)).toBe(false);
    expect(
      acceptsDroppedFiles(createEvent('drop', textArea, ['Files']), { wrapper, canInsert: false }),
    ).toBe(false);
    expect(
      acceptsDroppedFiles({ ...createEvent('drop', textArea), dataTransfer: null }, options),
    ).toBe(false);
  });
});

/**
 * Tell that the event has images.
 * @returns {boolean} `true`.
 */
const withImages = () => true;
/**
 * Tell that the event has no images.
 * @returns {boolean} `false`.
 */
const withoutImages = () => false;

describe('prepareImageInsertion()', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('leaves the event alone when images can’t be inserted, or it’s not for this editor', () => {
    const { wrapper, textArea } = renderEditor();
    const hasImages = vi.fn(() => true);
    const event = createEvent('paste', textArea);

    expect(prepareImageInsertion(event, { wrapper, canInsert: false, hasImages })).toBe(false);
    expect(
      prepareImageInsertion(createEvent('paste', create('textarea')), {
        wrapper,
        canInsert: true,
        hasImages,
      }),
    ).toBe(false);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(hasImages).not.toHaveBeenCalled();
  });

  test('lets the rich text editor handle the event, and inserts the images', () => {
    const { wrapper, root } = renderEditor();
    const event = createEvent('drop', root, ['Files']);
    const hasImages = vi.fn(() => true);

    expect(prepareImageInsertion(event, { wrapper, canInsert: true, hasImages })).toBe(true);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(hasImages).not.toHaveBeenCalled();
  });

  test('takes pasted images from the `<textarea>`, and leaves anything else to it', () => {
    const { wrapper, textArea } = renderEditor();
    const pasted = createEvent('paste', textArea);
    const text = createEvent('paste', textArea);

    expect(prepareImageInsertion(pasted, { wrapper, canInsert: true, hasImages: withImages })).toBe(
      true,
    );
    expect(pasted.preventDefault).toHaveBeenCalledOnce();
    expect(
      prepareImageInsertion(text, { wrapper, canInsert: true, hasImages: withoutImages }),
    ).toBe(false);
    expect(text.preventDefault).not.toHaveBeenCalled();
  });

  test('takes images dropped on the `<textarea>` where they’re dropped', () => {
    const { wrapper, textArea } = renderEditor();
    const event = createEvent('drop', textArea, ['Files']);

    vi.stubGlobal('document', {
      caretPositionFromPoint: vi.fn(() => ({ offsetNode: textArea, offset: 1 })),
    });
    textArea.value = 'Hi';
    expect(prepareImageInsertion(event, { wrapper, canInsert: true, hasImages: withImages })).toBe(
      true,
    );
    expect(event.preventDefault).toHaveBeenCalled();
    expect(textArea.selectionStart).toBe(1);
  });

  test('takes no images into HTML source, while keeping the browser from opening a file', () => {
    const { wrapper, textArea } = renderEditor();
    const options = { wrapper, canInsert: true, markdownSource: false, hasImages: withImages };
    const paste = createEvent('paste', textArea);
    const drop = createEvent('drop', textArea, ['Files']);

    // The `<textarea>` handles the paste, as the image’s Markdown doesn’t belong in HTML source
    expect(prepareImageInsertion(paste, options)).toBe(false);
    expect(paste.preventDefault).not.toHaveBeenCalled();
    expect(prepareImageInsertion(drop, options)).toBe(false);
    expect(drop.preventDefault).toHaveBeenCalledOnce();
  });

  test('keeps the browser from opening a dropped file that isn’t an image', () => {
    const { wrapper, textArea } = renderEditor();
    const file = createEvent('drop', textArea, ['Files']);
    const text = createEvent('drop', textArea, ['text/plain']);

    expect(
      prepareImageInsertion(file, { wrapper, canInsert: true, hasImages: withoutImages }),
    ).toBe(false);
    expect(file.preventDefault).toHaveBeenCalledOnce();
    // Dropped text is left to the `<textarea>`
    expect(
      prepareImageInsertion(text, { wrapper, canInsert: true, hasImages: withoutImages }),
    ).toBe(false);
    expect(text.preventDefault).not.toHaveBeenCalled();
  });
});
