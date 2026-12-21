import {
  CAPTURE_FORMATS,
  captureFrame,
  getCameraIds,
  getCaptureError,
  getNextCameraConstraints,
  requestCamera,
  requestScreen,
} from '$lib/services/assets/image-creation/capture';
import { createLatestGuard } from '$lib/services/utils/scheduling';

/**
 * @import {
 * CaptureError,
 * CaptureFormat,
 * CaptureSource,
 * } from '$lib/services/assets/image-creation/capture';
 */

/**
 * State of capturing an image from the camera or screen: the live video, and then the image taken
 * from it. The video goes on behind the image, so another one can be taken right away, until
 * {@link stop} is called. The browser shows the user that the camera or screen is being captured,
 * so it has to be called as soon as the image is settled or the user leaves.
 */
export class CaptureSession {
  /**
   * Source.
   * @type {CaptureSource}
   */
  source;

  /**
   * Live video, if any.
   * @type {MediaStream | undefined}
   */
  stream = $state.raw();

  /** Whether the video has been requested, but the user has yet to allow it. */
  requesting = $state(false);

  /**
   * Why the video couldn’t be captured, if it couldn’t.
   * @type {CaptureError | undefined}
   */
  error = $state();

  /**
   * Image taken, which can be replaced with an edited one.
   * @type {File | undefined}
   */
  file = $state.raw();

  /**
   * IDs of the cameras on the device.
   * @type {string[]}
   */
  cameraIds = $state.raw([]);

  /**
   * Settings of the video.
   * @type {MediaTrackSettings}
   */
  settings = $state.raw({});

  /** Guard for the requests, as the user can leave or make another one before allowing one. */
  #requestGuard = createLatestGuard();

  /**
   * Create a new `CaptureSession` instance.
   * @param {CaptureSource} source Source.
   */
  constructor(source) {
    this.source = source;

    /**
     * File format of the image to be taken.
     * @type {CaptureFormat}
     */
    this.format = $state(CAPTURE_FORMATS[source][0]);
  }

  /**
   * Start capturing. Any error is kept in {@link error}.
   * @param {MediaTrackConstraints} [constraints] Constraints to pick the camera. Default: the one
   * on the back of a phone, or the default one on a computer.
   */
  async start(constraints = { facingMode: { ideal: 'environment' } }) {
    // A phone can’t use two cameras at a time
    this.stop();

    const isLatest = this.#requestGuard.next();

    this.error = undefined;
    this.file = undefined;
    this.requesting = true;

    try {
      const stream = await (this.source === 'camera'
        ? requestCamera(constraints)
        : requestScreen());

      if (!isLatest()) {
        stream.getTracks().forEach((track) => track.stop());

        return;
      }

      const [track] = stream.getVideoTracks();

      // The user has stopped sharing the screen, or unplugged the camera. This isn’t called when
      // the track is stopped here
      track.addEventListener('ended', () => {
        if (this.stream === stream) {
          this.stream = undefined;

          if (this.source === 'camera' && !this.file) {
            this.error = 'failed';
          }
        }
      });

      this.settings = track.getSettings();
      this.stream = stream;
      this.requesting = false;

      if (this.source === 'camera') {
        const cameraIds = await getCameraIds();

        if (isLatest()) {
          this.cameraIds = cameraIds;
        }
      }
    } catch (ex) {
      if (!isLatest()) {
        return;
      }

      this.requesting = false;

      // The cameras couldn’t be listed, so there’s just no way to switch
      if (this.stream) {
        return;
      }

      this.error = getCaptureError(ex, this.source);

      if (this.error === 'failed') {
        // eslint-disable-next-line no-console
        console.error(ex);
      }
    }
  }

  /**
   * Stop capturing. The image taken is kept.
   */
  stop() {
    // Ignore the request in progress, if any
    this.#requestGuard.next();
    this.requesting = false;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = undefined;
  }

  /**
   * Switch to another camera.
   */
  async switchCamera() {
    const { deviceId } = this.settings;

    await this.start(getNextCameraConstraints(this.settings, this.cameraIds));

    // The camera of a computer can face the user without another one facing the other way, so the
    // same camera is given again. Switch to the next one whatever its side
    if (this.stream && deviceId && this.settings.deviceId === deviceId) {
      await this.start(getNextCameraConstraints({ deviceId }, this.cameraIds));
    }
  }

  /**
   * Take an image from the live video.
   * @param {HTMLVideoElement} video Video element playing it.
   */
  async take(video) {
    const { stream } = this;

    try {
      const file = await captureFrame(video, this.source, this.format);

      // The user has left or switched to another camera in the meantime
      if (this.stream === stream) {
        this.file = file;
      }
    } catch (ex) {
      // eslint-disable-next-line no-console
      console.error(ex);

      if (this.stream === stream) {
        this.stop();
        this.error = 'failed';
      }
    }
  }

  /**
   * Discard the image to take another one. The video is requested again if it has been stopped.
   */
  async retake() {
    if (this.stream) {
      this.file = undefined;
    } else {
      await this.start();
    }
  }
}
