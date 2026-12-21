import { clampAround, getBounds } from '$lib/services/assets/image-editor/geometry';

/**
 * @import { MediaDimensions } from '$lib/types/private';
 * @import { ImageEditor } from '$lib/services/assets/image-editor/editor.svelte';
 * @import { Point } from '$lib/services/assets/image-editor/geometry';
 */

/**
 * Room around the image, in CSS pixels, where the image can be dragged to rotate it.
 */
export const ROTATION_MARGIN = 50;

/**
 * Largest zoom level, where a pixel of the image takes up 4 CSS pixels on each side.
 */
export const MAX_ZOOM = 4;

/**
 * Zoom level and position of the image being edited, created with {@link createImageViewport}.
 * @typedef {object} ImageViewport
 * @property {MediaDimensions} size Size of the area the image is shown in, to be set by the
 * component. The image can be dragged anywhere in it.
 * @property {number} bottomInset Height of the toolbar at the bottom of that area, to be set by the
 * component. The image is centered above it.
 * @property {number} zoom Zoom level, which is the size of a pixel of the image in CSS pixels.
 * @property {number} minZoom Smallest zoom level, with which the whole image is visible.
 * @property {boolean} fitted Whether the image is shown at that level.
 * @property {Point} center Position of the center of the image in the area.
 * @property {() => void} fit Show the whole image.
 * @property {(zoom: number, point?: Point) => void} zoomTo Change the zoom level, keeping the given
 * point of the area, which is its center by default, over the same part of the image.
 * @property {(delta: Point) => void} pan Move the image.
 * @property {(holding: boolean) => void} hold Keep the zoom level and position while the image is
 * being rotated, which changes the room it takes up, or stop doing so.
 */

/**
 * Create the zoom level and position of the image being edited.
 * @param {ImageEditor} editor Image editor.
 * @returns {ImageViewport} Viewport.
 */
export const createImageViewport = (editor) => {
  /** @type {MediaDimensions} */
  let size = $state.raw({ width: 0, height: 0 });
  let bottomInset = $state(0);
  /**
   * Zoom level picked by the user, or `undefined` to fit the image.
   * @type {number | undefined}
   */
  let pickedZoom = $state();
  /** @type {Point} */
  let offset = $state.raw({ x: 0, y: 0 });
  /**
   * Zoom level and center held while the image is being rotated.
   * @type {{ zoom: number, center: Point } | undefined}
   */
  let held = $state.raw();
  const bounds = $derived(getBounds(editor.base, editor.angle));
  /** Size of the area without the toolbar. */
  const room = $derived({ width: size.width, height: Math.max(size.height - bottomInset, 0) });
  // The margin is smaller on a small screen
  const margin = $derived(Math.min(ROTATION_MARGIN, size.width * 0.08));

  const minZoom = $derived(
    Math.max(
      Math.min(
        1,
        (room.width - margin * 2) / bounds.width,
        (room.height - margin * 2) / bounds.height,
      ),
      // The area has no size until the dialog is shown
      0.01,
    ),
  );

  const zoom = $derived(held?.zoom ?? Math.max(pickedZoom ?? minZoom, minZoom));

  /**
   * Limit the offset of the image, so that it can only be moved as far as its edges are visible.
   * @param {Point} point Offset.
   * @param {number} atZoom Zoom level.
   * @returns {Point} Limited offset.
   */
  const limitOffset = ({ x, y }, atZoom) => ({
    x: clampAround(x, (bounds.width * atZoom + margin * 2 - room.width) / 2),
    y: clampAround(y, (bounds.height * atZoom + margin * 2 - room.height) / 2),
  });

  const center = $derived.by(() => {
    if (held) {
      return held.center;
    }

    const { x, y } = limitOffset(offset, zoom);

    return { x: room.width / 2 + x, y: room.height / 2 + y };
  });

  return {
    /* eslint-disable jsdoc/require-jsdoc -- described in the type */
    get size() {
      return size;
    },
    set size(value) {
      size = value;
    },
    get bottomInset() {
      return bottomInset;
    },
    set bottomInset(value) {
      bottomInset = value;
    },
    get zoom() {
      return zoom;
    },
    get minZoom() {
      return minZoom;
    },
    get fitted() {
      return zoom === minZoom;
    },
    get center() {
      return center;
    },
    fit: () => {
      held = undefined;
      pickedZoom = undefined;
      offset = { x: 0, y: 0 };
    },
    zoomTo: (value, point = { x: room.width / 2, y: room.height / 2 }) => {
      const newZoom = Math.min(Math.max(value, minZoom), MAX_ZOOM);
      const factor = newZoom / zoom;

      offset = limitOffset(
        {
          x: point.x - (point.x - center.x) * factor - room.width / 2,
          y: point.y - (point.y - center.y) * factor - room.height / 2,
        },
        newZoom,
      );
      pickedZoom = newZoom === minZoom ? undefined : newZoom;
    },
    pan: ({ x, y }) => {
      offset = limitOffset(
        { x: center.x + x - room.width / 2, y: center.y + y - room.height / 2 },
        zoom,
      );
    },
    hold: (holding) => {
      held = holding ? { zoom, center } : undefined;
    },
    /* eslint-enable jsdoc/require-jsdoc */
  };
};
