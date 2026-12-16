// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import {
  getDroppedImages,
  getPastedImages,
  hasDroppedImages,
  hasPastedImages,
} from '$lib/services/contents/fields/rich-text/images';

vi.mock('@sveltia/utils/datetime', () => ({
  getDateTimeParts: vi.fn(() => ({
    year: '2026',
    month: '09',
    day: '12',
    hour: '10',
    minute: '30',
    second: '00',
  })),
}));

/**
 * Build a fake `DataTransferItem`.
 * @param {object} args Arguments.
 * @param {'file' | 'string'} args.kind Item kind.
 * @param {string} args.type MIME type.
 * @param {File | null} [args.file] File returned by `getAsFile()`.
 * @param {string} [args.string] String passed to the `getAsString()` callback.
 * @returns {DataTransferItem} Item.
 */
const createItem = ({ kind, type, file = null, string = '' }) =>
  /** @type {any} */ ({
    kind,
    type,
    /**
     * Get the file.
     * @returns {File | null} File.
     */
    getAsFile: () => file,
    /**
     * Pass the string to the callback.
     * @param {(str: string) => void} callback Callback.
     */
    getAsString: (callback) => {
      callback(string);
    },
  });

/**
 * Build a fake `paste` event.
 * @param {object} args Arguments.
 * @param {DataTransferItem[]} [args.items] Clipboard items.
 * @param {File[]} [args.files] Clipboard files.
 * @param {boolean} [args.withClipboardData] Whether to attach `clipboardData` at all.
 * @returns {ClipboardEvent & { clipboardData: any }} Event.
 */
const createPasteEvent = ({ items = [], files = [], withClipboardData = true } = {}) => {
  const itemList = /** @type {any} */ ([...items]);

  itemList.clear = vi.fn();

  return /** @type {any} */ ({
    clipboardData: withClipboardData ? { items: itemList, files } : null,
    stopPropagation: vi.fn(),
  });
};

/**
 * Build a fake `drop` event.
 * @param {object} args Arguments.
 * @param {File[]} [args.files] Dropped files.
 * @param {string} [args.html] HTML data.
 * @param {boolean} [args.withDataTransfer] Whether to attach `dataTransfer` at all.
 * @returns {DragEvent} Event.
 */
const createDropEvent = ({ files = [], html = '', withDataTransfer = true } = {}) =>
  /** @type {any} */ ({
    dataTransfer: withDataTransfer
      ? {
          files,
          /**
           * Get the data of the given type.
           * @param {string} type MIME type.
           * @returns {string} Data.
           */
          getData: (type) => (type === 'text/html' ? html : ''),
        }
      : null,
  });

const png = new File(['png'], 'photo.png', { type: 'image/png' });
const jpeg = new File(['jpeg'], 'photo.jpg', { type: 'image/jpeg' });
const text = new File(['text'], 'notes.txt', { type: 'text/plain' });

