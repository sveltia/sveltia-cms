/**
 * Sizes and scaling of the responsive design mode of the Preview Pane, where the preview frame has
 * a chosen viewport size and is scaled down to fit the pane, like the device mode of a browser.
 */

/**
 * @import { PreviewSize, PreviewViewportSettings, PreviewZoom } from '$lib/types/private';
 */

/**
 * Smallest width and height of the frame.
 */
export const MIN_SIZE = 50;
/**
 * Largest width and height of the frame.
 */
export const MAX_SIZE = 5000;
/**
 * Width below which the frame’s scrollbars are hidden, as those of a phone or tablet don’t take
 * space.
 */
export const HIDDEN_SCROLLBAR_WIDTH = 1024;
/**
 * Values of the zoom menu.
 * @type {PreviewZoom[]}
 */
export const ZOOM_OPTIONS = ['fit', 0.5, 0.75, 1];

/**
 * Distance an arrow key moves a handle.
 */
const KEY_STEP = 10;
/**
 * Distance an arrow key moves a handle with the Shift key.
 */
const LARGE_KEY_STEP = 50;

/**
 * Sizes offered unless the `editor.preview_sizes` option replaces them. The `key` is used to
 * localize the name.
 * @type {PreviewSize[]}
 */
export const BUILT_IN_SIZES = [
  { key: 'mobile', width: 390, height: 844 },
  { key: 'tablet', width: 820, height: 1180 },
  { key: 'desktop', width: 1440, height: 900 },
];

/**
 * Check if a value can be the width or height of the frame.
 * @param {unknown} value Value.
 * @returns {boolean} Result.
 */
export const isValidDimension = (value) =>
  Number.isInteger(value) &&
  /** @type {number} */ (value) >= MIN_SIZE &&
  /** @type {number} */ (value) <= MAX_SIZE;

/**
 * Check if a value is a size that can be listed, as given in the `editor.preview_sizes` option.
 * @param {any} size Value.
 * @returns {boolean} Result.
 */
export const isValidSize = (size) =>
  !!size &&
  typeof size.label === 'string' &&
  isValidDimension(size.width) &&
  (size.height === undefined || isValidDimension(size.height));

/**
 * Get the sizes to offer.
 * @param {unknown} [configured] Value of the `editor.preview_sizes` option, if set.
 * @returns {PreviewSize[]} Valid sizes of the option, or the built-in sizes if there is none.
 */
export const getPreviewSizes = (configured) => {
  const sizes = Array.isArray(configured) ? configured.filter(isValidSize) : [];

  return sizes.length ? sizes : BUILT_IN_SIZES;
};

/**
 * Round a width or height and keep it within the limits.
 * @param {number} value Value.
 * @returns {number} Value.
 */
export const clampDimension = (value) => Math.min(Math.max(Math.round(value), MIN_SIZE), MAX_SIZE);

/**
 * Get the state of the responsive design mode from the saved settings, which may be missing or out
 * of date.
 * @param {any} saved Saved state.
 * @param {PreviewSize[]} sizes Sizes offered, the first of which is used when no size is saved.
 * @returns {PreviewViewportSettings} State.
 */
export const getViewport = (saved, sizes) => {
  const hasSize = Number.isFinite(saved?.width);
  const { width, height } = hasSize ? saved : sizes[0];

  return {
    enabled: saved?.enabled === true,
    width: clampDimension(width),
    height: Number.isFinite(height) ? clampDimension(height) : undefined,
    zoom: ZOOM_OPTIONS.includes(saved?.zoom) ? saved.zoom : 'fit',
  };
};

/**
 * Swap the width and height. A size that fills the pane’s height can’t be rotated.
 * @param {{ width: number, height?: number }} size Size.
 * @returns {{ width: number, height?: number }} Size.
 */
export const rotateSize = ({ width, height }) =>
  height === undefined ? { width, height } : { width: height, height: width };

/**
 * Find the size in the list that matches the frame, in either orientation.
 * @param {PreviewSize[]} sizes Sizes offered.
 * @param {{ width: number, height?: number }} size Size of the frame.
 * @returns {number} Index, or `-1` if the size is a custom one.
 */
export const findSizeIndex = (sizes, { width, height }) => {
  const index = sizes.findIndex((size) => size.width === width && size.height === height);

  if (index !== -1 || height === undefined) {
    return index;
  }

  return sizes.findIndex((size) => size.width === height && size.height === width);
};

/**
 * Get the factor the frame is scaled by.
 * @param {object} args Arguments.
 * @param {number} args.width Frame width.
 * @param {number} [args.height] Frame height, unless the frame fills the pane’s height.
 * @param {PreviewZoom} args.zoom Zoom.
 * @param {number} args.availableWidth Width of the area the frame is shown in.
 * @param {number} args.availableHeight Height of the area.
 * @returns {number} Scale. With `fit`, it’s never over `1`, and `1` before the area is measured.
 */
