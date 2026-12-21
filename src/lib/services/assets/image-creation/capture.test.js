import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { env } from '$lib/services/user/env.svelte';
import { exportCanvasAsFormat } from '$lib/services/utils/media/image/encode';

import {
  captureFrame,
  getCameraIds,
  getCaptureError,
  getNextCameraConstraints,
  requestCamera,
  requestScreen,
} from './capture';

vi.mock('$lib/services/utils/media/image/encode', () => ({ exportCanvasAsFormat: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('getCaptureError()', () => {
  test.each([
    ['NotAllowedError', 'camera', 'denied'],
    ['NotFoundError', 'camera', 'not_found'],
    ['OverconstrainedError', 'camera', 'not_found'],
    ['NotReadableError', 'camera', 'in_use'],
    ['AbortError', 'camera', 'failed'],
    ['NotReadableError', 'screen', 'in_use'],
  ])('tells the reason for %s from the %s', (name, source, error) => {
    expect(getCaptureError(new DOMException('', name), /** @type {any} */ (source))).toBe(error);
  });

  test('tells a dismissed screen picker from a missing permission', () => {
    expect(
      getCaptureError(new DOMException('Permission denied', 'NotAllowedError'), 'screen'),
    ).toBeUndefined();
    expect(
      getCaptureError(new DOMException('Permission denied by system', 'NotAllowedError'), 'screen'),
    ).toBe('denied');
    expect(
      getCaptureError(
        new DOMException(
          'Access to the feature "display-capture" is disallowed by permissions policy.',
          'NotAllowedError',
        ),
        'screen',
      ),
    ).toBe('denied');
  });
});

describe('requestCamera()', () => {
  afterEach(() => {
    env.hasMouse = true;
  });

  test('asks for the highest resolution, in landscape on a computer', async () => {
    const getUserMedia = vi.fn().mockResolvedValue('stream');

    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    expect(await requestCamera({ facingMode: 'user' })).toBe('stream');
    expect(getUserMedia).toHaveBeenLastCalledWith({
      video: {
        width: { ideal: 3840 },
        height: { ideal: 2160 },
        aspectRatio: { ideal: 16 / 9 },
        facingMode: 'user',
      },
    });

    // A phone can be held either way
    env.hasMouse = false;
    await requestCamera({ facingMode: 'user' });
    expect(getUserMedia).toHaveBeenLastCalledWith({
      video: { width: { ideal: 3840 }, height: { ideal: 2160 }, facingMode: 'user' },
    });
  });
});

describe('requestScreen()', () => {
  test('keeps the focus on the CMS if the browser allows', async () => {
    const getDisplayMedia = vi.fn().mockResolvedValue('stream');
    const setFocusBehavior = vi.fn();

    vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia } });
    expect(await requestScreen()).toBe('stream');
    expect(getDisplayMedia.mock.calls[0][0]).toEqual({
      video: true,
      audio: false,
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'exclude',
    });

    vi.stubGlobal(
      'CaptureController',
      vi.fn(
        /**
         * Mock the constructor.
         * @this {any}
         */
        function mockController() {
          this.setFocusBehavior = setFocusBehavior;
        },
      ),
    );
    await requestScreen();
    expect(setFocusBehavior).toHaveBeenCalledWith('no-focus-change');
    expect(getDisplayMedia.mock.calls[1][0].controller).toBeDefined();
  });
});

describe('getCameraIds()', () => {
  test('lists the cameras only', async () => {
    vi.stubGlobal('navigator', {
      mediaDevices: {
        enumerateDevices: vi.fn().mockResolvedValue([
          { kind: 'audioinput', deviceId: 'mic' },
          { kind: 'videoinput', deviceId: 'a' },
          { kind: 'videoinput', deviceId: 'b' },
        ]),
      },
    });
    expect(await getCameraIds()).toEqual(['a', 'b']);
  });
});

describe('getNextCameraConstraints()', () => {
  test('switches to the other side of a phone', () => {
    expect(getNextCameraConstraints({ facingMode: 'user' }, ['a', 'b', 'c'])).toEqual({
      facingMode: { ideal: 'environment' },
    });
    expect(getNextCameraConstraints({ facingMode: 'environment' }, ['a', 'b', 'c'])).toEqual({
      facingMode: { ideal: 'user' },
    });
  });

  test('switches to the next camera on a computer', () => {
    expect(getNextCameraConstraints({ deviceId: 'a' }, ['a', 'b'])).toEqual({
      deviceId: { exact: 'b' },
    });
    expect(getNextCameraConstraints({ deviceId: 'b' }, ['a', 'b'])).toEqual({
      deviceId: { exact: 'a' },
    });
  });
});

describe('captureFrame()', () => {
  const drawImage = vi.fn();
  const video = /** @type {any} */ ({ videoWidth: 640, videoHeight: 480 });

  beforeEach(() => {
    vi.stubGlobal(
      'OffscreenCanvas',
      vi.fn(
        /**
         * Mock the constructor.
         * @this {any}
         */
        function mockCanvas() {
          this.getContext = vi.fn(() => ({ drawImage }));
        },
      ),
    );
  });

  test.each(
    /** @type {const} */ ([
      ['camera', 'jpeg', { quality: 92 }, /^photo-\d{8}-\d{6}\.jpg$/],
      ['camera', 'webp', { quality: 92 }, /^photo-\d{8}-\d{6}\.webp$/],
      ['screen', 'png', { lossless: true }, /^screenshot-\d{8}-\d{6}\.png$/],
      ['screen', 'webp', { lossless: true }, /^screenshot-\d{8}-\d{6}\.webp$/],
    ]),
  )('saves a frame from the %s as %s', async (source, format, encoding, name) => {
    vi.mocked(exportCanvasAsFormat).mockResolvedValue(
      new Blob(['image'], { type: `image/${format}` }),
    );

    const file = await captureFrame(video, source, format);

    expect(drawImage).toHaveBeenCalledWith(video, 0, 0, 640, 480);
    expect(vi.mocked(exportCanvasAsFormat).mock.calls[0][1]).toEqual({ format, ...encoding });
    expect(file.name).toMatch(name);
    expect(file.type).toBe(`image/${format}`);
  });

  test.each(
    /** @type {const} */ ([
      ['camera', 'jpeg', { quality: 92 }, /^photo-.+\.jpg$/],
      ['screen', 'png', { lossless: true }, /^screenshot-.+\.png$/],
    ]),
  )('keeps a frame from the %s as %s if WebP can’t be encoded', async (...args) => {
    const [source, format, encoding, name] = args;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    vi.mocked(exportCanvasAsFormat)
      .mockRejectedValueOnce(new Error('Failed to encode the image as webp'))
      .mockResolvedValueOnce(new Blob(['image'], { type: `image/${format}` }));

    const file = await captureFrame(video, source, 'webp');

    expect(vi.mocked(exportCanvasAsFormat).mock.calls.map(([, options]) => options)).toEqual([
      { format: 'webp', ...encoding },
      { format, ...encoding },
    ]);
    expect(file.name).toMatch(name);
    expect(file.type).toBe(`image/${format}`);
    expect(error).toHaveBeenCalledOnce();
  });

  test('fails if the default format can’t be encoded', async () => {
    vi.mocked(exportCanvasAsFormat).mockRejectedValueOnce(new Error('broken'));
    await expect(captureFrame(video, 'camera', 'jpeg')).rejects.toThrow('broken');
    expect(exportCanvasAsFormat).toHaveBeenCalledOnce();
  });
});
