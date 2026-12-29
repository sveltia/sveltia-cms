import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import {
  discardBody,
  getFileType,
  getRetrievalErrorKey,
  getRetrievedFileName,
  getSourceFileName,
  isExpectedType,
  isRetrievableURL,
  parseContentDisposition,
  retrieveFileFromURL,
} from './url-retrieval';

describe('isRetrievableURL()', () => {
  test('accepts HTTP and HTTPS URLs', () => {
    expect(isRetrievableURL('https://example.com/a.jpg')).toBe(true);
    expect(isRetrievableURL('  http://example.com/a.jpg  ')).toBe(true);
  });

  test('rejects other URLs and anything else', () => {
    expect(isRetrievableURL('')).toBe(false);
    expect(isRetrievableURL('/images/a.jpg')).toBe(false);
    expect(isRetrievableURL('example.com/a.jpg')).toBe(false);
    expect(isRetrievableURL('data:image/png;base64,AAAA')).toBe(false);
    // eslint-disable-next-line no-script-url
    expect(isRetrievableURL('javascript:alert(1)')).toBe(false);
    expect(isRetrievableURL('ftp://example.com/a.jpg')).toBe(false);
  });
});

describe('parseContentDisposition()', () => {
  test('returns nothing without a header or a file name', () => {
    expect(parseContentDisposition(null)).toBeUndefined();
    expect(parseContentDisposition('inline')).toBeUndefined();
  });

  test('reads a quoted or unquoted file name', () => {
    expect(parseContentDisposition('attachment; filename="my photo.jpg"')).toBe('my photo.jpg');
    expect(parseContentDisposition('inline; filename=photo.jpg; size=12')).toBe('photo.jpg');
  });

  test('prefers an encoded file name', () => {
    expect(
      parseContentDisposition(
        'attachment; filename="photo.jpg"; filename*=UTF-8\'\'%E5%86%99%E7%9C%9F.jpg',
      ),
    ).toBe('写真.jpg');
    expect(parseContentDisposition('attachment; filename*=\'\'"a%20b.png"')).toBe('a b.png');
  });
});

describe('getSourceFileName()', () => {
  test('takes the name from the header first', () => {
    expect(
      getSourceFileName({
        url: 'https://example.com/download.php?id=1',
        contentDisposition: 'attachment; filename="cat.png"',
      }),
    ).toBe('cat.png');
  });

  test('takes the last path segment of the URL, decoded and sanitized', () => {
    expect(
      getSourceFileName({
        url: 'https://example.com/a/my%20cat.png?w=10',
        contentDisposition: null,
      }),
    ).toBe('my cat.png');
    expect(
      getSourceFileName({ url: 'https://example.com/a/b%3Ac.png', contentDisposition: null }),
    ).toBe('bc.png');
    expect(getSourceFileName({ url: 'https://example.com/', contentDisposition: null })).toBe('');
  });
});

describe('getFileType()', () => {
  test('takes the type sent by the server without parameters', () => {
    expect(getFileType('Image/PNG; charset=binary', 'a.jpg')).toBe('image/png');
  });

  test('tells the type from the name if the one sent is generic or missing', () => {
    expect(getFileType('application/octet-stream', 'a.jpg')).toBe('image/jpeg');
    expect(getFileType(null, 'a.webp')).toBe('image/webp');
    expect(getFileType(null, 'a')).toBe('');
  });
});

