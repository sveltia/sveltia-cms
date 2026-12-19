// @vitest-environment happy-dom

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { prepareImage } from '$lib/services/integrations/ai/image-analysis';

import {
  AttachmentBudget,
  createAttachment,
  getAttachmentContent,
  getPastedFiles,
  MAX_TEXT_FILE_SIZE,
  MAX_TEXT_LENGTH,
} from './attachments';

vi.mock('$lib/services/integrations/ai/image-analysis', () => ({ prepareImage: vi.fn() }));

const image = { type: 'image/webp', data: 'AAAA' };

describe('createAttachment()', () => {
  beforeEach(() => {
    vi.mocked(prepareImage).mockResolvedValue({ ...image, width: 1, height: 1 });
  });

  test.each([
    ['a.png', 'image/png'],
    ['a.HEIC', ''],
    ['a.svg', ''],
  ])('converts an image: %s', async (name, type) => {
    const file = new File(['x'], name, { type });

    expect(await createAttachment(file)).toEqual({
      attachment: { id: expect.any(String), name, image },
    });
    expect(prepareImage).toHaveBeenCalledExactlyOnceWith(file, { maxSize: 1568 });
  });

  test('refuses an image that can’t be decoded', async () => {
    vi.mocked(prepareImage).mockRejectedValue(new Error('Broken'));
    expect(await createAttachment(new File(['x'], 'a.png', { type: 'image/png' }))).toEqual({
      problem: 'unsupported',
    });
  });

  test('reads a text file, whatever its type, and cuts a long one short', async () => {
    expect(await createAttachment(new File(['日本語'], 'notes.unknown'))).toEqual({
      attachment: { id: expect.any(String), name: 'notes.unknown', text: '日本語' },
    });
    expect(
      await createAttachment(new File(['a'.repeat(MAX_TEXT_LENGTH + 1)], 'a.txt')),
    ).toMatchObject({ attachment: { text: `${'a'.repeat(MAX_TEXT_LENGTH)}… [truncated]` } });
  });

  test('reads a text file in UTF-16', async () => {
    expect(
      await createAttachment(new File([new Uint8Array([0xff, 0xfe, 0x42, 0x30])], 'a.txt')),
    ).toMatchObject({ attachment: { text: 'あ' } });
    expect(
      await createAttachment(new File([new Uint8Array([0xfe, 0xff, 0x30, 0x42])], 'a.txt')),
    ).toMatchObject({ attachment: { text: 'あ' } });
  });

  test('refuses a binary or very large file', async () => {
    expect(await createAttachment(new File([new Uint8Array([0x82, 0xa0])], 'a.bin'))).toEqual({
      problem: 'unsupported',
    });
    expect(await createAttachment(new File(['a\0b'], 'a.bin'))).toEqual({ problem: 'unsupported' });
    expect(
      await createAttachment(new File([new Uint8Array(MAX_TEXT_FILE_SIZE + 1)], 'a.txt')),
    ).toEqual({ problem: 'too_large' });
  });
});

describe('getPastedFiles()', () => {
  const file = new File(['x'], 'a.png', { type: 'image/png' });

  /**
   * Get the files from clipboard data.
   * @param {Record<string, string>} data Text by type.
   * @param {File[]} [files] Files.
   * @returns {File[]} Files.
   */
  const getFiles = (data, files = [file]) => {
    const getData = vi.fn((type) => data[type] ?? '');

    return getPastedFiles(/** @type {any} */ ({ files, getData }));
  };

  test('takes files, whose name or address can come along', () => {
    expect(getFiles({})).toEqual([file]);
    expect(getFiles({ 'text/plain': 'a.png' })).toEqual([file]);
    expect(getFiles({ 'text/html': '<img src="a.png">' })).toEqual([file]);
    expect(
      getFiles({ 'text/html': '<img src="a.png">', 'text/plain': 'https://example.com/a.png' }),
    ).toEqual([file]);
  });

  test('leaves text that comes with an image of it', () => {
    expect(getFiles({ 'text/html': '<p>Cell</p>', 'text/plain': 'Cell' })).toEqual([]);
    expect(getFiles({ 'text/plain': 'Text' }, [])).toEqual([]);
    expect(getPastedFiles(null)).toEqual([]);
  });
});

describe('getAttachmentContent()', () => {
  test('gets the images and text within the budget', () => {
    const budget = new AttachmentBudget({ vision: true });

    budget.images = 1;
    budget.textLength = 5;

    expect(
      getAttachmentContent(
        [
          { id: '1', name: 'a.png', image },
          { id: '2', name: 'b.png', image },
          { id: '3', name: 'a "b".txt', text: 'Hello' },
          { id: '4', name: 'c.txt', text: 'x' },
          { id: '5', name: 'empty.txt', text: '' },
        ],
        budget,
      ),
    ).toEqual({
      images: [image],
      text: [
        '[Attached image "a.png"]',
        '[Attached image "b.png", which is not included]',
        '<attachment name="a \\"b\\".txt">\nHello\n</attachment>',
        '[Attached file "c.txt", which is not included]',
        '<attachment name="empty.txt">\n\n</attachment>',
      ].join('\n\n'),
    });
  });

  test('sends no image to a model that doesn’t accept any', () => {
    const budget = new AttachmentBudget({ vision: false });

    expect(getAttachmentContent([{ id: '1', name: 'a.png', image }], budget).images).toEqual([]);
  });
});
