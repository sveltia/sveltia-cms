import { snapAngle } from '$lib/services/assets/image-editor/geometry';

/**
 * @import { Attachment } from 'svelte/attachments';
 * @import {
 * ImageAdjustment,
 * ImageEditor,
 * } from '$lib/services/assets/image-editor/editor.svelte';
 * @import { Point } from '$lib/services/assets/image-editor/geometry';
 * @import { ImageViewport } from '$lib/services/assets/image-editor/viewport.svelte';
 */

/**
 * Drag in progress.
 * @typedef {object} Drag
 * @property {'move' | 'resize' | 'rotate'} type What the drag does.
 * @property {Point} direction Edge or corner of the crop area being dragged.
 * @property {Point} position Position in the stage the drag started at.
 * @property {ImageAdjustment} start Angle and crop the drag started with.
 */

/**
 * Pointer, wheel and trackpad gestures of the image editor, created with
 * {@link createImageGestures}. The event handlers are for the stage the image is shown in, which
 * has elements with the `crop`, `handle` and `rotator` classes.
 * @typedef {object} ImageGestures
 * @property {string | undefined} cursor Cursor of what’s being dragged, if anything. The stage
 * captures the pointer, so it would show its own cursor otherwise.
 * @property {boolean} rotating Whether the image is being rotated.
 * @property {(event: PointerEvent) => void} onPointerDown Start dragging, or pinching if it’s the
 * second finger.
 * @property {(event: PointerEvent) => void} onPointerMove Carry on the drag or pinch.
 * @property {(event: PointerEvent) => void} onPointerEnd End the drag or pinch, when the pointer is
 * released or the browser takes it over.
 * @property {(event: WheelEvent) => void} onWheel Zoom with a pinch on a trackpad, which is
 * reported as a wheel turned while the Control key is pressed, or with the wheel and that key or
 * the Command key. Pan with the wheel alone.
 * @property {Attachment<HTMLElement>} attachPinch Attachment handling a pinch on a trackpad in
 * Safari, which has events of its own for it.
 */

/**
 * Smallest size of the crop area being resized, in CSS pixels, to leave room for the handles.
 */
const MIN_CROP_SIZE = 32;

/**
 * Get the position of a mouse or pointer event in the stage, whose event handler is being called.
 * @param {MouseEvent} event Event.
 * @returns {Point} Position.
 */
const getPosition = ({ currentTarget, clientX, clientY }) => {
  const { left, top } = /** @type {HTMLElement} */ (currentTarget).getBoundingClientRect();

  return { x: clientX - left, y: clientY - top };
};

/**
 * Create the gestures of the image editor.
 * @param {object} args Arguments.
 * @param {ImageEditor} args.editor Image editor.
 * @param {ImageViewport} args.viewport Zoom level and position of the image.
 * @returns {ImageGestures} Gestures.
 */
