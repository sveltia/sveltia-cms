// @vitest-environment happy-dom

import { describe, expect, test, vi } from 'vitest';

import { createListDrag } from './drag.svelte.js';

/**
 * Create an item element 40 pixels tall at the given position, optionally with a row of its own,
 * like an item of a tree, which also holds its children.
 * @param {number} top Top of the item, or of its row.
 * @param {object} [options] Options.
 * @param {boolean} [options.withRow] Whether the item has a row, whose box is used.
 * @returns {HTMLElement} Element.
 */
const createItem = (top, { withRow = false } = {}) => {
  const item = document.createElement('div');
  const box = withRow ? document.createElement('div') : item;

  if (withRow) {
    box.className = 'row';
    item.append(box);
    /**
     * Report the item’s own box, which is much taller, as it holds its children.
     * @returns {DOMRect} Rectangle.
     */
    item.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top, height: 400 });
  }

  /**
   * Report a fixed rectangle, as happy-dom doesn’t lay anything out.
   * @returns {DOMRect} Rectangle.
   */
  box.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top, height: 40 });

  return item;
};

/**
 * Create a drag event for an item.
 * @param {HTMLElement} currentTarget Item element.
 * @param {number} [clientY] Vertical pointer position.
 * @param {boolean} [withDataTransfer] Whether the event has a `dataTransfer`.
 * @returns {DragEvent} Event, with spies for its methods.
 */
const createEvent = (currentTarget, clientY = 0, withDataTransfer = true) =>
  /** @type {any} */ ({
    currentTarget,
    clientY,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    dataTransfer: withDataTransfer
      ? { effectAllowed: '', dropEffect: '', setData: vi.fn() }
      : undefined,
  });

describe('createListDrag()', () => {
  test('moves a dragged item to the side of the item it’s dropped on', () => {
    const onMove = vi.fn();
    const drag = createListDrag({ onMove });
    const list = ['a', 'b', 'c'];
    const items = list.map((_, index) => createItem(index * 40));
    const start = createEvent(items[0]);

    expect(drag.itemProps(list, 0).draggable).toBe(true);
    drag.itemProps(list, 0).ondragstart(start);
    expect(start.stopPropagation).toHaveBeenCalled();
    expect(start.dataTransfer?.effectAllowed).toBe('move');

    // The lower half of the last item
    const over = createEvent(items[2], 110);

    drag.itemProps(list, 2).ondragover(over);
    expect(over.preventDefault).toHaveBeenCalled();
    expect(over.dataTransfer?.dropEffect).toBe('move');
    expect(drag.target).toEqual({ list, index: 2, position: 'after' });
    expect(drag.itemProps(list, 2)['data-drop']).toBe('after');
    expect(drag.itemProps(list, 1)['data-drop']).toBeUndefined();

    // The same spot again changes nothing, the upper half shows the other side
    drag.itemProps(list, 2).ondragover(createEvent(items[2], 110));
    drag.itemProps(list, 2).ondragover(createEvent(items[2], 85));
    expect(drag.target?.position).toBe('before');

    drag.itemProps(list, 2).ondrop(createEvent(items[2], 110));
    expect(onMove).toHaveBeenCalledExactlyOnceWith(list, 0, 2);
    expect(drag.target).toBeUndefined();
  });

  test('ignores a drop that wouldn’t move the item, and a drag without data', () => {
    const onMove = vi.fn();
    const drag = createListDrag({ onMove });
    const list = ['a', 'b'];
    const items = list.map((_, index) => createItem(index * 40));

    drag.itemProps(list, 0).ondragstart(createEvent(items[0], 0, false));
    // The upper half of the next item is right after the dragged one
    drag.itemProps(list, 1).ondragover(createEvent(items[1], 45, false));
    drag.itemProps(list, 1).ondrop(createEvent(items[1], 45));
    expect(onMove).not.toHaveBeenCalled();
  });

  test('doesn’t let an item be dropped into another list', () => {
    const onMove = vi.fn();
    const drag = createListDrag({ onMove });
    const list = ['a', 'b'];
    const other = ['c'];
    const item = createItem(0);

    // Nothing is dragged yet
    drag.itemProps(list, 0).ondragover(createEvent(item));
    expect(drag.target).toBeUndefined();

    drag.itemProps(list, 0).ondragstart(createEvent(item));

    const over = createEvent(item);

    drag.itemProps(other, 0).ondragover(over);
    expect(over.preventDefault).not.toHaveBeenCalled();
    // The event reaches the item holding the other list
    expect(over.stopPropagation).not.toHaveBeenCalled();
    drag.itemProps(other, 0).ondrop(createEvent(item));
    expect(onMove).not.toHaveBeenCalled();

    drag.itemProps(list, 0).ondragend();
    drag.itemProps(list, 1).ondrop(createEvent(item, 50));
    expect(onMove).not.toHaveBeenCalled();
  });

  test('tells the side of an item of a tree by its own row', () => {
    const drag = createListDrag({ onMove: vi.fn() });
    const list = ['a', 'b'];
    const item = createItem(40, { withRow: true });

    drag.itemProps(list, 0).ondragstart(createEvent(createItem(0)));
    // Below the middle of the row, though above the middle of the whole item
    drag.itemProps(list, 1).ondragover(createEvent(item, 70));
    expect(drag.target?.position).toBe('after');
  });
});