export const getScale = ({ width, height, zoom, availableWidth, availableHeight }) => {
  if (zoom !== 'fit') {
    return zoom;
  }

  if (availableWidth <= 0 || availableHeight <= 0) {
    return 1;
  }

  return Math.min(1, availableWidth / width, height ? availableHeight / height : 1);
};

/**
 * Get the real and the scaled size of the frame. The sizes are rounded down, so a frame that fits
 * the area never makes it scroll.
 * @param {object} args Arguments.
 * @param {number} args.width Frame width.
 * @param {number} [args.height] Frame height, unless the frame fills the pane’s height.
 * @param {number} args.scale Scale.
 * @param {number} args.availableHeight Height of the area.
 * @returns {{ width: number, height: number, scaledWidth: number, scaledHeight: number }} Sizes.
 */
export const getFrameSize = ({ width, height, scale, availableHeight }) => {
  const realHeight = height ?? Math.max(Math.floor(availableHeight / scale), 0);

  return {
    width,
    height: realHeight,
    scaledWidth: Math.floor(width * scale),
    scaledHeight: Math.floor(realHeight * scale),
  };
};

/**
 * Get the new width while the side of the frame is dragged. The frame is centered as long as it
 * fits the area, so the width changes by twice the distance its edge moves. A larger frame starts
 * at the start of the area, so the width changes by the distance.
 * @param {object} args Arguments.
 * @param {number} args.distance Distance the pointer has moved outwards.
 * @param {number} args.width Width when the drag started.
 * @param {number} args.scale Scale.
 * @param {number} args.availableWidth Width of the area.
 * @returns {number} Width.
 */
const getWidthForDrag = ({ distance, width, scale, availableWidth }) => {
  const scaledWidth = width * scale;

  // Distance from the start of the area to the edge that’s dragged
  const position =
    (scaledWidth <= availableWidth ? (availableWidth + scaledWidth) / 2 : scaledWidth) + distance;

  return (position <= availableWidth ? position * 2 - availableWidth : position) / scale;
};

/**
 * Get the new size while a handle is dragged, so the edge stays under the pointer. The frame is
 * aligned to the top, so the height changes by the distance the pointer has moved.
 * @param {object} args Arguments.
 * @param {'side' | 'bottom' | 'corner'} args.edge Handle.
 * @param {number} args.dx Horizontal distance of the pointer from where the drag started.
 * @param {number} args.dy Vertical distance.
 * @param {number} args.width Width when the drag started.
 * @param {number} args.height Rendered height when the drag started.
 * @param {number} args.scale Scale, which is kept during the drag.
 * @param {number} args.availableWidth Width of the area the frame is shown in.
 * @param {boolean} args.rtl Whether the layout is right-to-left.
 * @returns {{ width?: number, height?: number }} New dimensions of what the handle changes.
 */
export const getSizeForDrag = ({ edge, dx, dy, width, height, scale, availableWidth, rtl }) => ({
  ...(edge === 'bottom'
    ? {}
    : {
        width: clampDimension(
          getWidthForDrag({ distance: rtl ? -dx : dx, width, scale, availableWidth }),
        ),
      }),
  ...(edge === 'side' ? {} : { height: clampDimension(height + dy / scale) }),
});

/**
 * Get the new size for a key pressed on a handle.
 * @param {object} args Arguments.
 * @param {'side' | 'bottom'} args.edge Handle.
 * @param {string} args.key Key.
 * @param {boolean} args.shiftKey Whether the Shift key is pressed.
 * @param {boolean} args.rtl Whether the layout is right-to-left.
 * @param {number} args.width Current width.
 * @param {number} args.height Current rendered height.
 * @returns {{ width?: number, height?: number } | undefined} New dimension, or `undefined` if the
 * key does nothing.
 */
export const getSizeForKey = ({ edge, key, shiftKey, rtl, width, height }) => {
  const step = shiftKey ? LARGE_KEY_STEP : KEY_STEP;
  const side = edge === 'side';
  const value = side ? width : height;

  const [grow, shrink] = side
    ? rtl
      ? ['ArrowLeft', 'ArrowRight']
      : ['ArrowRight', 'ArrowLeft']
    : ['ArrowDown', 'ArrowUp'];

  const newValue = {
    Home: MIN_SIZE,
    End: MAX_SIZE,
    [grow]: value + step,
    [shrink]: value - step,
  }[key];

  if (newValue === undefined) {
    return undefined;
  }

  return { [side ? 'width' : 'height']: clampDimension(newValue) };
};
