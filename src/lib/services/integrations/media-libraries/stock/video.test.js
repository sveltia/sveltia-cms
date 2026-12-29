import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createStockVideo,
  downloadStockVideo,
  getRendition,
  getVideoPreviewURL,
  removeTrackingParams,
} from './video';

/**
 * @import { ExternalVideoRendition } from '$lib/types/private';
 */

/**
 * Create a file of a video.
 * @param {string} name Name, used in the URL.
 * @param {number} [size] Size in bytes.
 * @returns {ExternalVideoRendition} File.
 */
const file = (name, size) => ({
  url: `https://example.com/${name}.mp4`,
  width: 1920,
  height: 1080,
  type: 'video/mp4',
  ...(size === undefined ? {} : { size }),
});

/**
 * Create a response with a body of the given number of bytes.
 * @param {number} length Body length.
 * @param {Record<string, string>} [headers] Headers.
 * @returns {Response} Response.
 */
const respond = (length, headers) => new Response(new Uint8Array(length), { headers });

describe('getVideoPreviewURL()', () => {
  it('returns the smallest file that looks fine, or else the best one', () => {
    const full = file('full');
    const small = { ...file('small'), width: 360, height: 640 };
    const tiny = { ...file('tiny'), width: 320, height: 180 };
    const micro = { ...file('micro'), width: 160, height: 90 };

    expect(getVideoPreviewURL([full, small, tiny])).toBe(small.url);
    expect(getVideoPreviewURL([tiny, micro])).toBe(tiny.url);
  });
});

describe('removeTrackingParams()', () => {
  it('only removes the tracking parameters', () => {
    expect(removeTrackingParams('https://example.com/a.webm?utm_source=a&x=1&utm_medium=b')).toBe(
      'https://example.com/a.webm?x=1',
    );
  });
});

describe('getRendition()', () => {
  const url = 'https://example.com/a.mp4';

  it('accepts up to 1080p in either orientation', () => {
    expect(getRendition({ url, width: 1920, height: 1080, size: 5 })).toEqual([
      { url, width: 1920, height: 1080, type: 'video/mp4', size: 5 },
    ]);
    expect(getRendition({ url, width: 1080, height: 1920, type: 'video/webm' })).toHaveLength(1);
    expect(getRendition({ url, width: 2560, height: 1440 })).toEqual([]);
  });

  it('leaves out a file without a usable URL or dimensions, and a size that isn’t positive', () => {
    expect(getRendition({ url: '', width: 10, height: 10 })).toEqual([]);
    expect(getRendition({ width: 10, height: 10 })).toEqual([]);
    // eslint-disable-next-line no-script-url
    expect(getRendition({ url: 'javascript:a', width: 10, height: 10 })).toEqual([]);
    expect(getRendition({ url, width: 0, height: 10 })).toEqual([]);
    expect(getRendition({ url, width: 10 })).toEqual([]);
    expect(getRendition({ url, width: -1, height: 10 })).toEqual([]);
    expect(getRendition({ url, width: 10, height: -1 })).toEqual([]);
    expect(getRendition({ url, width: 10, height: 10, size: 0 })[0]).not.toHaveProperty('size');
    expect(getRendition({ url, width: 10, height: 10, size: -1 })[0]).not.toHaveProperty('size');
  });
});

describe('createStockVideo()', () => {
  const args = {
    id: 1,
    description: 'A cat',
    posterURL: 'https://example.com/p.jpg',
    pageURL: 'https://example.com/1',
    duration: 12,
    renditions: [
      { ...file('s', 5), width: 640, height: 360 },
      file('a', 10),
      { ...file('b', 20), type: /** @type {const} */ ('video/webm') },
      file('c'),
    ],
    fileName: 'x-1',
    /**
     * Create the credit.
     * @param {string} url Page URL.
     * @returns {string} Credit.
     */
    credit: (url) => `credit ${url}`,
  };

  it('orders the files by frame size, then file size', () => {
    const [asset] = createStockVideo({ ...args, license: { name: 'CC0', url: undefined } });

    expect(asset.renditions?.map(({ url }) => url.slice(-5))).toEqual([
      'b.mp4',
      'a.mp4',
      'c.mp4',
      's.mp4',
    ]);
    expect(asset).toMatchObject({
      id: '1',
      kind: 'video',
      description: 'A cat',
      downloadURL: 'https://example.com/b.mp4',
      fileName: 'x-1.webm',
      duration: 12,
      license: { name: 'CC0' },
      credit: 'credit https://example.com/1',
    });
  });

  it('works without a description, duration or license', () => {
    const [asset] = createStockVideo({
      ...args,
      description: '',
      duration: 0,
      renditions: [file('a')],
    });

    expect(asset.description).toBe('x-1');
    expect(asset.fileName).toBe('x-1.mp4');
    expect(asset).not.toHaveProperty('duration');
    expect(asset).not.toHaveProperty('license');
  });

  it('orders files of unknown size after those of a known size, either way', () => {
    [
      [file('a'), file('b', 1)],
      [file('b', 1), file('a')],
    ].forEach((renditions) => {
      expect(createStockVideo({ ...args, renditions })[0].downloadURL).toBe(
        'https://example.com/b.mp4',
      );
    });
  });

  it('leaves out a video lacking something essential', () => {
    expect(createStockVideo({ ...args, id: undefined })).toEqual([]);
    expect(createStockVideo({ ...args, renditions: [] })).toEqual([]);
    expect(createStockVideo({ ...args, posterURL: undefined })).toEqual([]);
    expect(createStockVideo({ ...args, pageURL: 'data:a' })).toEqual([]);
  });
});

