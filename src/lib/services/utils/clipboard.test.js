import { afterEach, describe, expect, test, vi } from 'vitest';

import {
  canCopyFileData,
  canCopyFileDataByName,
  copyFileData,
} from '$lib/services/utils/clipboard';
import { transformImage } from '$lib/services/utils/media/image/transform';

vi.mock('$lib/services/utils/media/image/transform', () => ({
  transformImage: vi.fn(),
}));

const writeText = vi.fn();
const write = vi.fn();

/**
 * Item holding the data to be written, which is exposed to be checked.
 */
class MockClipboardItem {
  /**
   * Create an item.
   * @param {Record<string, Blob>} data Data by type.
   */
  constructor(data) {
    this.data = data;
  }
}

/**
 * Stub the clipboard API, which Node doesn’t have.
 * @param {object} [methods] Methods to expose. Defaults to both.
 */
const stubClipboard = (methods = { writeText, write }) => {
  vi.stubGlobal('navigator', { clipboard: methods });
  vi.stubGlobal('ClipboardItem', MockClipboardItem);
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('canCopyFileData()', () => {
  test('allows plaintext whatever the clipboard supports', () => {
    stubClipboard({ writeText });

    expect(canCopyFileData('text/plain')).toBe(true);
    expect(canCopyFileData('image/svg+xml')).toBe(true);
  });

  test('allows an image only when the clipboard can take one', () => {
    stubClipboard({ writeText });
    expect(canCopyFileData('image/jpeg')).toBe(false);

    stubClipboard();
    expect(canCopyFileData('image/jpeg')).toBe(true);
    expect(canCopyFileData('image/png')).toBe(true);
  });

  test('refuses any other file', () => {
    stubClipboard();

    expect(canCopyFileData('application/zip')).toBe(false);
    expect(canCopyFileData('application/pdf')).toBe(false);
  });
});

describe('canCopyFileDataByName()', () => {
  test('goes by the type of the file name', () => {
    stubClipboard();

    expect(canCopyFileDataByName('notes.md')).toBe(true);
    expect(canCopyFileDataByName('data.json')).toBe(true);
    expect(canCopyFileDataByName('photo.jpg')).toBe(true);
    expect(canCopyFileDataByName('icon.svg')).toBe(true);
    // An image the clipboard can’t take, or a binary file
    expect(canCopyFileDataByName('photo.heic')).toBe(false);
    expect(canCopyFileDataByName('scan.tiff')).toBe(false);
    expect(canCopyFileDataByName('archive.zip')).toBe(false);
    // No extension to go by
    expect(canCopyFileDataByName('README')).toBe(false);
  });

  test('takes a file known to be an image as copyable when its name has no extension', () => {
    stubClipboard();

    expect(canCopyFileDataByName('photo', { isImage: true })).toBe(true);
    // The extension still decides when there is one
    expect(canCopyFileDataByName('photo.heic', { isImage: true })).toBe(false);
  });
});

describe('copyFileData()', () => {
  test('copies plaintext as text', async () => {
    stubClipboard();

    await copyFileData(new Blob(['hello'], { type: 'text/plain' }));

    expect(writeText).toHaveBeenCalledWith('hello');
    expect(write).not.toHaveBeenCalled();
  });

  test('copies a PNG as is', async () => {
    stubClipboard();

    const blob = new Blob([], { type: 'image/png' });

    await copyFileData(blob);

    expect(transformImage).not.toHaveBeenCalled();
    expect(write).toHaveBeenCalledOnce();
    expect(write.mock.calls[0][0][0].data).toEqual({ 'image/png': blob });
  });

  test('converts another image to PNG', async () => {
    stubClipboard();

    const blob = new Blob([], { type: 'image/jpeg' });
    const png = new Blob([], { type: 'image/png' });

    vi.mocked(transformImage).mockResolvedValue(png);

    await copyFileData(blob);

    expect(transformImage).toHaveBeenCalledWith(blob);
    // Passed as a promise, so the clipboard is written before the conversion is done
    await expect(write.mock.calls[0][0][0].data['image/png']).resolves.toBe(png);
  });

  test('handles a failed conversion itself, in case the write has failed first', async () => {
    stubClipboard();
    write.mockRejectedValueOnce(new DOMException('Document is not focused', 'NotAllowedError'));

    // A mock function handles the promises it returns to record their results, so an unhandled
    // rejection can’t be observed; whether the conversion gets a handler of its own is checked
    const conversion = Promise.reject(new Error('Failed to decode image'));
    const catchSpy = vi.spyOn(conversion, 'catch');

    vi.mocked(transformImage).mockReturnValue(conversion);

    await expect(copyFileData(new Blob([], { type: 'image/jpeg' }))).rejects.toThrow(
      'Document is not focused',
    );
    expect(catchSpy).toHaveBeenCalledOnce();
    // The write is still given the conversion itself, so a conversion failure fails the write
    expect(write.mock.calls[0][0][0].data['image/png']).toBe(conversion);
  });

  test('throws for any other file', async () => {
    stubClipboard();

    await expect(copyFileData(new Blob([], { type: 'application/zip' }))).rejects.toThrow(
      'Unsupported type',
    );
    expect(writeText).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });
});
