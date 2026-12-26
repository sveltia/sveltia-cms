import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { cmsConfig } from '$lib/services/config/state';

import { fetchYouTubeVideoInfo, getYouTubeOptions } from '.';

vi.mock('$lib/services/config/state', () => ({ cmsConfig: { current: undefined } }));

const ID = 'dQw4w9WgXcQ';

/**
 * Get the options of a Video field with the given `media_libraries`.
 * @param {any} [mediaLibraries] Field-level option.
 * @returns {any} Options.
 */
const getOptions = (mediaLibraries) =>
  getYouTubeOptions({
    fieldConfig: /** @type {any} */ ({
      name: 'v',
      widget: 'video',
      media_libraries: mediaLibraries,
    }),
  });

describe('getYouTubeOptions', () => {
  afterEach(() => {
    /** @type {any} */ (cmsConfig).current = undefined;
  });

  test('should be enabled with the URL format by default', () => {
    expect(getOptions()).toEqual({ enabled: true, format: 'url' });
    expect(getOptions({ youtube: {} })).toEqual({ enabled: true, format: 'url' });
  });

  test('should be disabled outside a Video field', () => {
    expect(getYouTubeOptions()).toEqual({ enabled: false, format: 'url' });
    expect(getYouTubeOptions({ fieldConfig: { name: 'i', widget: 'image' } })).toEqual({
      enabled: false,
      format: 'url',
    });
  });

  test.each(['url', 'embed_url', 'id', 'embed_code'])('should take the %s format', (format) => {
    expect(getOptions({ youtube: { format } })).toEqual({ enabled: true, format });
  });

  test('should fall back to the URL format if unknown', () => {
    expect(getOptions({ youtube: { format: 'iframe' } })).toEqual({ enabled: true, format: 'url' });
  });

  test('should merge the site and field options', () => {
    /** @type {any} */ (cmsConfig).current = { media_libraries: { youtube: { format: 'id' } } };
    expect(getOptions()).toEqual({ enabled: true, format: 'id' });
    expect(getOptions({ youtube: { format: 'embed_url' } })).toEqual({
      enabled: true,
      format: 'embed_url',
    });
    expect(getOptions({ youtube: false })).toEqual({ enabled: false, format: 'url' });
  });

  test('should let a field enable what the site disables', () => {
    /** @type {any} */ (cmsConfig).current = { media_libraries: { youtube: false } };
    expect(getOptions()).toEqual({ enabled: false, format: 'url' });
    expect(getOptions({ youtube: { format: 'id' } })).toEqual({ enabled: true, format: 'id' });
  });
});

describe('fetchYouTubeVideoInfo', () => {
  /**
   * Stub `fetch` to return a response.
   * @param {number} status Status.
   * @param {any} [body] Body.
   * @returns {any} Mock.
   */
  const stubFetch = (status, body) => {
    const mock = vi.fn(async () => new Response(JSON.stringify(body ?? null), { status }));

    vi.stubGlobal('fetch', mock);

    return mock;
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('should return the title and author, with our own thumbnail URL', async () => {
    const mock = stubFetch(200, {
      title: 'A title',
      author_name: 'A channel',
      thumbnail_url: 'https://evil.test/x.jpg',
    });

    const controller = new AbortController();

    expect(await fetchYouTubeVideoInfo(ID, { signal: controller.signal })).toEqual({
      title: 'A title',
      authorName: 'A channel',
      thumbnailURL: `https://i.ytimg.com/vi/${ID}/hqdefault.jpg`,
    });

    const [url, init] = /** @type {any[]} */ (mock.mock.calls[0]);

    expect(url).toBe(
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(
        `https://www.youtube.com/watch?v=${ID}`,
      )}`,
    );
    expect(init.credentials).toBe('omit');
    controller.abort();
    expect(init.signal.aborted).toBe(true);
  });

  test.each([null, { title: 1, author_name: {} }])('should cope with %j', async (body) => {
    stubFetch(200, body);

    expect(await fetchYouTubeVideoInfo(ID)).toMatchObject({ title: '', authorName: '' });
  });

  test.each([400, 401, 403, 404])('should tell that a video with %i is unavailable', async (s) => {
    stubFetch(s);

    expect(await fetchYouTubeVideoInfo(ID)).toBeUndefined();
  });

  describe('trying again', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    test('should get over a request that’s blocked or fails once', async () => {
      const mock = stubFetch(200, { title: 'A title' });

      mock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      mock.mockResolvedValueOnce(new Response('', { status: 503 }));

      const promise = fetchYouTubeVideoInfo(ID);

      await vi.advanceTimersByTimeAsync(2000);
      expect(await promise).toMatchObject({ title: 'A title' });
      expect(mock).toHaveBeenCalledTimes(3);
    });

    test('should throw if every attempt fails', async () => {
      const mock = stubFetch(500);
      const assertion = expect(fetchYouTubeVideoInfo(ID)).rejects.toThrow('500');

      await vi.advanceTimersByTimeAsync(2000);
      await assertion;
      expect(mock).toHaveBeenCalledTimes(3);
    });

    test('should stop once canceled, during a request or between attempts', async () => {
      const mock = stubFetch(500);
      const controller = new AbortController();
      const { signal } = controller;
      const assertion = expect(fetchYouTubeVideoInfo(ID, { signal })).rejects.toThrow('aborted');

      await vi.advanceTimersByTimeAsync(100);
      controller.abort();
      await vi.advanceTimersByTimeAsync(2000);
      await assertion;
      expect(mock).toHaveBeenCalledTimes(1);

      await expect(fetchYouTubeVideoInfo(ID, { signal })).rejects.toThrow('500');
      expect(mock).toHaveBeenCalledTimes(2);
    });
  });

  test('should not request an invalid ID', async () => {
    const mock = stubFetch(200);

    expect(await fetchYouTubeVideoInfo('../x')).toBeUndefined();
    expect(mock).not.toHaveBeenCalled();
  });
});