export const createImageGestures = ({ editor, viewport }) => {
  let rotating = $state(false);
  /** @type {string | undefined} */
  let cursor = $state();
  /**
   * Pointers being pressed, keyed by ID, with their positions in the stage.
   * @type {Map<number, Point>}
   */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- only read in event handlers
  const pointers = new Map();
  /** @type {Drag | undefined} */
  let drag;

  /**
   * Get the direction of a point from the center of the image.
   * @param {Point} point Position in the stage.
   * @returns {number} Angle in degrees.
   */
  const getDirection = ({ x, y }) =>
    (Math.atan2(y - viewport.center.y, x - viewport.center.x) * 180) / Math.PI;

  /**
   * End the drag in progress, if any.
   */
  const endDrag = () => {
    drag = undefined;
    rotating = false;
    cursor = undefined;
    viewport.hold(false);
  };

  /**
   * Get the distance between the two pointers of a pinch, and the point halfway between them.
   * @returns {{ distance: number, middle: Point }} Distance and point.
   */
  const measurePinch = () => {
    const [a, b] = pointers.values();

    return {
      distance: Math.hypot(a.x - b.x, a.y - b.y),
      middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    };
  };

  return {
    /* eslint-disable jsdoc/require-jsdoc -- described in the type */
    get cursor() {
      return cursor;
    },
    get rotating() {
      return rotating;
    },
    onPointerDown: (event) => {
      // Not with a right click opening the context menu; a touch or pen gives the primary button
      if (event.button !== 0 || pointers.size === 2) {
        return;
      }

      const { target, currentTarget: stage } =
        /** @type {PointerEvent & { target: HTMLElement, currentTarget: HTMLElement }} */ (event);

      const position = getPosition(event);

      event.preventDefault();
      stage.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, position);

      if (pointers.size === 2) {
        // The first finger has started dragging something, which wasn’t meant
        if (drag) {
          editor.restore(drag.start);
          endDrag();
        }

        return;
      }

      const { x = 0, y = 0 } = target.dataset;
      const inCrop = !!target.closest('.crop');
      const type = target.closest('.handle') ? 'resize' : inCrop ? 'move' : 'rotate';

      // Let the arrow keys take over. This also takes the size being typed in the toolbar
      /** @type {HTMLElement} */ (stage.querySelector(inCrop ? '.crop' : '.rotator')).focus();

      drag = {
        type,
        direction: { x: Number(x), y: Number(y) },
        position,
        start: editor.getAdjustment(),
      };

      cursor = type === 'rotate' ? 'grabbing' : getComputedStyle(target).cursor;

      if (type === 'rotate') {
        rotating = true;
        viewport.hold(true);
      }
    },
    onPointerMove: (event) => {
      if (!pointers.has(event.pointerId)) {
        return;
      }

      const position = getPosition(event);

      if (pointers.size === 2) {
        const before = measurePinch();

        pointers.set(event.pointerId, position);

        const after = measurePinch();
        const factor = after.distance / Math.max(before.distance, 1);

        viewport.zoomTo(viewport.zoom * factor, before.middle);
        viewport.pan({
          x: after.middle.x - before.middle.x,
          y: after.middle.y - before.middle.y,
        });

        return;
      }

      pointers.set(event.pointerId, position);

      // One finger left after a pinch does nothing
      if (!drag) {
        return;
      }

      const { type, direction, start } = drag;

      if (type === 'rotate') {
        const change = getDirection(position) - getDirection(drag.position);

        editor.rotate(snapAngle(start.angle + change, event.shiftKey));

        return;
      }

      const { zoom } = viewport;

      const delta = {
        x: (position.x - drag.position.x) / zoom,
        y: (position.y - drag.position.y) / zoom,
      };

      if (type === 'move') {
        editor.move(delta, start);
      } else {
        editor.resize({ direction, delta, minSize: MIN_CROP_SIZE / zoom, start });
      }
    },
    onPointerEnd: (event) => {
      if (pointers.delete(event.pointerId)) {
        endDrag();
      }
    },
    onWheel: (event) => {
      const { ctrlKey, metaKey, deltaX, deltaY } = event;

      event.preventDefault();

      if (ctrlKey || metaKey) {
        // A step of a mouse wheel is much larger than one of a trackpad
        const step = Math.min(Math.max(deltaY, -25), 25);

        viewport.zoomTo(viewport.zoom * Math.exp(-step / 100), getPosition(event));
      } else {
        viewport.pan({ x: -deltaX, y: -deltaY });
      }
    },
    attachPinch: (stage) => {
      let startZoom = 1;

      /**
       * Handle a gesture event.
       * @param {Event} event Event.
       */
      const onGesture = (event) => {
        event.preventDefault();

        // Safari on iOS fires these events as well as the pointer events
        if (pointers.size) {
          return;
        }

        if (event.type === 'gesturestart') {
          startZoom = viewport.zoom;
        } else {
          const gesture = /** @type {MouseEvent & { scale: number }} */ (event);

          viewport.zoomTo(startZoom * gesture.scale, getPosition(gesture));
        }
      };

      stage.addEventListener('gesturestart', onGesture);
      stage.addEventListener('gesturechange', onGesture);

      return () => {
        stage.removeEventListener('gesturestart', onGesture);
        stage.removeEventListener('gesturechange', onGesture);
      };
    },
    /* eslint-enable jsdoc/require-jsdoc */
  };
};