describe('downloadStockVideo()', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('downloads the first file, reporting the progress', async () => {
    const onProgress = vi.fn();
    const { signal } = new AbortController();

    vi.mocked(fetch).mockResolvedValue(respond(4, { 'content-length': '4' }));

    const result = await downloadStockVideo({ renditions: [file('a')], signal, onProgress });

    expect(result?.blob.size).toBe(4);
    expect(result?.rendition.url).toBe('https://example.com/a.mp4');
    expect(fetch).toHaveBeenCalledWith('https://example.com/a.mp4', { signal });
    expect(onProgress).toHaveBeenLastCalledWith(1);
  });

  it('reports no progress when the size is unknown', async () => {
    const onProgress = vi.fn();

    vi.mocked(fetch).mockResolvedValue(respond(4));

    await downloadStockVideo({ renditions: [file('a')], onProgress });
    expect(onProgress).not.toHaveBeenCalled();
  });

  it('skips a file known to be too large without requesting it', async () => {
    vi.mocked(fetch).mockResolvedValue(respond(4));

    const result = await downloadStockVideo({
      renditions: [file('a', 100), file('b', 4)],
      maxSize: 10,
    });

    expect(result?.rendition.url).toBe('https://example.com/b.mp4');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('goes down in size by the Content-Length header or the bytes received', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(respond(20, { 'content-length': '20' }))
      .mockResolvedValueOnce(respond(20))
      .mockResolvedValueOnce(respond(5));

    const result = await downloadStockVideo({
      renditions: [file('a'), file('b'), file('c')],
      maxSize: 10,
    });

    expect(result?.rendition.url).toBe('https://example.com/c.mp4');
  });

  it('returns nothing if no file fits', async () => {
    vi.mocked(fetch).mockResolvedValue(respond(20));

    await expect(
      downloadStockVideo({ renditions: [file('a'), file('b', 30)], maxSize: 10 }),
    ).resolves.toBeUndefined();
    await expect(downloadStockVideo({ renditions: [] })).resolves.toBeUndefined();
  });

  it('checks the blob of a response without a readable body', async () => {
    const blob = new Blob(['12345']);
    // A real `Response` always has a readable body, so a stand-in is needed
    const response = { ok: true, headers: new Headers(), body: null, blob: vi.fn() };

    response.blob.mockResolvedValue(blob);

    vi.mocked(fetch).mockResolvedValue(/** @type {any} */ (response));

    await expect(downloadStockVideo({ renditions: [file('a')], maxSize: 10 })).resolves.toEqual({
      blob,
      rendition: file('a'),
    });
    await expect(
      downloadStockVideo({ renditions: [file('a')], maxSize: 1 }),
    ).resolves.toBeUndefined();
  });

  it('throws when a request or the body fails', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('', { status: 404 }));
    await expect(downloadStockVideo({ renditions: [file('a')] })).rejects.toThrow('404');

    const body = new ReadableStream({
      /**
       * Fail right away.
       * @param {ReadableStreamDefaultController} controller Controller.
       */
      start: (controller) => {
        controller.error(new Error('broken'));
      },
    });

    vi.mocked(fetch).mockResolvedValueOnce(new Response(body));
    await expect(downloadStockVideo({ renditions: [file('a')] })).rejects.toThrow();
  });
});