describe('getRetrievedFileName()', () => {
  test('keeps a name whose extension matches the type', () => {
    expect(getRetrievedFileName('cat.jpeg', 'image/jpeg')).toBe('cat.jpeg');
    expect(getRetrievedFileName('cat.PNG', 'image/png')).toBe('cat.PNG');
  });

  test('keeps a name as is when the type is unknown', () => {
    expect(getRetrievedFileName('cat.xyz', '')).toBe('cat.xyz');
    expect(getRetrievedFileName('cat.xyz', 'application/x-unknown-thing')).toBe('cat.xyz');
  });

  test('replaces a known extension that doesn’t match the type', () => {
    expect(getRetrievedFileName('image.php', 'image/webp')).toBe('image.webp');
    expect(getRetrievedFileName('cat.gif', 'image/png')).toBe('cat.png');
  });

  test('adds an extension to a name without one, or with an unknown one', () => {
    expect(getRetrievedFileName('cat', 'image/png')).toBe('cat.png');
    expect(getRetrievedFileName('photo.2026', 'image/jpeg')).toBe('photo.2026.jpg');
  });

  test('makes up a name if there is none', () => {
    expect(getRetrievedFileName('', 'image/png')).toMatch(/^\d{8}-\d{6}\.png$/);
    expect(getRetrievedFileName('', '')).toMatch(/^\d{8}-\d{6}\.bin$/);
    expect(getRetrievedFileName('', 'application/x-unknown-thing')).toMatch(/^\d{8}-\d{6}\.bin$/);
  });
});

describe('isExpectedType()', () => {
  test('takes only an image for an image', () => {
    expect(isExpectedType('image/avif', 'image')).toBe(true);
    expect(isExpectedType('image/svg+xml', 'image')).toBe(true);
    expect(isExpectedType('text/html', 'image')).toBe(false);
    expect(isExpectedType('', 'image')).toBe(false);
  });

  test('takes only a video for a video', () => {
    expect(isExpectedType('video/quicktime', 'video')).toBe(true);
    expect(isExpectedType('image/gif', 'video')).toBe(false);
    expect(isExpectedType('text/html', 'video')).toBe(false);
  });

  test('takes anything but a web page for a file', () => {
    expect(isExpectedType('application/pdf', undefined)).toBe(true);
    expect(isExpectedType('', undefined)).toBe(true);
    expect(isExpectedType('text/html', undefined)).toBe(false);
    expect(isExpectedType('application/xhtml+xml', undefined)).toBe(false);
  });
});

describe('getRetrievalErrorKey()', () => {
  test('tells a file of another kind apart by the kind asked for', () => {
    expect(getRetrievalErrorKey('type', 'image')).toBe('image_type');
    expect(getRetrievalErrorKey('type', 'video')).toBe('video_type');
    expect(getRetrievalErrorKey('type', undefined)).toBe('file_type');
    expect(getRetrievalErrorKey('network', 'image')).toBe('network');
  });
});

describe('discardBody()', () => {
  test('cancels the body, ignoring a failure', async () => {
    const response = new Response('body');

    const cancel = vi
      .spyOn(/** @type {ReadableStream} */ (response.body), 'cancel')
      .mockRejectedValue(new Error('failed'));

    discardBody(response);
    await Promise.resolve();
    expect(cancel).toHaveBeenCalled();
    expect(() => discardBody(new Response(null))).not.toThrow();
  });
});