describe('getPastedImages()', () => {
  test('returns nothing without clipboard data', async () => {
    expect(await getPastedImages(createPasteEvent({ withClipboardData: false }))).toEqual([]);
  });

  test('returns nothing when no image is pasted', async () => {
    const event = createPasteEvent({
      items: [createItem({ kind: 'string', type: 'text/plain', string: 'hello' })],
      files: [text],
    });

    expect(await getPastedImages(event)).toEqual([]);
    expect(event.stopPropagation).not.toHaveBeenCalled();
  });

  test('returns local image files as they are', async () => {
    const event = createPasteEvent({
      items: [
        createItem({ kind: 'file', type: 'image/png', file: png }),
        createItem({ kind: 'file', type: 'image/jpeg', file: jpeg }),
        createItem({ kind: 'file', type: 'text/plain', file: text }),
      ],
      files: [png, jpeg, text],
    });

    const images = await getPastedImages(event);

    expect(images).toEqual([
      { file: png, alt: undefined },
      { file: jpeg, alt: undefined },
    ]);
    expect(event.stopPropagation).not.toHaveBeenCalled();
  });

  test('renames generically named local files after the date, numbering multiple ones', async () => {
    const generic1 = new File(['1'], 'image.png', { type: 'image/png' });
    const generic2 = new File(['2'], 'image.png', { type: 'image/png' });
    const single = await getPastedImages(createPasteEvent({ files: [generic1] }));

    expect(single.map(({ file }) => file?.name)).toEqual(['20260912-103000.png']);

    const multiple = await getPastedImages(createPasteEvent({ files: [generic1, png, generic2] }));

    expect(multiple.map(({ file }) => file?.name)).toEqual([
      '20260912-103000-1.png',
      'photo.png',
      '20260912-103000-3.png',
    ]);
  });

  test('scrapes the name and alt text of a remote image from the HTML and stops the event', async () => {
    const file = new File(['png'], 'image.png', { type: 'image/png' });

    const event = createPasteEvent({
      items: [
        createItem({ kind: 'file', type: 'image/png', file }),
        createItem({
          kind: 'string',
          type: 'text/html',
          string: '<img src="https://example.com/images/cat.jpg?size=large" alt="A cat">',
        }),
      ],
    });

    const images = await getPastedImages(event);

    expect(images).toHaveLength(1);
    // The extension matches the pasted PNG data rather than the remote JPEG image
    expect(images[0].file?.name).toBe('cat.png');
    expect(images[0].file?.type).toBe('image/png');
    expect(images[0].alt).toBe('A cat');
    expect(event.clipboardData.items.clear).toHaveBeenCalled();
    expect(event.stopPropagation).toHaveBeenCalled();
  });

  test.each([
    ['photo.jpg', 'image/jpeg', 'photo.jpg'],
    ['photo.JPEG', 'image/jpeg', 'photo.JPEG'],
    ['my%20photo.jpg', 'image/png', 'my photo.png'],
    ['50%off.webp', 'image/webp', '50%off.webp'],
    ['icon.svg', 'image/png', 'icon.png'],
  ])(
    'names the pasted file after the remote image `%s` of %s as `%s`',
    async (name, type, expected) => {
      const file = new File(['data'], 'image.png', { type });

      const event = createPasteEvent({
        items: [
          createItem({ kind: 'file', type, file }),
          createItem({
            kind: 'string',
            type: 'text/html',
            string: `<img src="https://example.com/images/${name}" alt="">`,
          }),
        ],
      });

      const images = await getPastedImages(event);

      expect(images[0].file?.name).toBe(expected);
      expect(images[0].file?.type).toBe(type);
    },
  );

  test('keeps the original name when the remote image has no recognizable extension', async () => {
    const event = createPasteEvent({
      items: [
        createItem({ kind: 'file', type: 'image/png', file: png }),
        createItem({
          kind: 'string',
          type: 'text/html',
          string: '<img src="https://example.com/images/12345" alt="">',
        }),
      ],
    });

    const images = await getPastedImages(event);

    expect(images[0].file?.name).toBe('photo.png');
    expect(images[0].alt).toBe('');
  });

  test('renames a generically named remote image after the date', async () => {
    const file = new File(['png'], 'image.png', { type: 'image/png' });

    const event = createPasteEvent({
      items: [
        createItem({ kind: 'file', type: 'image/png', file }),
        createItem({
          kind: 'string',
          type: 'text/html',
          string: '<img src="blob:https://example.com/abc" alt="Blob">',
        }),
      ],
    });

    const images = await getPastedImages(event);

    expect(images[0].file?.name).toBe('20260912-103000.png');
    expect(images[0].alt).toBe('Blob');
  });

  test('uses the file alone when the HTML holds no image', async () => {
    const event = createPasteEvent({
      items: [
        createItem({ kind: 'file', type: 'image/png', file: png }),
        createItem({ kind: 'string', type: 'text/html', string: '<p>No image here</p>' }),
      ],
    });

    const images = await getPastedImages(event);

    expect(images).toHaveLength(1);
    expect(images[0].file?.name).toBe('photo.png');
    expect(images[0].alt).toBe('');
  });

  test('returns nothing when the file item can’t be read', async () => {
    const event = createPasteEvent({
      items: [
        createItem({ kind: 'file', type: 'image/png', file: null }),
        createItem({ kind: 'string', type: 'text/html', string: '<img src="x.png">' }),
      ],
    });

    expect(await getPastedImages(event)).toEqual([]);
    expect(event.stopPropagation).not.toHaveBeenCalled();
  });
});

