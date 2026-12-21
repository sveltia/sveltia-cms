import { createImageFile } from '$lib/services/assets/image-creation/file';
import { env } from '$lib/services/user/env.svelte';
import { EDITED_IMAGE_QUALITY } from '$lib/services/utils/media/image';
import { exportCanvasAsFormat } from '$lib/services/utils/media/image/encode';

/**
 * Where an image is captured from.
 * @typedef {'camera' | 'screen'} CaptureSource
 */

/**
 * File format of a captured image.
 * @typedef {'jpeg' | 'png' | 'webp'} CaptureFormat
 */

/**
 * Why the camera or screen can’t be captured: `denied` if the user, the browser or the operating
 * system doesn’t allow it, `not_found` if there is no camera, `in_use` if another app is using it,
 * or `failed` for anything else.
 * @typedef {'denied' | 'not_found' | 'in_use' | 'failed'} CaptureError
 */

/**
 * Highest resolution asked of a camera, which gives the closest one it has. Without it, a camera
 * typically gives a small video of 640×480 pixels.
 */
const CAMERA_RESOLUTION = { width: { ideal: 3840 }, height: { ideal: 2160 } };
/**
 * Aspect ratio asked of a computer’s camera. The camera of a recent MacBook has portrait and square
 * formats as well, and 1080×1920 pixels would otherwise be taken as closer to the resolution above
 * than 1920×1080. A phone turns the video to match the way it’s held, so it’s left alone.
 */
const CAMERA_ASPECT_RATIO = { aspectRatio: { ideal: 16 / 9 } };

/**
 * Formats an image from each source can be saved in. The first one is the default.
 * @type {Record<CaptureSource, CaptureFormat[]>}
 */
export const CAPTURE_FORMATS = { camera: ['jpeg', 'webp'], screen: ['png', 'webp'] };

/**
 * File name prefix and encoding options of each source: a photo is compressed, while the text on a
 * screen has to stay sharp.
 */
const FILE_OPTIONS = {
  camera: { prefix: 'photo', encoding: { quality: EDITED_IMAGE_QUALITY } },
  screen: { prefix: 'screenshot', encoding: { lossless: true } },
};

/**
 * Get the reason for a failure to capture the camera or screen.
 * @param {unknown} ex Exception thrown by the browser.
 * @param {CaptureSource} source Source.
 * @returns {CaptureError | undefined} Reason, or `undefined` if the user has just dismissed the
 * browser’s screen picker, which isn’t an error.
 */
export const getCaptureError = (ex, source) => {
  const { name, message } = /** @type {Error} */ (ex);

  if (name === 'NotAllowedError') {
    // The same error is thrown when the operating system doesn’t let the browser capture the
    // screen, or the site’s `Permissions-Policy` header turns it off. Chrome only tells that in the
    // message: “Permission denied by system” or “… is disallowed by permissions policy”
    return source === 'screen' && !/system|policy/i.test(message) ? undefined : 'denied';
  }

  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'not_found';
  }

  return name === 'NotReadableError' ? 'in_use' : 'failed';
};

/**
 * Request the video of a camera, which the user has to allow.
 * @param {MediaTrackConstraints} constraints Constraints to pick the camera.
 * @returns {Promise<MediaStream>} Stream.
 * @throws {DOMException} If it can’t be captured. See {@link getCaptureError}.
 */
export const requestCamera = (constraints) =>
  navigator.mediaDevices.getUserMedia({
    video: {
      ...CAMERA_RESOLUTION,
      ...(env.hasMouse ? CAMERA_ASPECT_RATIO : {}),
      ...constraints,
    },
  });

/**
 * Have the user pick a screen, window or tab, and request its video. The CMS itself isn’t offered,
 * as the dialog would be in the way, and keeps the focus if the browser allows.
 * @returns {Promise<MediaStream>} Stream.
 * @throws {DOMException} If it can’t be captured. See {@link getCaptureError}.
 */
export const requestScreen = () => {
  const { CaptureController } = /** @type {any} */ (globalThis);
  const controller = CaptureController ? new CaptureController() : undefined;

  controller?.setFocusBehavior?.('no-focus-change');

  return navigator.mediaDevices.getDisplayMedia(
    /** @type {DisplayMediaStreamOptions} */ ({
      video: true,
      audio: false,
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'exclude',
      ...(controller ? { controller } : {}),
    }),
  );
};

/**
 * Get the IDs of the cameras on the device. They’re only given once the user has allowed the CMS to
 * use a camera.
 * @returns {Promise<string[]>} Device IDs.
 */
export const getCameraIds = async () =>
  (await navigator.mediaDevices.enumerateDevices())
    .filter(({ kind }) => kind === 'videoinput')
    .map(({ deviceId }) => deviceId);

/**
 * Get the constraints to switch to another camera: the one on the other side of a phone, or the
 * next one on a computer, whose cameras don’t face a side.
 * @param {MediaTrackSettings} settings Settings of the current camera.
 * @param {string[]} cameraIds IDs of the cameras on the device.
 * @returns {MediaTrackConstraints} Constraints.
 */
export const getNextCameraConstraints = ({ facingMode, deviceId }, cameraIds) => {
  if (facingMode === 'user' || facingMode === 'environment') {
    return { facingMode: { ideal: facingMode === 'user' ? 'environment' : 'user' } };
  }

  const index = cameraIds.indexOf(/** @type {string} */ (deviceId));

  return { deviceId: { exact: cameraIds[(index + 1) % cameraIds.length] } };
};

/**
 * Save the current frame of a video as an image. If it can’t be encoded in the given format, like
 * WebP in Safari, which takes a library that may fail to load, the default format of the source is
 * used instead, as the moment may not come again.
 * @param {HTMLVideoElement} video Video element playing the stream.
 * @param {CaptureSource} source Source of the stream.
 * @param {CaptureFormat} format File format.
 * @returns {Promise<File>} Image file.
 * @throws {Error} If the image can’t be encoded in the default format either.
 */
export const captureFrame = async (video, source, format) => {
  const { prefix, encoding } = FILE_OPTIONS[source];
  const { videoWidth, videoHeight } = video;
  const canvas = new OffscreenCanvas(videoWidth, videoHeight);
  const context = /** @type {OffscreenCanvasRenderingContext2D} */ (canvas.getContext('2d'));

  context.drawImage(video, 0, 0, videoWidth, videoHeight);

  const [defaultFormat] = CAPTURE_FORMATS[source];
  /** @type {Blob} */
  let blob;

  try {
    blob = await exportCanvasAsFormat(canvas, { format, ...encoding });
  } catch (ex) {
    if (format === defaultFormat) {
      throw ex;
    }

    // eslint-disable-next-line no-console
    console.error(ex);
    blob = await exportCanvasAsFormat(canvas, { format: defaultFormat, ...encoding });
  }

  return createImageFile(blob, prefix);
};
