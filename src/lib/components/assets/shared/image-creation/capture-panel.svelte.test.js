import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { createMockVideoStream } from '$lib/test/capture';

import CapturePanel from './capture-panel.svelte';

const { mediaDevices } = navigator;
const preview = page.getByRole('img', { name: 'Image Preview' });
const takePhotoButton = page.getByRole('button', { name: 'Take Photo' });
const doneButton = page.getByRole('button', { name: 'Done' });

/**
 * Get a pixel of an image.
 * @param {File} file Image.
 * @param {number} x Horizontal position.
 * @returns {Promise<number[]>} Red, green and blue.
 */
const getPixel = async (file, x) => {
  const bitmap = await createImageBitmap(file);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = /** @type {OffscreenCanvasRenderingContext2D} */ (canvas.getContext('2d'));

  context.drawImage(bitmap, 0, 0);

  return [...context.getImageData(x, 10, 1, 1).data].slice(0, 3);
};

/**
 * Mock the cameras on the device.
 * @param {number} count Number of cameras.
 */
const mockCameras = (count) => {
  vi.spyOn(mediaDevices, 'enumerateDevices').mockResolvedValue(
    /** @type {any[]} */ (
      Array.from({ length: count }, (_, i) => ({ kind: 'videoinput', deviceId: `camera-${i}` }))
    ),
  );
};

