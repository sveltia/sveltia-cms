// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { captureFrame, getCameraIds, requestCamera, requestScreen } from './capture';
import { CaptureSession } from './capture-session.svelte';

vi.mock('./capture', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  requestCamera: vi.fn(),
  requestScreen: vi.fn(),
  getCameraIds: vi.fn(),
  captureFrame: vi.fn(),
}));

/**
 * Create a mock stream.
 * @param {MediaTrackSettings} [settings] Settings of the video track.
 * @returns {{ stream: any, track: any }} Stream and its track.
 */
const createStream = (settings = {}) => {
  const track = Object.assign(new EventTarget(), {
    stop: vi.fn(),
    getSettings: vi.fn(() => settings),
  });

  const getTracks = vi.fn(() => [track]);

  return { stream: { getTracks, getVideoTracks: getTracks }, track };
};

const video = /** @type {any} */ ({});
const file = new File(['image'], 'photo.jpg');

describe('CaptureSession', () => {
  /** @type {import('vitest').MockInstance} */
  let error;

  beforeEach(() => {
    error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(getCameraIds).mockResolvedValue(['a', 'b']);
    vi.mocked(captureFrame).mockResolvedValue(file);
  });

  test('takes a photo, and another one', async () => {
    const { stream, track } = createStream({ facingMode: 'user' });
    const session = new CaptureSession('camera');

    vi.mocked(requestCamera).mockResolvedValue(stream);

    const starting = session.start();

    expect(session.requesting).toBe(true);
    await starting;
    expect(session.requesting).toBe(false);
    expect(requestCamera).toHaveBeenCalledWith({ facingMode: { ideal: 'environment' } });
    expect(session.stream).toBe(stream);
    expect(session.cameraIds).toEqual(['a', 'b']);

    await session.take(video);
    expect(captureFrame).toHaveBeenCalledWith(video, 'camera', 'jpeg');
    expect(session.file).toBe(file);

    // The camera is still on
    await session.retake();
    expect(session.file).toBeUndefined();
    expect(requestCamera).toHaveBeenCalledOnce();

    session.format = 'webp';
    await session.take(video);
    expect(captureFrame).toHaveBeenLastCalledWith(video, 'camera', 'webp');
    session.stop();
    expect(track.stop).toHaveBeenCalled();
    expect(session.stream).toBeUndefined();
    expect(session.file).toBe(file);

    // The camera has to be turned on again
    await session.retake();
    expect(session.file).toBeUndefined();
    expect(requestCamera).toHaveBeenCalledTimes(2);
  });

  test('switches to another camera, turning off the current one first', async () => {
    const { stream, track } = createStream({ facingMode: 'environment' });
    const other = createStream({ facingMode: 'user' });
    const session = new CaptureSession('camera');

    vi.mocked(requestCamera).mockResolvedValueOnce(stream);
    await session.start();

    vi.mocked(requestCamera).mockImplementationOnce(async () => {
      expect(track.stop).toHaveBeenCalled();

      return other.stream;
    });
    await session.switchCamera();
    expect(requestCamera).toHaveBeenLastCalledWith({ facingMode: { ideal: 'user' } });
    expect(session.stream).toBe(other.stream);
  });

  test('switches to the next camera if none faces the other way', async () => {
    const session = new CaptureSession('camera');

    vi.mocked(requestCamera)
      .mockResolvedValueOnce(createStream({ facingMode: 'user', deviceId: 'a' }).stream)
      .mockResolvedValueOnce(createStream({ facingMode: 'user', deviceId: 'a' }).stream)
      .mockResolvedValueOnce(createStream({ deviceId: 'b' }).stream);
    await session.start();
    await session.switchCamera();
    expect(requestCamera).toHaveBeenLastCalledWith({ deviceId: { exact: 'b' } });
    expect(session.settings.deviceId).toBe('b');
  });

  test('turns the camera off if the user has left before allowing it', async () => {
    const { stream, track } = createStream();
    const session = new CaptureSession('camera');
    const { promise, resolve } = /** @type {PromiseWithResolvers<any>} */ (Promise.withResolvers());

    vi.mocked(requestCamera).mockReturnValueOnce(promise);

    const starting = session.start();

    session.stop();
    resolve(stream);
    await starting;
    expect(track.stop).toHaveBeenCalled();
    expect(session.stream).toBeUndefined();
    expect(session.requesting).toBe(false);
  });

  test('ignores an error once the user has left', async () => {
    const session = new CaptureSession('camera');
    const { promise, reject } = /** @type {PromiseWithResolvers<any>} */ (Promise.withResolvers());

    vi.mocked(requestCamera).mockReturnValueOnce(promise);

    const starting = session.start();

    session.stop();
    reject(new DOMException('', 'NotAllowedError'));
    await starting;
    expect(session.error).toBeUndefined();
  });

  test('ignores the cameras listed once the user has left', async () => {
    const session = new CaptureSession('camera');
    const { promise, resolve } = /** @type {PromiseWithResolvers<any>} */ (Promise.withResolvers());

    vi.mocked(requestCamera).mockResolvedValueOnce(createStream().stream);
    vi.mocked(getCameraIds).mockReturnValueOnce(promise);

    const starting = session.start();

    await vi.waitFor(() => expect(session.stream).toBeDefined());
    session.stop();
    resolve(['a', 'b']);
    await starting;
    expect(session.cameraIds).toEqual([]);
  });

  test('tells why the camera can’t be used', async () => {
    const session = new CaptureSession('camera');

    vi.mocked(requestCamera).mockRejectedValueOnce(new DOMException('', 'NotAllowedError'));
    await session.start();
    expect(session.error).toBe('denied');
    expect(session.requesting).toBe(false);
    expect(error).not.toHaveBeenCalled();

    vi.mocked(requestCamera).mockRejectedValueOnce(new DOMException('', 'AbortError'));
    await session.start();
    expect(session.error).toBe('failed');
    expect(error).toHaveBeenCalledOnce();

    // The cameras can’t be listed, so there’s no way to switch
    vi.mocked(requestCamera).mockResolvedValueOnce(createStream().stream);
    vi.mocked(getCameraIds).mockRejectedValueOnce(new Error());
    await session.start();
    expect(session.error).toBeUndefined();
    expect(session.stream).toBeDefined();
    expect(session.cameraIds).toEqual([]);
  });

  test('captures the screen, unless the user dismisses the picker', async () => {
    const session = new CaptureSession('screen');

    expect(session.format).toBe('png');
    vi.mocked(requestScreen).mockRejectedValueOnce(new DOMException('', 'NotAllowedError'));
    await session.start();
    expect(session.error).toBeUndefined();
    expect(session.stream).toBeUndefined();

    vi.mocked(requestScreen).mockResolvedValueOnce(createStream().stream);
    await session.start();
    expect(session.stream).toBeDefined();
    expect(getCameraIds).not.toHaveBeenCalled();
  });

  test('handles the video ended by the user', async () => {
    const screen = createStream();
    const session = new CaptureSession('screen');

    vi.mocked(requestScreen).mockResolvedValueOnce(screen.stream);
    await session.start();
    await session.take(video);
    screen.track.dispatchEvent(new Event('ended'));
    // The image is kept
    expect(session.stream).toBeUndefined();
    expect(session.file).toBe(file);
    expect(session.error).toBeUndefined();

    // An unplugged camera
    const camera = createStream();
    const cameraSession = new CaptureSession('camera');

    vi.mocked(requestCamera).mockResolvedValue(camera.stream);
    await cameraSession.start();
    camera.track.dispatchEvent(new Event('ended'));
    expect(cameraSession.error).toBe('failed');

    // The event of a stream no longer used
    const other = createStream();

    vi.mocked(requestCamera).mockResolvedValue(other.stream);
    await cameraSession.start();
    camera.track.dispatchEvent(new Event('ended'));
    expect(cameraSession.stream).toBe(other.stream);
  });

  test('handles a failure to take the image', async () => {
    const session = new CaptureSession('camera');

    vi.mocked(requestCamera).mockResolvedValue(createStream().stream);
    await session.start();
    vi.mocked(captureFrame).mockRejectedValueOnce(new Error());
    await session.take(video);
    expect(session.error).toBe('failed');
    expect(session.stream).toBeUndefined();
    expect(error).toHaveBeenCalledOnce();

    // The user has left in the meantime
    await session.start();

    const taking = session.take(video);

    session.stop();
    await taking;
    expect(session.file).toBeUndefined();

    await session.start();
    vi.mocked(captureFrame).mockRejectedValueOnce(new Error());

    const failing = session.take(video);

    session.stop();
    await failing;
    expect(session.error).toBeUndefined();
  });
});
