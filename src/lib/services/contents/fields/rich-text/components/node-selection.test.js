// @vitest-environment happy-dom
import {
  createEditor,
  $createNodeSelection as createNodeSelection,
  $createParagraphNode as createParagraphNode,
  $createTextNode as createTextNode,
  $getRoot as getRoot,
  $getSelection as getSelection,
  $setSelection as setSelection,
} from 'lexical';
import { describe, expect, test } from 'vitest';

import {
  collapseSelection,
  followNodeSelection,
} from '$lib/services/contents/fields/rich-text/components/node-selection';

/**
 * Select the node with the given key, or nothing.
 * @param {ReturnType<typeof createEditor>} editor Editor.
 * @param {string} [key] Node key.
 */
const select = (editor, key) => {
  editor.update(
    () => {
      const selection = key ? createNodeSelection() : null;

      if (key) {
        selection?.add(key);
      }

      setSelection(selection);
    },
    { discrete: true },
  );
};

describe('followNodeSelection()', () => {
  test('marks the element while its node is selected', () => {
    const editor = createEditor();
    const element = document.createElement('div');
    const stop = followNodeSelection({ editor, key: '1', element });

    select(editor, '1');
    expect(element.classList.contains('selected')).toBe(true);

    select(editor, '2');
    expect(element.classList.contains('selected')).toBe(false);

    stop();
    select(editor, '1');
    expect(element.classList.contains('selected')).toBe(false);
  });
});

describe('collapseSelection()', () => {
  test.each([
    ['forward', 0, 3],
    ['backward', 3, 0],
  ])('collapses a %s selection to its end', (_name, anchor, focus) => {
    const editor = createEditor();
    /** @type {number[]} */
    let offsets = [];

    editor.update(
      () => {
        const text = createTextNode('Hello');

        getRoot().append(createParagraphNode().append(text));
        text.select(anchor, focus);
        collapseSelection();

        const selection = /** @type {any} */ (getSelection());

        offsets = [selection.anchor.offset, selection.focus.offset];
      },
      { discrete: true },
    );

    expect(offsets).toEqual([3, 3]);
  });

  test('leaves a caret where it is', () => {
    const editor = createEditor();
    /** @type {number[]} */
    let offsets = [];

    editor.update(
      () => {
        const text = createTextNode('Hello');

        getRoot().append(createParagraphNode().append(text));
        text.select(2, 2);
        collapseSelection();

        const selection = /** @type {any} */ (getSelection());

        offsets = [selection.anchor.offset, selection.focus.offset];
      },
      { discrete: true },
    );

    expect(offsets).toEqual([2, 2]);
  });
});
