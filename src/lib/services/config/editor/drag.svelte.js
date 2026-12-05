import { getDropIndex, getMoveTarget } from '$lib/services/utils/drag-sorting';

/**
 * Where a dragged item would be dropped: before or after an item of the same list.
 * @typedef {object} ListDropTarget
 * @property {any[]} list List.
 * @property {number} index Index of the item under the pointer.
 * @property {'before' | 'after'} position Side of the item the dragged one would go.
 */

/**
 * Attributes and event handlers to spread on a draggable item, e.g. an option of a listbox or an
 * item of a tree: whether it can be dragged, the side of it the dragged item would go, for the drop
 * indicator, and the drag event handlers.
 * @typedef {{
 * draggable: boolean,
 * 'data-drop': 'before' | 'after' | undefined,
 * ondragstart: (event: DragEvent) => void,
 * ondragover: (event: DragEvent) => void,
 * ondrop: (event: DragEvent) => void,
 * ondragend: () => void,
 * }} ListDragItemProps
 */

/**
 * Get the element whose box tells which half of an item the pointer is over: the item’s own row
 * for an item of a tree, which also holds its children, or the item itself.
 * @param {HTMLElement} element Item element.
 * @returns {HTMLElement} Element.
 */
const getRowElement = (element) => element.querySelector(':scope > .row') ?? element;

/**
 * Create the state of dragging items to reorder them with the mouse within their own list, like
 * the collections or the fields of the configuration editor. An item can’t be dropped into another
 * list, e.g. the subfields of another field. The keyboard and touch screens use the Move Up and
 * Move Down buttons instead.
 * @param {object} args Arguments.
 * @param {(list: any[], from: number, to: number) => void} args.onMove Function called to move an
 * item within a list.
 * @returns {{ readonly target: ListDropTarget | undefined, itemProps: (list: any[], index: number)
 * => ListDragItemProps }} Drop target, and a function getting the props of an item.
 */
export const createListDrag = ({ onMove }) => {
  /** @type {{ list: any[], index: number } | undefined} */
  let source;
  /**
   * Where the dragged item would be dropped. It’s kept raw, as its list is compared by identity.
   * @type {ListDropTarget | undefined}
   */
  let target = $state.raw();

  /**
   * Clear the drag.
   */
  const reset = () => {
    source = undefined;
    target = undefined;
  };

  /**
   * Get the drop target for a pointer over an item, if the dragged item can be dropped there.
   * @param {DragEvent} event `dragover` or `drop` event.
   * @param {any[]} list List the item is in.
   * @param {number} index Index of the item.
   * @returns {ListDropTarget | undefined} Drop target.
   */
  const getTarget = (event, list, index) => {
    if (source?.list !== list) {
      return undefined;
    }

    const rect = getRowElement(
      /** @type {HTMLElement} */ (event.currentTarget),
    ).getBoundingClientRect();

    const dropIndex = getDropIndex({ index, clientY: event.clientY, rect });

    return { list, index, position: dropIndex === index ? 'before' : 'after' };
  };

  /**
   * Start dragging an item.
   * @param {DragEvent} event `dragstart` event.
   * @param {any[]} list List the item is in.
   * @param {number} index Index of the item.
   */
  const onDragStart = (event, list, index) => {
    // An item of a tree holds its children, whose drag mustn’t be taken for its own
    event.stopPropagation();
    source = { list, index };

    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', '');
    }
  };

  /**
   * Show where the dragged item would be dropped, if it can be dropped on the item under the
   * pointer.
   * @param {DragEvent} event `dragover` event.
   * @param {any[]} list List the item under the pointer is in.
   * @param {number} index Index of the item under the pointer.
   */
  const onDragOver = (event, list, index) => {
    const newTarget = getTarget(event, list, index);

    // An item of another list lets the event reach the item holding it, if any
    if (!newTarget) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }

    if (
      target?.list !== newTarget.list ||
      target.index !== newTarget.index ||
      target.position !== newTarget.position
    ) {
      target = newTarget;
    }
  };

  /**
   * Move the dragged item to where it’s dropped, if it can be dropped on the item under the
   * pointer.
   * @param {DragEvent} event `drop` event.
   * @param {any[]} list List the item under the pointer is in.
   * @param {number} index Index of the item under the pointer.
   */
  const onDrop = (event, list, index) => {
    const dropTarget = getTarget(event, list, index);

    if (!dropTarget || !source) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const to = getMoveTarget({
      dragIndex: source.index,
      dropIndex: dropTarget.position === 'before' ? index : index + 1,
    });

    if (to !== undefined) {
      onMove(list, source.index, to);
    }

    reset();
  };

  /**
   * Get the attributes and event handlers to spread on a draggable item.
   * @param {any[]} list List the item is in.
   * @param {number} index Index of the item.
   * @returns {ListDragItemProps} Props.
   */
  const itemProps = (list, index) => ({
    draggable: true,
    'data-drop': target?.list === list && target.index === index ? target.position : undefined,
    /**
     * Handle the `dragstart` event.
     * @param {DragEvent} event Event.
     */
    ondragstart: (event) => {
      onDragStart(event, list, index);
    },
    /**
     * Handle the `dragover` event.
     * @param {DragEvent} event Event.
     */
    ondragover: (event) => {
      onDragOver(event, list, index);
    },
    /**
     * Handle the `drop` event.
     * @param {DragEvent} event Event.
     */
    ondrop: (event) => {
      onDrop(event, list, index);
    },
    ondragend: reset,
  });

  return {
    /**
     * Where the dragged item would be dropped.
     * @returns {ListDropTarget | undefined} Drop target.
     */
    get target() {
      return target;
    },
    itemProps,
  };
};