describe('getDroppedImages()', () => {
  /** @type {import('vitest').Mock} */
  let fetchMock;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('returns nothing without a data transfer', async () => {
    expect(await getDroppedImages(createDropEvent({ withDataTransfer: false }))).toEqual([]);
  });

  test('returns local image files as they are', async () => {
    const images = await getDroppedImages(createDropEvent({ files: [png, text, jpeg] }));

    expect(images).toEqual([{ file: png }, { file: jpeg }]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('returns nothing when neither files nor HTML is dropped', async () => {
    expect(await getDroppedImages(createDropEvent())).toEqual([]);
  });

  test('returns nothing when the dropped HTML holds no image', async () => {
    expect(await getDroppedImages(createDropEvent({ html: '<p>Text</p>' }))).toEqual([]);
  });

  test('links a remote image by its URL without downloading it', async () => {
    const images = await getDroppedImages(
      createDropEvent({ html: '<img src="https://example.com/cat.jpg" alt="A cat">' }),
    );

    expect(images).toEqual([{ file: undefined, src: 'https://example.com/cat.jpg', alt: 'A cat' }]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('downloads a data URL image as a file named after the date', async () => {
    const src = 'data:image/webp;base64,AAAA';
    const blob = new Blob(['webp'], { type: 'image/webp' });

    fetchMock.mockResolvedValue({
      /**
       * Get the body as a blob.
       * @returns {Promise<Blob>} Blob.
       */
      blob: () => Promise.resolve(blob),
    });

    const images = await getDroppedImages(createDropEvent({ html: `<img src="${src}" alt="">` }));

    expect(fetchMock).toHaveBeenCalledWith(src);
    expect(images).toHaveLength(1);
    expect(images[0].src).toBe(src);
    expect(images[0].alt).toBe('');
    expect(images[0].file?.name).toBe('20260912-103000.webp');
    expect(images[0].file?.type).toBe('image/webp');
  });

  test('names a downloaded SVG data URL image with the `svg` extension', async () => {
    const src = 'data:image/svg+xml;base64,AAAA';
    const blob = new Blob(['<svg></svg>'], { type: 'image/svg+xml' });

    fetchMock.mockResolvedValue({
      /**
       * Get the body as a blob.
       * @returns {Promise<Blob>} Blob.
       */
      blob: () => Promise.resolve(blob),
    });

    const images = await getDroppedImages(createDropEvent({ html: `<img src="${src}" alt="">` }));

    expect(images[0].file?.name).toBe('20260912-103000.svg');
    expect(images[0].file?.type).toBe('image/svg+xml');
  });

  test('links a data URL of an unsupported type without downloading it', async () => {
    const src = 'data:image/x-icon;base64,AAAA';
    const images = await getDroppedImages(createDropEvent({ html: `<img src="${src}">` }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(images).toEqual([{ file: undefined, src, alt: '' }]);
  });

  test('returns nothing when the data URL can’t be read', async () => {
    fetchMock.mockRejectedValue(new Error('Failed'));

    const images = await getDroppedImages(
      createDropEvent({ html: '<img src="data:image/png;base64,AAAA">' }),
    );

    expect(images).toEqual([]);
  });
});

describe('hasPastedImages()', () => {
  /**
   * Build a fake `paste` event with the given items and data.
   * @param {DataTransferItem[]} items Clipboard items.
   * @param {Record<string, string>} [data] Clipboard data, keyed by MIME type.
   * @returns {ClipboardEvent} Event.
   */
  const createEvent = (items, data = {}) =>
    /** @type {any} */ ({
      clipboardData: {
        items,
        /**
         * Get the data of the given type.
         * @param {string} type MIME type.
         * @returns {string} Data.
         */
        getData: (type) => data[type] ?? '',
      },
    });

  const pngItem = createItem({ kind: 'file', type: 'image/png' });
  const pdfItem = createItem({ kind: 'file', type: 'application/pdf' });

  test('tells whether the clipboard holds a supported image file without any text', () => {
    expect(hasPastedImages(createEvent([pngItem]))).toBe(true);
    expect(hasPastedImages(createEvent([pdfItem]))).toBe(false);
    expect(hasPastedImages(createEvent([], { 'text/html': '<img src="a.png">' }))).toBe(false);
    expect(hasPastedImages(createPasteEvent({ withClipboardData: false }))).toBe(false);
  });

  test('takes an image copied from a web page as an image', () => {
    const data = { 'text/plain': 'https://example.com/a.png', 'text/html': '<img src="a.png">' };

    expect(hasPastedImages(createEvent([pngItem], data))).toBe(true);
  });

  test('leaves text that comes with an image of it, like spreadsheet cells, alone', () => {
    const table = { 'text/plain': 'A\tB', 'text/html': '<table><tr><td>A</td><td>B</td></tr>' };

    expect(hasPastedImages(createEvent([pngItem], table))).toBe(false);
    expect(hasPastedImages(createEvent([pngItem], { 'text/plain': 'A' }))).toBe(false);
  });
});

describe('hasDroppedImages()', () => {
  /**
   * Build a fake `drop` event that also has the items of the given files.
   * @param {object} args Arguments.
   * @param {File[]} [args.files] Dropped files.
   * @param {string} [args.html] HTML data.
   * @returns {DragEvent} Event.
   */
  const createEvent = ({ files = [], html = '' } = {}) => {
    const event = /** @type {any} */ (createDropEvent({ files, html }));

    event.dataTransfer.items = files.map(({ type }) => createItem({ kind: 'file', type }));

    return event;
  };

  test('tells whether a supported image file is dropped', () => {
    const pngFile = new File(['x'], 'a.png', { type: 'image/png' });
    const pdf = new File(['x'], 'a.pdf', { type: 'application/pdf' });

    expect(hasDroppedImages(createEvent({ files: [pdf, pngFile] }))).toBe(true);
    // Files take precedence over HTML, like in `getDroppedImages()`
    expect(hasDroppedImages(createEvent({ files: [pdf], html: '<img src="a.png">' }))).toBe(false);
  });

  test('tells whether a dropped HTML is just an image', () => {
    expect(
      hasDroppedImages(createEvent({ html: '<a href="/"><img src="a.png" alt="A"></a>' })),
    ).toBe(true);
    // A passage that also holds text is left to the `<textarea>`, rather than losing the text
    expect(hasDroppedImages(createEvent({ html: '<p>Hi <img src="a.png" alt="A"></p>' }))).toBe(
      false,
    );
    expect(hasDroppedImages(createEvent({ html: '<p>Hi</p>' }))).toBe(false);
    expect(hasDroppedImages(createEvent())).toBe(false);
    expect(hasDroppedImages(createDropEvent({ withDataTransfer: false }))).toBe(false);
  });
});