describe('retrieveFileFromURL()', () => {
  const fetchMock = vi.fn();
  const url = 'https://example.com/images/cat.png';

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /**
   * Create a response.
   * @param {BodyInit | null} body Body.
   * @param {ResponseInit} [init] Options.
   * @param {string} [responseURL] URL after redirects.
   * @returns {Response} Response.
   */
  const createResponse = (body, init = {}, responseURL = '') => {
    const response = new Response(body, init);

    Object.defineProperty(response, 'url', { value: responseURL });

    return response;
  };

  test('retrieves a file without sending credentials or a referrer', async () => {
    fetchMock.mockResolvedValue(
      createResponse('PNG', { headers: { 'Content-Type': 'image/png' } }),
    );

    const { file, error } = await retrieveFileFromURL({ url: ` ${url} `, kind: 'image' });

    expect(error).toBeUndefined();
    expect(file).toBeInstanceOf(File);
    expect(file?.name).toBe('cat.png');
    expect(file?.type).toBe('image/png');
    expect(await file?.text()).toBe('PNG');
    expect(fetchMock).toHaveBeenCalledWith(url, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: expect.any(AbortSignal),
    });
  });

  test('names the file after the URL it was redirected to', async () => {
    fetchMock.mockResolvedValue(
      createResponse(
        'JPG',
        { headers: { 'Content-Type': 'image/jpeg' } },
        'https://cdn.example.com/photos/dog.jpg',
      ),
    );

    const { file } = await retrieveFileFromURL({ url, kind: 'image', signal: undefined });

    expect(file?.name).toBe('dog.jpg');
  });

  test('reports a network error, typically a CORS failure', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    expect(await retrieveFileFromURL({ url })).toEqual({ error: 'network' });
    // eslint-disable-next-line no-console
    expect(console.error).toHaveBeenCalled();
  });

  test('reports an HTTP error', async () => {
    const response = createResponse('Not Found', { status: 404 });
    const blob = vi.spyOn(response, 'blob');

    fetchMock.mockResolvedValue(response);

    expect(await retrieveFileFromURL({ url })).toEqual({ error: 'http' });
    expect(blob).not.toHaveBeenCalled();
  });

  test('reports a file of another kind', async () => {
    const response = createResponse('<html></html>', {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });

    const blob = vi.spyOn(response, 'blob');

    fetchMock.mockResolvedValue(response);

    expect(await retrieveFileFromURL({ url, kind: 'image' })).toEqual({ error: 'type' });
    expect(blob).not.toHaveBeenCalled();
  });

  test('reports a file too large, as told by the header', async () => {
    fetchMock.mockResolvedValue(
      createResponse('PNG', { headers: { 'Content-Type': 'image/png', 'Content-Length': '3' } }),
    );

    expect(await retrieveFileFromURL({ url, maxSize: 2 })).toEqual({ error: 'size' });
  });

  test('reports a file too large once read', async () => {
    fetchMock.mockResolvedValue(
      createResponse('PNG', { headers: { 'Content-Type': 'image/png' } }),
    );

    expect(await retrieveFileFromURL({ url, maxSize: 2 })).toEqual({ error: 'size' });
  });

  test('handles a response without a body', async () => {
    fetchMock.mockResolvedValue(createResponse(null, { headers: { 'Content-Type': 'text/html' } }));

    expect(await retrieveFileFromURL({ url, kind: 'image' })).toEqual({ error: 'type' });
  });

  test('reports a cancelled retrieval', async () => {
    const controller = new AbortController();

    fetchMock.mockImplementation(async () => {
      controller.abort();
      throw new DOMException('Aborted', 'AbortError');
    });

    expect(await retrieveFileFromURL({ url, signal: controller.signal })).toEqual({
      error: 'aborted',
    });
    // eslint-disable-next-line no-console
    expect(console.error).not.toHaveBeenCalled();
  });

  test('reports a timeout', async () => {
    fetchMock.mockImplementation(
      (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        }),
    );

    expect(await retrieveFileFromURL({ url, timeout: 10 })).toEqual({ error: 'timeout' });
  });

  test('doesn’t time out while the body is being read', async () => {
    const response = createResponse('PNG', { headers: { 'Content-Type': 'image/png' } });
    const read = response.blob.bind(response);

    vi.spyOn(response, 'blob').mockImplementation(async () => {
      await new Promise((r) => {
        setTimeout(r, 50);
      });

      return read();
    });
    fetchMock.mockResolvedValue(response);

    const { file } = await retrieveFileFromURL({ url, timeout: 10 });

    expect(file?.name).toBe('cat.png');
  });

  test('reports an error while reading the body', async () => {
    const response = createResponse('PNG', { headers: { 'Content-Type': 'image/png' } });

    vi.spyOn(response, 'blob').mockRejectedValue(new TypeError('Network error'));
    fetchMock.mockResolvedValue(response);

    expect(await retrieveFileFromURL({ url })).toEqual({ error: 'network' });
  });
});