describe('CapturePanel', () => {
  beforeEach(() => {
    mockCameras(1);
  });

  describe('camera', () => {
    test('takes a photo', async () => {
      const onCreate = vi.fn();
      const { stream, track } = createMockVideoStream();

      vi.spyOn(mediaDevices, 'getUserMedia').mockResolvedValue(stream);
      await render(CapturePanel, { source: 'camera', onCreate });

      await expect.element(page.getByLabelText('Live Camera')).toBeVisible();
      expect(page.getByRole('button', { name: /^Switch/ }).elements()).toHaveLength(0);
      await takePhotoButton.click();
      await expect.element(preview).toBeVisible();
      await expect.element(page.getByRole('group', { name: 'Camera' })).toHaveFocus();
      expect(track.readyState).toBe('live');

      await page.getByRole('button', { name: 'Retake' }).click();
      await expect.element(preview).not.toBeInTheDocument();
      await takePhotoButton.click();
      await doneButton.click();

      const [[file]] = onCreate.mock.calls;

      expect(file.name).toMatch(/^photo-.+\.jpg$/);

      const [red, green] = await getPixel(file, 10);

      expect(red).toBeGreaterThan(200);
      expect(green).toBeLessThan(50);
      // The camera is turned off
      expect(track.readyState).toBe('ended');
    });

    test('takes a photo in WebP format, which is kept for another one', async () => {
      const onCreate = vi.fn();
      const webp = page.getByRole('radio', { name: 'WebP' });

      vi.spyOn(mediaDevices, 'getUserMedia').mockResolvedValue(createMockVideoStream().stream);
      await render(CapturePanel, { source: 'camera', onCreate });
      await expect.element(page.getByRole('radio', { name: 'JPEG' })).toBeChecked();
      await webp.click();
      await takePhotoButton.click();
      await page.getByRole('button', { name: 'Retake' }).click();
      await expect.element(webp).toBeChecked();
      await takePhotoButton.click();
      await doneButton.click();

      const [[file]] = onCreate.mock.calls;

      expect(file.name).toMatch(/^photo-.+\.webp$/);
      expect(file.type).toBe('image/webp');
      expect((await getPixel(file, 10))[0]).toBeGreaterThan(200);
    });

    test('takes a single photo on a double click', async () => {
      const { convertToBlob } = OffscreenCanvas.prototype;

      const encode = vi.spyOn(OffscreenCanvas.prototype, 'convertToBlob').mockImplementation(
        /**
         * Encode after a while.
         * @param {ImageEncodeOptions} [options] Options.
         * @returns {Promise<Blob>} Image.
         * @this {OffscreenCanvas}
         */
        async function convertSlowly(options) {
          await new Promise((resolve) => {
            setTimeout(resolve, 300);
          });

          return convertToBlob.call(this, options);
        },
      );

      vi.spyOn(mediaDevices, 'getUserMedia').mockResolvedValue(createMockVideoStream().stream);
      await render(CapturePanel, { source: 'camera', onCreate: vi.fn() });
      await takePhotoButton.dblClick();
      await expect.element(preview).toBeVisible();
      expect(encode).toHaveBeenCalledOnce();
      encode.mockRestore();
    });

    test('edits the photo', async () => {
      const onCreate = vi.fn();

      vi.spyOn(mediaDevices, 'getUserMedia').mockResolvedValue(createMockVideoStream().stream);
      await render(CapturePanel, { source: 'camera', onCreate });
      await takePhotoButton.click();
      await page.getByRole('button', { name: 'Edit Image' }).click();

      const dialog = page.getByRole('dialog', { name: /^Edit .*photo-/ });
      const width = dialog.getByRole('textbox', { name: 'Width' });

      // The changes canceled don’t come back
      await expect.element(width).toHaveValue('320');
      await width.fill('200');
      await dialog.getByRole('textbox', { name: 'Height' }).click();
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect.element(dialog).not.toBeInTheDocument();
      await page.getByRole('button', { name: 'Edit Image' }).click();

      await expect.element(width).toHaveValue('320');
      await width.fill('160');
      await dialog.getByRole('textbox', { name: 'Height' }).click();
      await dialog.getByRole('button', { name: 'Save' }).click();
      await expect.element(dialog).not.toBeInTheDocument();
      await expect
        .poll(() => /** @type {HTMLImageElement} */ (preview.element()).naturalWidth)
        .toBe(160);
      await doneButton.click();

      const bitmap = await createImageBitmap(onCreate.mock.calls[0][0]);

      expect([bitmap.width, bitmap.height]).toEqual([160, 240]);
    }, 30000);

    test('switches between the front and back cameras', async () => {
      const back = createMockVideoStream({ settings: { facingMode: 'environment' } });
      const front = createMockVideoStream({ settings: { facingMode: 'user' } });

      const getUserMedia = vi
        .spyOn(mediaDevices, 'getUserMedia')
        .mockResolvedValueOnce(back.stream)
        .mockResolvedValueOnce(front.stream);

      mockCameras(2);
      await render(CapturePanel, { source: 'camera', onCreate: vi.fn() });
      await page.getByRole('button', { name: 'Switch to Front Camera' }).click();
      await expect
        .element(page.getByRole('button', { name: 'Switch to Back Camera' }))
        .toBeVisible();
      await expect.element(takePhotoButton).toBeEnabled();
      expect(back.track.readyState).toBe('ended');
      expect(getUserMedia).toHaveBeenCalledTimes(2);
    });

    test('offers to switch between the cameras of a computer', async () => {
      vi.spyOn(mediaDevices, 'getUserMedia').mockResolvedValue(createMockVideoStream().stream);
      mockCameras(2);
      await render(CapturePanel, { source: 'camera', onCreate: vi.fn() });
      await expect.element(page.getByRole('button', { name: 'Switch Camera' })).toBeVisible();
    });

    test('tells why the camera can’t be used, and tries again', async () => {
      const { promise, reject } = /** @type {PromiseWithResolvers<any>} */ (
        Promise.withResolvers()
      );

      vi.spyOn(mediaDevices, 'getUserMedia')
        .mockReturnValueOnce(promise)
        .mockResolvedValueOnce(createMockVideoStream().stream);
      await render(CapturePanel, { source: 'camera', onCreate: vi.fn() });
      await expect.element(page.getByRole('status')).toMatchTextContent(/Allow the CMS/);
      expect(page.getByRole('button').elements()).toHaveLength(0);

      reject(new DOMException('', 'NotAllowedError'));
      await expect
        .element(page.getByRole('alert'))
        .toMatchTextContent(/isn’t allowed to use your camera/);
      await page.getByRole('button', { name: 'Try Again' }).click();
      await expect.element(takePhotoButton).toBeEnabled();
    });

    test('turns the camera off once the panel is gone', async () => {
      const { stream, track } = createMockVideoStream();

      vi.spyOn(mediaDevices, 'getUserMedia').mockResolvedValue(stream);

      const { unmount } = await render(CapturePanel, { source: 'camera', onCreate: vi.fn() });

      await expect.element(takePhotoButton).toBeEnabled();
      await unmount();
      expect(track.readyState).toBe('ended');
    });
  });

  describe('screen', () => {
    test('takes a screenshot once the user has picked what to capture', async () => {
      const onCreate = vi.fn();
      const { stream, track } = createMockVideoStream();

      const getDisplayMedia = vi
        .spyOn(mediaDevices, 'getDisplayMedia')
        .mockRejectedValueOnce(new DOMException('', 'NotAllowedError'))
        .mockResolvedValueOnce(stream);

      await render(CapturePanel, { source: 'screen', onCreate });
      await expect.element(page.getByRole('status')).toMatchTextContent(/Select a screen/);
      expect(getDisplayMedia).not.toHaveBeenCalled();

      // The picker is dismissed at first
      await page.getByRole('button', { name: 'Select' }).click();
      await expect.poll(() => getDisplayMedia.mock.calls.length).toBe(1);
      expect(page.getByRole('alert').elements()).toHaveLength(0);

      await page.getByRole('button', { name: 'Select' }).click();
      await page.getByRole('button', { name: 'Take Screenshot' }).click();
      await doneButton.click();
      expect(onCreate.mock.calls[0][0].name).toMatch(/^screenshot-.+\.png$/);
      expect(track.readyState).toBe('ended');
    });

    test('takes a screenshot in WebP format', async () => {
      const onCreate = vi.fn();

      vi.spyOn(mediaDevices, 'getDisplayMedia').mockResolvedValue(createMockVideoStream().stream);
      await render(CapturePanel, { source: 'screen', onCreate });
      await page.getByRole('button', { name: 'Select' }).click();
      await expect.element(page.getByRole('radio', { name: 'PNG' })).toBeChecked();
      await page.getByRole('radio', { name: 'WebP' }).click();
      await page.getByRole('button', { name: 'Take Screenshot' }).click();
      await doneButton.click();
      expect(onCreate.mock.calls[0][0].name).toMatch(/^screenshot-.+\.webp$/);
      expect(onCreate.mock.calls[0][0].type).toBe('image/webp');
    });

    test('stops capturing if the user has left before picking something', async () => {
      const { stream, track } = createMockVideoStream();

      const { promise, resolve } = /** @type {PromiseWithResolvers<any>} */ (
        Promise.withResolvers()
      );

      const getDisplayMedia = vi
        .spyOn(mediaDevices, 'getDisplayMedia')
        .mockReturnValueOnce(promise);

      const { unmount } = await render(CapturePanel, { source: 'screen', onCreate: vi.fn() });

      await page.getByRole('button', { name: 'Select' }).click();
      await vi.waitFor(() => expect(getDisplayMedia).toHaveBeenCalled());
      await unmount();
      resolve(stream);
      await expect.poll(() => track.readyState).toBe('ended');
    });

    test('lets the user select again after an error', async () => {
      vi.spyOn(mediaDevices, 'getDisplayMedia').mockRejectedValue(
        new DOMException('', 'NotReadableError'),
      );
      await render(CapturePanel, { source: 'screen', onCreate: vi.fn() });
      await page.getByRole('button', { name: 'Select' }).click();
      await expect
        .element(page.getByRole('alert'))
        .toMatchTextContent(/couldn’t be captured\. Please select another one/);
      await expect.element(page.getByRole('button', { name: 'Select' })).toBeVisible();
    });
  });
});
