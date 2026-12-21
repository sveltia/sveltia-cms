// @vitest-environment happy-dom
/* eslint-disable max-classes-per-file -- stubs of browser APIs */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { isAnimatedImage } from '$lib/services/utils/media/image/animation';
import { exportCanvasAsFormat } from '$lib/services/utils/media/image/encode';
import { sniffRasterImageFormat } from '$lib/services/utils/media/image/sniff';

import { loadEditableImage, renderEditedImage } from './file';

vi.mock('$lib/services/utils/media/image/animation', () => ({ isAnimatedImage: vi.fn() }));
vi.mock('$lib/services/utils/media/image/encode', () => ({ exportCanvasAsFormat: vi.fn() }));
vi.mock('$lib/services/utils/media/image/sniff', () => ({ sniffRasterImageFormat: vi.fn() }));

const blob = new Blob(['image']);
const decode = vi.fn();

const context = {
  translate: vi.fn(),
  scale: vi.fn(),
  transform: vi.fn(),
  drawImage: vi.fn(),
};

beforeEach(() => {
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:image');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.mocked(isAnimatedImage).mockResolvedValue(false);
  vi.mocked(sniffRasterImageFormat).mockResolvedValue('jpeg');
  decode.mockResolvedValue(undefined);

  vi.stubGlobal(
    'Image',
    /**
     *
     */
    class {
      naturalWidth = 400;

      naturalHeight = 200;

      decode = decode;
    },
  );

  vi.stubGlobal(
    'OffscreenCanvas',
    /**
     *
     */
    class {
      /**
       * Create a canvas.
       * @param {number} width Width.
       * @param {number} height Height.
       */
      constructor(width, height) {
        this.width = width;
        this.height = height;
      }

      /**
       *
       */
      /**
       * Get the context.
       * @returns {typeof context} Context.
       */
      getContext = () => context;
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('loadEditableImage()', () => {
  test('loads an image', async () => {
    const image = await loadEditableImage(blob);

    expect(image).toMatchObject({ url: 'blob:image', format: 'jpeg', width: 400, height: 200 });
    expect(image.element.src).toBe('blob:image');
  });

  test('rejects an image that can’t be edited', async () => {
    vi.mocked(sniffRasterImageFormat).mockResolvedValueOnce(undefined);
    await expect(loadEditableImage(blob)).rejects.toThrow('Unsupported image');

    vi.mocked(sniffRasterImageFormat).mockResolvedValueOnce('heic');
    await expect(loadEditableImage(blob)).rejects.toThrow('Unsupported image');

    vi.mocked(isAnimatedImage).mockResolvedValueOnce(true);
    await expect(loadEditableImage(blob)).rejects.toThrow('Unsupported image');

    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  test('releases a corrupt image', async () => {
    decode.mockRejectedValueOnce(new Error('corrupt'));

    await expect(loadEditableImage(blob)).rejects.toThrow('corrupt');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:image');
  });
});

describe('renderEditedImage()', () => {
  const region = { x: 10, y: 20, width: 100, height: 50, angle: 90 };
  const size = { width: 50, height: 25 };

  test('draws the region in the same format', async () => {
    const image = await loadEditableImage(blob);

    vi.mocked(exportCanvasAsFormat).mockResolvedValue(new Blob(['new'], { type: 'image/jpeg' }));

    const file = await renderEditedImage({ image, region, size, name: 'photo.jpg' });

    expect(file.name).toBe('photo.jpg');
    expect(file.type).toBe('image/jpeg');
    expect(await file.text()).toBe('new');

    expect(vi.mocked(exportCanvasAsFormat).mock.calls[0][0]).toMatchObject(size);
    expect(vi.mocked(exportCanvasAsFormat).mock.calls[0][1]).toMatchObject({ format: 'jpeg' });
    expect(context.translate.mock.calls).toEqual([
      [25, 12.5],
      [-10, -20],
    ]);
    expect(context.scale).toHaveBeenCalledWith(0.5, 0.5);
    expect(context.transform).toHaveBeenCalledWith(0, 1, -1, 0, 0, 0);
    expect(context.drawImage).toHaveBeenCalledWith(image.element, -200, -100, 400, 200);
  });

  test('fails if the format can’t be encoded', async () => {
    vi.mocked(sniffRasterImageFormat).mockResolvedValue('webp');
    vi.mocked(exportCanvasAsFormat).mockRejectedValue(
      new Error('Failed to encode the image as webp'),
    );

    const image = await loadEditableImage(blob);

    await expect(renderEditedImage({ image, region, size, name: 'photo.webp' })).rejects.toThrow(
      'Failed to encode the image as webp',
    );
  });
});
