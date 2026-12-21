import { beforeEach, describe, expect, test, vi } from 'vitest';

import { loadChunk } from '$lib/services/app/dependencies';
import { exportCanvasAsFormat } from '$lib/services/utils/media/image/encode';

import { createQRCode } from './qr-code';

vi.mock('$lib/services/app/dependencies', () => ({ loadChunk: vi.fn() }));
vi.mock('$lib/services/utils/media/image/encode', () => ({ exportCanvasAsFormat: vi.fn() }));

const toCanvas = vi.fn();
const toString = vi.fn();
/** @type {import('vitest').MockInstance} */
let error;

describe('createQRCode()', () => {
  beforeEach(() => {
    vi.mocked(loadChunk).mockResolvedValue({ toCanvas, toString });
    vi.stubGlobal('OffscreenCanvas', vi.fn());
    error = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  test('generates an SVG image', async () => {
    toString.mockResolvedValue('<svg></svg>');

    const { file } = await createQRCode({ text: 'https://example.com', format: 'svg' });

    expect(file?.name).toMatch(/^qr-code-\d{8}-\d{6}\.svg$/);
    expect(file?.type).toBe('image/svg+xml');
    expect(await file?.text()).toBe('<svg></svg>');
    expect(loadChunk).toHaveBeenCalledWith('qrcode');
    expect(toString).toHaveBeenCalledWith(
      'https://example.com',
      expect.objectContaining({ type: 'svg', width: 1024, margin: 4 }),
    );
  });

  test.each(/** @type {const} */ (['png', 'webp']))('generates a %s image', async (format) => {
    toCanvas.mockResolvedValue(undefined);
    vi.mocked(exportCanvasAsFormat).mockResolvedValue(
      new Blob([format], { type: `image/${format}` }),
    );

    const { file } = await createQRCode({ text: 'Hello', format });

    expect(file?.name).toMatch(new RegExp(`^qr-code-\\d{8}-\\d{6}\\.${format}$`));
    expect(file?.type).toBe(`image/${format}`);
    expect(await file?.text()).toBe(format);
    expect(toCanvas).toHaveBeenCalledWith(
      expect.any(OffscreenCanvas),
      'Hello',
      expect.objectContaining({ width: 1024 }),
    );
    expect(exportCanvasAsFormat).toHaveBeenCalledWith(expect.any(OffscreenCanvas), {
      format,
      lossless: true,
    });
  });

  test('tells that the text is too long', async () => {
    // Make sure the message of the library is still the same
    const { toString: actualToString } = await vi.importActual('qrcode');

    vi.mocked(loadChunk).mockResolvedValue({ toString: actualToString });

    expect(await createQRCode({ text: 'x'.repeat(5000), format: 'svg' })).toEqual({
      error: 'too_long',
    });
    expect(error).not.toHaveBeenCalled();
  });

  test('tells that the image couldn’t be generated', async () => {
    vi.mocked(loadChunk).mockRejectedValueOnce(new Error('Failed to load the qrcode chunk.'));
    expect(await createQRCode({ text: 'Hello', format: 'svg' })).toEqual({ error: 'failed' });

    // The WebP encoder couldn’t be loaded
    vi.mocked(exportCanvasAsFormat).mockRejectedValue(new Error('Failed to encode the image'));
    expect(await createQRCode({ text: 'Hello', format: 'webp' })).toEqual({ error: 'failed' });
    expect(error).toHaveBeenCalledTimes(2);
  });
});
