// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { loadChunk } from '$lib/services/app/dependencies';

import { createQRCode } from './qr-code';

vi.mock('$lib/services/app/dependencies', () => ({ loadChunk: vi.fn() }));

const toCanvas = vi.fn();
const toString = vi.fn();
/** @type {import('vitest').MockInstance} */
let error;

describe('createQRCode()', () => {
  beforeEach(() => {
    vi.mocked(loadChunk).mockResolvedValue({ toCanvas, toString });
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

  test('generates a PNG image', async () => {
    toCanvas.mockResolvedValue(undefined);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      callback(new Blob(['png'], { type: 'image/png' }));
    });

    const { file } = await createQRCode({ text: 'Hello', format: 'png' });

    expect(file?.name).toMatch(/^qr-code-\d{8}-\d{6}\.png$/);
    expect(file?.type).toBe('image/png');
    expect(await file?.text()).toBe('png');
    expect(toCanvas).toHaveBeenCalledWith(
      expect.any(HTMLCanvasElement),
      'Hello',
      expect.objectContaining({ width: 1024 }),
    );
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

    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      callback(null);
    });
    expect(await createQRCode({ text: 'Hello', format: 'png' })).toEqual({ error: 'failed' });
    expect(error).toHaveBeenCalledTimes(2);
  });
});
