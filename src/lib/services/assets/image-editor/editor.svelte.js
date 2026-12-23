import {
  alignCrop,
  cropRegion,
  getLargestCrop,
  isSameCrop,
  limitCrop,
  normalizeAngle,
  placeCrop,
  resizeCrop,
} from '$lib/services/assets/image-editor/geometry';
import { rotatePoint } from '$lib/services/assets/rotation';

/**
 * @import { MediaDimensions } from '$lib/types/private';
 * @import { ImageRegion, Point, Rect } from '$lib/services/assets/image-editor/geometry';
 */

/**
 * Aspect ratios offered, along with {@link FREEFORM}. The inverse of each ratio is there as well,
 * as swapping the width and height goes from one to the other.
 */
export const ASPECT_RATIOS = ['1:1', '5:4', '4:5', '4:3', '3:4', '3:2', '2:3', '16:9', '9:16'];

/**
 * Value that stands for any aspect ratio.
 */
export const FREEFORM = 'freeform';

/**
 * Angle and crop, which are changed together by a drag.
 * @typedef {{ angle: number, crop: Rect }} ImageAdjustment
 */

/**
 * State of an image being edited, created with {@link createImageEditor}.
 * @typedef {object} ImageEditor
 * @property {ImageRegion} base Region of the original image being shown, which is the whole image
 * until it’s cropped.
 * @property {number} angle Angle the shown region is rotated by, in degrees.
 * @property {Rect} crop Crop over the shown region.
 * @property {number} width Width the image is saved with.
 * @property {number} height Height the image is saved with.
 * @property {ImageRegion} region Region of the original image to be saved.
 * @property {string} aspectRatio One of {@link ASPECT_RATIOS} or {@link FREEFORM}.
 * @property {boolean} locked Whether the aspect ratio is kept.
 * @property {boolean} adjusted Whether the image has been rotated, or the crop changed, since it
 * was last cropped.
 * @property {boolean} modified Whether the image to be saved is different from the original one.
 * @property {(size: MediaDimensions) => void} load Start editing an image of the given size.
 * @property {() => void} reset Undo all the changes.
 * @property {() => ImageAdjustment} getAdjustment Get the angle and the crop, to start a drag with.
 * @property {(adjustment: ImageAdjustment) => void} restore Put the angle and the crop back.
 * @property {(angle: number) => void} rotate Rotate the image to the given angle.
 * @property {(delta: Point, start?: ImageAdjustment) => void} move Move the crop.
 * @property {(args: ResizeArguments) => void} resize Resize the crop.
 * @property {(value: string) => void} setAspectRatio Pick an aspect ratio.
 * @property {() => void} toggleLock Keep the current aspect ratio, or stop doing so.
 * @property {() => void} swap Swap the width and height of the crop.
 * @property {(size: Partial<MediaDimensions>) => void} setSize Set the width or height the image is
 * saved with.
 * @property {() => void} applyCrop Remove the part outside the crop.
 */

/**
 * @typedef {object} ResizeArguments
 * @property {Point} direction Edge or corner being dragged. See `resizeCrop()`.
 * @property {Point} delta Distance it’s been dragged.
 * @property {number} minSize Smallest width and height.
 * @property {ImageAdjustment} start Crop the drag started with.
 */

/**
 * Create the state of an image being edited. All the changes are kept as numbers, and the image is
 * only drawn once, when it’s saved, so nothing is lost however many times it’s cropped or rotated.
 * @returns {ImageEditor} State.
 */
export const createImageEditor = () => {
  /** @type {MediaDimensions} */
  let original = $state.raw({ width: 1, height: 1 });
  /** @type {ImageRegion} */
  let base = $state.raw({ x: 0, y: 0, width: 1, height: 1, angle: 0 });
  let angle = $state(0);
  /** @type {Rect} */
  let crop = $state.raw({ x: 0, y: 0, width: 1, height: 1 });
  /** Size the image is saved with, relative to that of the crop. */
  let scale = $state(1);
  /**
   * Aspect ratio to be kept, if any.
   * @type {number | undefined}
   */
  let ratio = $state();
  let aspectRatio = $state(FREEFORM);
  /**
   * Angle and crop the image has last been rotated from, the crop this has led to, and the aspect
   * ratio kept, if any.
   * @type {{ start: ImageAdjustment, crop: Rect, ratio: number | undefined } | undefined}
   */
  let lastRotation;
  const adjusted = $derived(angle !== 0 || !isSameCrop(crop, { ...base, x: 0, y: 0 }));
  const width = $derived(Math.max(Math.round(crop.width * scale), 1));
  const height = $derived(Math.max(Math.round(crop.height * scale), 1));

  const isWhole = $derived(
    !adjusted && base.angle === 0 && isSameCrop(base, { x: 0, y: 0, ...original }),
  );

  const modified = $derived(!isWhole || width !== original.width || height !== original.height);

  /**
   * Set the crop, aligned to the pixel grid if possible.
   * @param {Rect} newCrop Crop within the image.
   */
  const setCrop = (newCrop) => {
    crop = alignCrop({ base, angle, crop: newCrop });
  };

  /**
   * Show a region of the original image, with the crop all over it.
   * @param {ImageRegion} region Region.
   */
  const show = (region) => {
    base = region;
    angle = 0;
    crop = { x: 0, y: 0, width: region.width, height: region.height };
  };

  /**
   * Get the angle and the crop.
   * @returns {ImageAdjustment} Angle and crop.
   */
  const getAdjustment = () => ({ angle, crop });

  /**
   * Undo all the changes.
   * @type {ImageEditor['reset']}
   */
  const reset = () => {
    show({ x: 0, y: 0, ...original, angle: 0 });
    scale = 1;
    ratio = undefined;
    aspectRatio = FREEFORM;
  };

  /**
   * Rotate the image. A crop that covers as much of the image as possible still does afterwards,
   * while another one stays over the same part of the image. It’s scaled down where it doesn’t
   * fit, so each rotation starts over from the crop as it was before the first one, until it’s
   * changed in another way. It would otherwise get smaller each time the image is turned.
   * @type {ImageEditor['rotate']}
   */
  const rotate = (newAngle) => {
    // The ratio may have been locked since, which is that of the current crop rather than the first
    const start =
      lastRotation?.crop === crop && lastRotation.ratio === ratio
        ? lastRotation.start
        : getAdjustment();

    const largestCrop = alignCrop({
      base,
      angle: start.angle,
      crop: getLargestCrop({ base, angle: start.angle, ratio }),
    });

    angle = normalizeAngle(newAngle);

    setCrop(
      isSameCrop(start.crop, largestCrop)
        ? getLargestCrop({ base, angle, ratio })
        : placeCrop({
            base,
            angle,
            crop: { ...start.crop, ...rotatePoint(start.crop, angle - start.angle) },
          }),
    );

    lastRotation = { start, crop, ratio };
  };

  /**
   * Set the size the image is saved with. While the aspect ratio is locked, the whole crop is
   * scaled down, or back up to its original size. Otherwise, the crop itself is changed.
   * @type {ImageEditor['setSize']}
   */
  const setSize = (size) => {
    /** @type {(keyof MediaDimensions)[]} */ (['width', 'height']).forEach((key) => {
      const length = size[key];

      // An empty text box
      if (!length || !(length > 0)) {
        return;
      }

      if (ratio !== undefined) {
        scale = Math.min(length / crop[key], 1);

        return;
      }

      // Find the largest size allowed at the center, where there is the most room
      const from = { ...crop, x: 0, y: 0 };
      const to = { ...from, [key]: length / scale };

      setCrop(
        placeCrop({
          base,
          angle,
          crop: { ...limitCrop({ base, angle, from, to }), x: crop.x, y: crop.y },
        }),
      );
    });
  };

  return {
    /* eslint-disable jsdoc/require-jsdoc -- described in the type */
    get base() {
      return base;
    },
    get angle() {
      return angle;
    },
    get crop() {
      return crop;
    },
    get width() {
      return width;
    },
    get height() {
      return height;
    },
    get region() {
      return cropRegion(base, { angle, crop });
    },
    get aspectRatio() {
      return aspectRatio;
    },
    get locked() {
      return ratio !== undefined;
    },
    get adjusted() {
      return adjusted;
    },
    get modified() {
      return modified;
    },
    load: (size) => {
      original = size;
      reset();
    },
    reset,
    getAdjustment,
    restore: (adjustment) => {
      ({ angle, crop } = adjustment);
    },
    rotate,
    move: ({ x, y }, start = getAdjustment()) => {
      setCrop(
        placeCrop({
          base,
          angle,
          crop: { ...start.crop, x: start.crop.x + x, y: start.crop.y + y },
        }),
      );
    },
    resize: ({ direction, delta, minSize, start }) => {
      setCrop(
        resizeCrop({
          base,
          angle,
          crop: start.crop,
          direction,
          delta,
          minSize,
          ratio,
        }),
      );
    },
    setAspectRatio: (value) => {
      aspectRatio = value;

      if (value === FREEFORM) {
        ratio = undefined;

        return;
      }

      const [w, h] = value.split(':').map(Number);

      ratio = w / h;
      setCrop(getLargestCrop({ base, angle, ratio }));
    },
    toggleLock: () => {
      if (ratio === undefined) {
        ratio = crop.width / crop.height;
      } else {
        ratio = undefined;
        aspectRatio = FREEFORM;
      }
    },
    swap: () => {
      if (ratio !== undefined) {
        ratio = 1 / ratio;
      }

      if (aspectRatio !== FREEFORM) {
        aspectRatio = aspectRatio.split(':').reverse().join(':');
      }

      setCrop(
        placeCrop({ base, angle, crop: { ...crop, width: crop.height, height: crop.width } }),
      );
    },
    setSize,
    applyCrop: () => {
      show(cropRegion(base, { angle, crop }));
    },
    /* eslint-enable jsdoc/require-jsdoc */
  };
};
